import type { OperationMode } from "./acquisition";
import { getAdminSecret } from "@/lib/admin-secrets-vault";
import { readHermesStrategyFromBridge } from "@/lib/hermes/strategy-engine";
import { deepSanitizeUtf8, stripInvalidUtf8 } from "@/lib/utf8-sanitize";
import { withSelfHealing } from "@/lib/self-healing-watchdog";
import { rotateUnlimitedSendingPool } from "./outreach";
import { gmailWarmupManager } from "../channels/gmail";
import { stripCookieAndNavNoise } from "./marketing-agent";

export type HunterMode = OperationMode;

export interface HunterProspect {
  agency_name: string;
  owner_name: string;
  email: string;
  linkedin_url: string;
  state: string;
  niche: string;
  source_url?: string;
  agent_count_hint?: number;
}

export interface HunterRunOptions {
  /** Optional explicit mode override for single-cycle runs. */
  mode?: HunterMode | string;
  /** When provided, checked each cycle; loop runs only while HYPER or AGGRESSIVE is ON. */
  getMode?: () => Promise<HunterMode | null | undefined> | HunterMode | null | undefined;
  /** Abort/stop the continuous loop. */
  signal?: AbortSignal;
  /** Poll interval between cycles (ms). Default: 60s (admin live heartbeat may use 15s). */
  intervalMs?: number;
  /** Gemini API key; defaults to vault/env. */
  geminiApiKey?: string;
  /** Supabase URL/key for dedupe, outreach queueing, and live feed logging. */
  supabaseUrl?: string;
  supabaseKey?: string;
  /** Optional injected Supabase client with .from(...). */
  supabase?: any;
  /** Optional logger hook for live feed/UI integration. */
  onFeedEvent?: (event: {
    type: "discovered" | "contacted" | "sync" | "checkout" | "window_hold" | "strategy";
    prospect?: HunterProspect;
    channels?: string[];
    message: string;
    at: string;
  }) => Promise<void> | void;
  /** Max niches to process per cycle (rotates). */
  nichesPerCycle?: number;
  /** Run exactly one cycle then return (useful for cron). */
  runOnce?: boolean;
}

const ROTATING_US_NICHES = [
  "Independent Life Insurance Agency Owners with 5-100+ agents in Texas",
  "Final Expense IMO/FMO Principals with 5-100+ agents in Florida",
  "Mortgage Protection & IUL Brokers with 5-100+ agents in California",
  "Independent Life Insurance Agency Owners with 5-100+ agents in Georgia",
  "Final Expense IMO/FMO Principals with 5-100+ agents in North Carolina",
  "Mortgage Protection & IUL Brokers with 5-100+ agents in Ohio",
  "Independent Life Insurance Agency Owners with 5-100+ agents in Pennsylvania",
  "Final Expense IMO/FMO Principals with 5-100+ agents in Illinois",
  "Mortgage Protection & IUL Brokers with 5-100+ agents in Texas",
  "Independent Life Insurance Agency Owners with 5-100+ agents in Florida",
];

const STATE_TZ: Record<string, string> = {
  AL: "America/Chicago", AK: "America/Anchorage", AZ: "America/Phoenix", AR: "America/Chicago",
  CA: "America/Los_Angeles", CO: "America/Denver", CT: "America/New_York", DE: "America/New_York",
  FL: "America/New_York", GA: "America/New_York", HI: "Pacific/Honolulu", ID: "America/Boise",
  IL: "America/Chicago", IN: "America/Indiana/Indianapolis", IA: "America/Chicago", KS: "America/Chicago",
  KY: "America/New_York", LA: "America/Chicago", ME: "America/New_York", MD: "America/New_York",
  MA: "America/New_York", MI: "America/Detroit", MN: "America/Chicago", MS: "America/Chicago",
  MO: "America/Chicago", MT: "America/Denver", NE: "America/Chicago", NV: "America/Los_Angeles",
  NH: "America/New_York", NJ: "America/New_York", NM: "America/Denver", NY: "America/New_York",
  NC: "America/New_York", ND: "America/Chicago", OH: "America/New_York", OK: "America/Chicago",
  OR: "America/Los_Angeles", PA: "America/New_York", RI: "America/New_York", SC: "America/New_York",
  SD: "America/Chicago", TN: "America/Chicago", TX: "America/Chicago", UT: "America/Denver",
  VT: "America/New_York", VA: "America/New_York", WA: "America/Los_Angeles", WV: "America/New_York",
  WI: "America/Chicago", WY: "America/Denver", DC: "America/New_York",
};

let activeHunterAbort: AbortController | null = null;
let activeHunterPromise: Promise<void> | null = null;

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve();
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      signal?.removeEventListener("abort", onAbort);
      resolve();
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function withRetry<T>(
  fn: () => Promise<T>,
  opts: { retries?: number; baseDelayMs?: number; signal?: AbortSignal; label?: string } = {},
): Promise<T> {
  const retries = opts.retries ?? 2;
  const base = opts.baseDelayMs ?? 350;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (opts.signal?.aborted) throw new Error(`${opts.label || "operation"} aborted`);
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt >= retries) break;
      await sleep(base * Math.pow(2, attempt), opts.signal);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export function isActiveHunterMode(mode: unknown): mode is "aggressive_scale" | "hyper_aggressive" {
  return mode === "aggressive_scale" || mode === "hyper_aggressive";
}

function localHourInState(state: string): { hour: number; day: number } {
  const tz = STATE_TZ[(state || "").toUpperCase()] || "America/Chicago";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour: "2-digit",
    hour12: false,
    weekday: "short",
  }).formatToParts(new Date());
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "12");
  const wd = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
  const dayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { hour: Number.isFinite(hour) ? hour : 12, day: dayMap[wd] ?? 1 };
}

function canContactNow(state: string): boolean {
  const { hour, day } = localHourInState(state);
  if (day === 0) return false; // Sunday Calling/Cold-Email Blackout
  return hour >= 8 && hour < 20; // 8 AM–8 PM recipient local window
}

async function getSupabaseClient(opts: HunterRunOptions) {
  if (opts.supabase) return opts.supabase;
  const url = opts.supabaseUrl || process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key =
    opts.supabaseKey ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return null;
  try {
    const mod: any = await import("@supabase/supabase-js");
    return mod.createClient(url, key, { auth: { persistSession: false } });
  } catch {
    return null;
  }
}

const GEMINI_CHAIN = [
  "gemini-3-flash-preview",
  "gemini-3.1-flash-lite-preview",
  "gemini-2.5-flash",
] as const;

async function llmGenerate(prompt: string, apiKey: string, withSearch = false): Promise<string> {
  if (apiKey.startsWith("gsk_")) {
    const res = await withRetry(
      () =>
        fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: "llama-3.3-70b-versatile",
            messages: [{ role: "user", content: prompt }],
            temperature: 0.2,
            max_tokens: 2048,
          }),
        }),
      { retries: 1, baseDelayMs: 250, label: "groq:llama-3.3-70b-versatile" },
    );
    if (!res.ok) throw new Error(`Groq error ${res.status}`);
    const json: any = await res.json().catch(() => ({}));
    const text = String(json?.choices?.[0]?.message?.content ?? "").trim();
    if (!text) throw new Error("Groq empty response");
    return text;
  }

  if (apiKey.startsWith("sk-")) {
    const res = await withRetry(
      () =>
        fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: "gpt-4o-mini",
            messages: [{ role: "user", content: prompt }],
            temperature: 0.2,
            max_tokens: 2048,
          }),
        }),
      { retries: 1, baseDelayMs: 250, label: "openai:gpt-4o-mini" },
    );
    if (!res.ok) throw new Error(`OpenAI error ${res.status}`);
    const json: any = await res.json().catch(() => ({}));
    const text = String(json?.choices?.[0]?.message?.content ?? "").trim();
    if (!text) throw new Error("OpenAI empty response");
    return text;
  }

  let lastError = "Gemini unavailable";
  for (const model of GEMINI_CHAIN) {
    const toolModes = withSearch ? [true, false] : [false];
    for (const includeTools of toolModes) {
      try {
        const body: any = {
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 2048,
          },
        };
        if (includeTools) body.tools = [{ googleSearch: {} }];

        const res = await withRetry(
          () =>
            fetch(
              `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
              },
            ),
          { retries: 1, baseDelayMs: 250, label: `gemini:${model}` },
        );
        if (!res.ok) {
          lastError = `Gemini error ${res.status} (${model})`;
          if (includeTools && (res.status === 400 || res.status === 404 || res.status === 403)) {
            continue;
          }
          if ([404, 408, 409, 429, 500, 502, 503, 504].includes(res.status)) break;
          break;
        }
        const json: any = await res.json().catch(() => ({}));
        const parts = json?.candidates?.[0]?.content?.parts;
        if (!Array.isArray(parts)) break;
        const text = parts
          .map((p: any) => (typeof p?.text === "string" ? p.text : ""))
          .filter(Boolean)
          .join("\n")
          .trim();
        if (text) return text;
        lastError = `Gemini empty response (${model})`;
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
      }
    }
  }
  throw new Error(lastError);
}

function extractJsonArray(text: string): any[] {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("[");
  const end = candidate.lastIndexOf("]");
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(candidate.slice(start, end + 1));
      return Array.isArray(parsed) ? parsed : [];
    } catch {}
  }
  try {
    const parsed = JSON.parse(candidate);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function normalizeProspect(raw: any, niche: string): HunterProspect | null {
  if (!raw || typeof raw !== "object") return null;
  const agency_name = String(raw.agency_name || raw.agency || raw.company || "").trim();
  const owner_name = String(raw.owner_name || raw.owner || raw.principal || raw.contact_name || "").trim();
  const email = String(raw.email || "").trim().toLowerCase();
  const linkedin_url = String(raw.linkedin_url || raw.linkedin || "").trim();
  const state = String(raw.state || "").trim().toUpperCase().slice(0, 2);
  const nicheOut = String(raw.niche || niche || "").trim();
  const source_url = String(raw.source_url || raw.website || raw.url || "").trim();
  const agentCount = Number(raw.agent_count_hint ?? raw.agent_count ?? raw.agents ?? 0);
  if (!agency_name && !owner_name && !email) return null;
  return {
    agency_name,
    owner_name,
    email,
    linkedin_url,
    state,
    niche: nicheOut,
    ...(source_url ? { source_url } : {}),
    ...(Number.isFinite(agentCount) && agentCount > 0 ? { agent_count_hint: Math.round(agentCount) } : {}),
  };
}

function buildCommissionRecoveryHook(p: HunterProspect) {
  const count = p.agent_count_hint ?? 0;
  const segment = count > 0 && count <= 3
    ? "Solo Broker"
    : count >= 25
      ? "Large IMO/FMO"
      : "Small Agency";
  const angle =
    segment === "Solo Broker"
      ? "Would a lighter way to revisit older life-insurance inquiries help you spend more time with interested prospects?"
      : segment === "Large IMO/FMO"
        ? "How are your teams prioritizing older life-insurance inquiries and routing interested prospects to the right licensed producer?"
        : "Could a consistent follow-up workflow help your producers reconnect with older life-insurance inquiries?";
  return angle;
}

async function discoverNiche(niche: string, apiKey: string, limit = 6): Promise<HunterProspect[]> {
  const searchPrompt = [
    `Find up to ${limit} real U.S. insurance agency prospects for this niche: "${niche}".`,
    `Target high-ticket U.S. decision-makers: Independent Life Insurance Agency Owners, Final Expense IMO/FMO Principals, Mortgage Protection & IUL Brokers with 5–100+ agents across TX, FL, CA, GA, NC, OH, PA, IL.`,
    `Use Google Search grounding and return ONLY a JSON array of objects with keys: agency_name, owner_name, email, linkedin_url, state, niche, source_url, agent_count_hint.`,
    `State must be 2-letter U.S. code when known; use empty strings for unknown contact fields.`,
  ].join(" ");
  let text = "";
  try {
    text = await llmGenerate(searchPrompt, apiKey, true);
  } catch {
    return [];
  }
  const items = extractJsonArray(text).map((x) => normalizeProspect(x, niche)).filter(Boolean) as HunterProspect[];

  const enriched: HunterProspect[] = [];
  for (const p of items.slice(0, limit)) {
    let merged = { ...p };
    if (p.source_url && /^https?:\/\//i.test(p.source_url)) {
      try {
        const jinaUrl = `https://r.jina.ai/${p.source_url}`;
        const pageRes = await withSelfHealing(
          { scope: "scraper", operation: "jina_scrape", maxAttempts: 2, baseDelayMs: 300 },
          async () => {
            const res = await fetch(jinaUrl, { headers: { Accept: "text/plain" } });
            if (!res.ok) throw new Error(`r.jina.ai HTTP ${res.status}`);
            return res;
          },
        );
        if (pageRes.ok) {
          const rawText = await pageRes.text();
          const pageText = stripCookieAndNavNoise(rawText).slice(0, 12000);
          if (pageText.trim()) {
            const extractPrompt = [
              `Scrape and identify this agency's exact carriers/products and aged-lead bottlenecks for niche "${niche}".`,
              `Return ONLY one JSON object with keys: agency_name, owner_name, email, linkedin_url, state, niche, source_url, agent_count_hint, carriers, bottlenecks.`,
              `State must be 2-letter US code if known. Unknown strings/arrays may be empty.`,
              `SCRAPED PAGE:\n${pageText}`,
            ].join("\n");
            try {
              const extractedText = await llmGenerate(extractPrompt, apiKey, false);
              const objMatch = extractedText.match(/\{[\s\S]*\}/);
              if (objMatch) {
                const parsed = JSON.parse(objMatch[0]);
                const norm = normalizeProspect(parsed, niche);
                if (norm) {
                  merged = {
                    agency_name: norm.agency_name || merged.agency_name,
                    owner_name: norm.owner_name || merged.owner_name,
                    email: norm.email || merged.email,
                    linkedin_url: norm.linkedin_url || merged.linkedin_url,
                    state: norm.state || merged.state,
                    niche: norm.niche || merged.niche,
                    ...(norm.source_url || merged.source_url ? { source_url: norm.source_url || merged.source_url } : {}),
                    ...(norm.agent_count_hint || merged.agent_count_hint
                      ? { agent_count_hint: norm.agent_count_hint || merged.agent_count_hint }
                      : {}),
                  };
                }
              }
            } catch {}
          }
        }
      } catch {}
    }
    enriched.push(merged);
  }
  return enriched;
}

async function dedupeAgainstSupabase(supabase: any, prospect: HunterProspect): Promise<boolean> {
  if (!supabase) return false;
  try {
    const checks: any[] = [];
    const safeEmail = stripInvalidUtf8(String(prospect.email || "")).trim();
    const safeLinkedin = stripInvalidUtf8(String(prospect.linkedin_url || "")).trim();
    const safeAgency = stripInvalidUtf8(String(prospect.agency_name || "")).trim();
    if (safeEmail) checks.push(supabase.from("prospects").select("id").ilike("email", safeEmail).limit(1));
    if (safeLinkedin) checks.push(supabase.from("prospects").select("id").eq("linkedin_url", safeLinkedin).limit(1));
    if (safeAgency) checks.push(supabase.from("prospects").select("id").ilike("agency_name", safeAgency).limit(1));
    for (const q of checks) {
      try {
        const res = await q;
        const data = deepSanitizeUtf8((res as any)?.data ?? []);
        if (Array.isArray(data) && data.length > 0) return true;
      } catch {
        // ignore individual lookup failures (including invalid UTF-8/corrupted rows)
      }
    }
  } catch {}
  return false;
}

async function insertProspect(supabase: any, prospect: HunterProspect): Promise<void> {
  if (!supabase) return;
  const now = new Date().toISOString();
  const row = deepSanitizeUtf8({
    agency_name: prospect.agency_name || null,
    owner_name: prospect.owner_name || null,
    email: prospect.email || null,
    linkedin_url: prospect.linkedin_url || null,
    state: prospect.state || null,
    niche: prospect.niche || null,
    source_url: prospect.source_url || null,
    status: "discovered",
    discovered_by: "niko_hunter",
    created_at: now,
    updated_at: now,
  });
  try {
    await withRetry(() => supabase.from("prospects").insert(row), { retries: 1, label: "insert_prospect" });
  } catch {
    try {
      await supabase.from("prospects").insert(deepSanitizeUtf8({
        agency_name: stripInvalidUtf8(prospect.agency_name || "Unknown Agency"),
        email: prospect.email ? stripInvalidUtf8(prospect.email) : null,
        status: "discovered",
        created_at: now,
      }));
    } catch {}
  }
}

async function logLiveFeed(
  supabase: any,
  event: {
    type: "discovered" | "contacted" | "sync" | "checkout" | "window_hold" | "strategy";
    prospect?: HunterProspect;
    channels?: string[];
    message: string;
  },
) {
  if (!supabase) return;
  try {
    const channel = event.type === "contacted" ? stripInvalidUtf8(event.channels?.[0] || "email") : event.type;
    const row = deepSanitizeUtf8({
      channel,
      status: event.type === "contacted" ? "queued" : "new",
      sender_name: event.prospect?.owner_name || event.prospect?.agency_name || "Niko Hunter",
      agency_name: event.prospect?.agency_name || null,
      sender_handle: event.prospect?.linkedin_url || event.prospect?.email || null,
      message: event.message,
      ai_suggested_reply:
        event.type === "contacted"
          ? "Personalized multi-channel outreach queued with 30-min behavioral follow-up."
          : event.type === "checkout"
            ? "Auto-approve $2,500 checkout and notify Super-Admin."
            : "Autonomous hunter live sync event.",
      created_at: new Date().toISOString(),
    });
    try {
      await supabase.from("channel_replies").insert(row);
    } catch {
      try {
        await supabase.from("live_feed_events").insert(deepSanitizeUtf8({
          event_type: event.type,
          title: event.prospect?.agency_name || event.prospect?.owner_name || "Hunter event",
          detail: event.message,
          created_at: new Date().toISOString(),
        }));
      } catch {}
    }
  } catch {
    // never let feed logging crash hunter cycles
  }
}

async function notifySuperAdminWhatsApp(supabase: any, message: string) {
  const configuredPhone = stripInvalidUtf8(
    getAdminSecret("SUPER_ADMIN_WHATSAPP") ||
      process.env.SUPER_ADMIN_WHATSAPP ||
      "",
  ).trim();
  const phone =
    configuredPhone && configuredPhone !== "+94759700966"
      ? configuredPhone
      : "+94741520966";
  const now = new Date().toISOString();
  const safeMessage = stripInvalidUtf8(message).slice(0, 1000);
  const { sendSuperAdminEngineAlert } = await import("@/lib/whatsapp");
  const delivery = await sendSuperAdminEngineAlert(safeMessage, phone);

  if (!supabase) return;
  let configuredChannels = ["WhatsApp Message", "SMS"];
  let preferredDestination = phone;
  try {
    const { data: prefRow } = await supabase
      .from("app_settings")
      .select("value")
      .eq("key", "admin_alert_preferences")
      .maybeSingle();
    const prefVal = prefRow?.value as { destination?: string; channels?: string[] } | undefined;
    if (prefVal?.destination) {
      const savedDestination = stripInvalidUtf8(prefVal.destination);
      preferredDestination =
        savedDestination === "+94759700966" ? "+94741520966" : savedDestination;
    }
    if (Array.isArray(prefVal?.channels) && prefVal.channels.length > 0) {
      configuredChannels = prefVal.channels;
    }
  } catch {}

  const payload = deepSanitizeUtf8({
    to: preferredDestination,
    body: safeMessage,
    channels: configuredChannels,
    source: "niko_hunter",
    created_at: now,
  });
  for (const table of ["whatsapp_notifications", "super_admin_alerts", "outreach_actions"]) {
    try {
      if (table === "outreach_actions") {
        await supabase.from(table).insert(deepSanitizeUtf8({
          channel: "whatsapp",
          action_type: "notify_super_admin",
          status: delivery.success ? "sent" : "queued",
          target_handle: preferredDestination,
          body: safeMessage,
          personalization: { alert_channels: configuredChannels },
          source: "niko_hunter",
          created_at: now,
        }));
      } else {
        await supabase.from(table).insert(payload);
      }
      return;
    } catch {}
  }
}

async function maybeStreamRevenueEvents(supabase: any, opts: HunterRunOptions) {
  if (!supabase) return;
  try {
    // Demo call ROI quotes -> live sync
    const { data: demos } = await supabase
      .from("demo_calls")
      .select("id,phone,name,roi_quote,status,created_at")
      .order("created_at", { ascending: false })
      .limit(5);
    for (const d of deepSanitizeUtf8(Array.isArray(demos) ? demos : [])) {
      if (!d?.roi_quote) continue;
      const msg = stripInvalidUtf8(`Demo call ROI quote: ${d.name || d.phone || "prospect"} → ${String(d.roi_quote).slice(0, 180)}`);
      try { await logLiveFeed(supabase, { type: "sync", message: msg }); } catch {}
      try { await opts.onFeedEvent?.({ type: "sync", message: msg, at: new Date().toISOString() }); } catch {}
    }
  } catch {}
  try {
    // $2,500 checkout / settlement events -> live sync + super-admin WhatsApp
    const { data: settlements } = await supabase
      .from("settlements")
      .select("id,agency_name,amount,status,rail,reference_code,created_at")
      .order("created_at", { ascending: false })
      .limit(10);
    for (const s of deepSanitizeUtf8(Array.isArray(settlements) ? settlements : [])) {
      const amt = Number(s?.amount || 0);
      if (!(amt >= 2500)) continue;
      const msg = stripInvalidUtf8(`$2,500 checkout event: ${s.agency_name || "Agency"} · $${amt.toLocaleString()} · ${(s.status || "pending")} · ${(s.rail || "checkout")}`);
      try { await logLiveFeed(supabase, { type: "checkout", message: msg }); } catch {}
      try { await opts.onFeedEvent?.({ type: "checkout", message: msg, at: new Date().toISOString() }); } catch {}
      try { await notifySuperAdminWhatsApp(supabase, msg); } catch {}
    }
  } catch {}
}

function buildOutreachCopy(p: HunterProspect) {
  const first = (p.owner_name || "there").trim().split(/\s+/)[0] || "there";
  const agency = p.agency_name || "your agency";
  const niche = p.niche || "life insurance";
  const hook = buildCommissionRecoveryHook(p);
  const subject = `A follow-up question for ${agency}`;
  const body =
    `Hi ${first},\n\n${hook} We work with U.S. insurance agencies on voice AI workflows for follow-up and routing interested prospects to licensed teams. Would a brief overview be useful for ${agency}?\n\nNiko Technologies LLC\n1111B S Governors Ave STE 2026\nDover, DE 19904, USA\n\nTo stop future commercial email, reply with "unsubscribe" or email unsubscribe@niko-winback.ai.\n\nThis message concerns ${niche}${p.state ? ` agencies in ${p.state}` : ""}.`;
  return { subject, body, hook };
}

async function tagBudgetObjectionWaitlist(supabase: any, prospect: HunterProspect, reason: string) {
  if (!supabase) return;
  const now = new Date().toISOString();
  try {
    const { error } = await supabase.from("price_waitlist").insert(deepSanitizeUtf8({
      agency_name: prospect.agency_name || null,
      contact_name: prospect.owner_name || null,
      email: prospect.email || null,
      linkedin_url: prospect.linkedin_url || null,
      channel: prospect.email ? "gmail" : "linkedin",
      status: "waiting",
      reason: reason || "Budget objection tagged for Day 31 win-back",
      days_elapsed: 0,
      next_followup_day: 31,
      invite_url: "https://niko-insurance.ai/?invite=NIKO2026",
      created_at: now,
      updated_at: now,
    }));
    if (error) return;
    await notifySuperAdminWhatsApp(
      supabase,
      `Price waitlist signup: ${prospect.agency_name || "Agency"} tagged for Day 31 follow-up.`,
    );
  } catch {}
}

async function tagSipNeededWaitlist(supabase: any, prospect: HunterProspect, reason: string) {
  if (!supabase) return;
  const now = new Date().toISOString();
  try {
    await supabase.from("sip_needed_waitlist").insert(deepSanitizeUtf8({
      agency_name: prospect.agency_name || "Unknown Agency",
      contact_name: prospect.owner_name || null,
      email: prospect.email || `missing-sip+${Date.now()}@niko.local`,
      phone: null,
      desired_lines: prospect.agent_count_hint ? Math.max(10, prospect.agent_count_hint * 2) : 10,
      current_telephony_provider: "None / SIP Needed",
      status: "pending",
      notes: reason || "Auto-tagged by Outreach Sub-Agent (missing SIP trunk)",
      created_at: now,
    }));
    await notifySuperAdminWhatsApp(
      supabase,
      `SIP Needed Waitlist: ${prospect.agency_name || prospect.email} requires SIP trunk assistance (${reason}).`,
    );
  } catch {}
}

async function queueBehavioralFollowUp(supabase: any, prospect: HunterProspect, trigger: "email_open" | "invite_visit") {
  if (!supabase) return;
  const in30 = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  const { body } = buildOutreachCopy(deepSanitizeUtf8(prospect));
  try {
    await supabase.from("outreach_actions").insert(deepSanitizeUtf8({
      channel: prospect.email ? "gmail" : "linkedin",
      action_type: "behavioral_followup_30m",
      status: "scheduled",
      scheduled_for: in30,
      target_email: prospect.email || null,
      target_name: prospect.owner_name || prospect.agency_name || null,
      body:
        trigger === "invite_visit"
          ? `${body}\n\nSaw you check the demo invite—want me to reserve your 10 free warm transfers slot now?`
          : `${body}\n\nQuick follow-up: I can walk you through the 8% recovery math in 2 minutes.`,
      personalization: { trigger, invite: "NIKO2026", followup_minutes: 30 },
      source: "niko_hunter_behavioral",
      created_at: new Date().toISOString(),
    }));
  } catch {}
}

async function detectBehavioralSignalsAndQueue(supabase: any, prospect: HunterProspect) {
  if (!supabase) return;
  // Heuristic: if recent replies/messages indicate budget objection, missing SIP, or invite/open behavior, queue follow-ups/tags.
  try {
    const safeEmail = stripInvalidUtf8(String(prospect.email || "")).replace(/[%]/g, "");
    const safeAgency = stripInvalidUtf8(String(prospect.agency_name || "")).replace(/[%]/g, "");
    const orExpr =
      [safeEmail ? `sender_handle.ilike.%${safeEmail}%` : "", safeAgency ? `agency_name.ilike.%${safeAgency}%` : ""]
        .filter(Boolean)
        .join(",") || "id.eq.null";
    const { data: replies } = await supabase
      .from("channel_replies")
      .select("message,ai_suggested_reply,created_at")
      .or(orExpr)
      .order("created_at", { ascending: false })
      .limit(5);
    const text = deepSanitizeUtf8(Array.isArray(replies) ? replies : [])
      .map((r: any) => `${r?.message || ""} ${r?.ai_suggested_reply || ""}`.toLowerCase())
      .join("\n");
    if (/\b(budget|too expensive|can't afford|not now|next month|price)\b/.test(text)) {
      await tagBudgetObjectionWaitlist(supabase, prospect, "Budget objection detected in reply; tagged for Day 31 win-back.");
    }
    if (/\b(no sip|need a sip|don't have sip|without sip|no twilio|no telnyx|lend sip|ringcentral)\b/.test(text)) {
      await tagSipNeededWaitlist(supabase, prospect, "Missing SIP trunk detected in prospect reply.");
    }
    if (/\b(open|opened)\b/.test(text)) {
      await queueBehavioralFollowUp(supabase, prospect, "email_open");
    }
    if (text.includes("?invite=niko2026") || text.includes("invite=niko2026")) {
      await queueBehavioralFollowUp(supabase, prospect, "invite_visit");
    }
  } catch {}
}

async function queueMultiChannelOutreach(
  supabase: any,
  prospect: HunterProspect,
  mode: HunterMode,
  options: { gmailOnly?: boolean; gmailSender?: { id: string; email: string } } = {},
): Promise<string[]> {
  const channels: string[] = [];
  const safeProspect = deepSanitizeUtf8(prospect);
  const { subject, body, hook } = buildOutreachCopy(safeProspect);
  const now = new Date().toISOString();

  // Resolve a Gmail sender; direct-command discovery only uses tested, active pool inboxes.
  let senderEmail = gmailWarmupManager.getNextAvailableInbox()?.email || "outreach1@niko-insurance.ai";
  let senderAccountId: string | null = null;
  if (options.gmailOnly) {
    const picked = options.gmailSender;
    if (!picked) throw new Error("No active tested Gmail inbox has capacity for prospect queueing.");
    senderEmail = picked.email;
    senderAccountId = picked.id;
  } else try {
    let rawAccounts: any[] = [];
    const { data: settingsRow } = await supabase
      ?.from("app_settings")
      .select("value")
      .eq("key", "niko_outreach_accounts_v1")
      .maybeSingle();
    if (Array.isArray(settingsRow?.value)) {
      rawAccounts = settingsRow.value;
    } else {
      const { data: tableRows } = await supabase?.from("outreach_accounts").select("*").eq("channel", "gmail");
      if (Array.isArray(tableRows)) rawAccounts = tableRows;
    }
    const gmailAccounts = rawAccounts
      .filter((a: any) => a?.channel === "gmail")
      .map((a: any) => ({
        id: String(a.id || "gmail-pool"),
        channel: "gmail" as const,
        identifier: String(a.identifier || a.handle || a.email || senderEmail),
        sent_today: Number(a.sent_today ?? 0),
        daily_limit: Number(a.daily_limit ?? 45),
        bounce_rate: Number(a.bounce_rate ?? 0),
        status: (a.status || "active") as "active" | "paused" | "warmup_hold",
        updated_at: String(a.updated_at || now),
      }));
    if (gmailAccounts.length > 0) {
      const picked = rotateUnlimitedSendingPool(gmailAccounts);
      if (picked) {
        senderEmail = picked.identifier;
        senderAccountId = picked.id;
      }
    }
  } catch {}

  // Gmail/Workspace + Smartlead/Instantly workers
  if (safeProspect.email) {
    channels.push("gmail", "gmail_workspace");
    try {
      const { error } = await supabase?.from("outreach_actions").insert(deepSanitizeUtf8({
        channel: "gmail",
        action_type: "send_email",
        status: "queued",
        target_email: safeProspect.email,
        target_name: safeProspect.owner_name || safeProspect.agency_name || null,
        subject,
        body,
        personalization: {
          hook,
          invite: "NIKO2026",
          carrier_bottleneck_hook: hook,
          sender_email: senderEmail,
          sender_account_id: senderAccountId,
        },
        source: "niko_hunter",
        mode,
        provider: "gmail_workspace",
        created_at: now,
      }));
      if (error && options.gmailOnly) throw new Error(`Could not queue Gmail outreach: ${error.message}`);
    } catch (error) {
      if (options.gmailOnly) throw error;
    }
    for (const provider of options.gmailOnly ? [] : ["smartlead", "instantly"]) {
      channels.push(provider);
      try {
        await supabase?.from("outreach_actions").insert(deepSanitizeUtf8({
          channel: "email",
          action_type: "queue_external_worker",
          status: "queued",
          target_email: safeProspect.email,
          target_name: safeProspect.owner_name || safeProspect.agency_name || null,
          subject,
          body,
          personalization: { hook, invite: "NIKO2026" },
          source: "niko_hunter",
          mode,
          provider,
          created_at: now,
        }));
      } catch {}
    }
  }

  // LinkedIn, Instagram, TikTok social workers
  const socialTargets: Array<{ channel: string; handle?: string; action: string }> = options.gmailOnly
    ? []
    : [
    { channel: "linkedin", handle: safeProspect.linkedin_url || undefined, action: "send_dm" },
    { channel: "instagram", action: "send_dm_or_comment" },
    { channel: "tiktok", action: "send_dm_or_comment" },
      ];
  for (const t of socialTargets) {
    channels.push(t.channel);
    try {
      await supabase?.from("outreach_actions").insert(deepSanitizeUtf8({
        channel: t.channel,
        action_type: t.action,
        status: "queued",
        target_handle: t.handle || null,
        target_name: safeProspect.owner_name || safeProspect.agency_name || null,
        body,
        personalization: { hook, invite: "NIKO2026", agency_name: safeProspect.agency_name, niche: safeProspect.niche },
        source: "niko_hunter",
        mode,
        provider: "unipile_or_phantombuster",
        created_at: now,
      }));
    } catch {}
  }

  if (!options.gmailOnly) {
    try {
      await supabase?.from("outreach_queue").insert(deepSanitizeUtf8({
        prospect_email: safeProspect.email || null,
        prospect_name: safeProspect.owner_name || null,
        agency_name: safeProspect.agency_name || null,
        channels: Array.from(new Set(channels)),
        status: "queued",
        payload: { subject, body, hook, prospect: safeProspect, mode, followup_30m_on_behavior: true },
        source: "niko_hunter",
        created_at: now,
      }));
    } catch {}
  }

  if (!options.gmailOnly) {
    try { await detectBehavioralSignalsAndQueue(supabase, safeProspect); } catch {}
  }
  return Array.from(new Set(channels.map((c) => stripInvalidUtf8(c))));
}

export async function runGrowthProspectDiscovery(params: {
  query: string;
  limit: number;
  supabase: any;
  apiKey?: string;
}): Promise<{ discovered: number; queued: number; segments: Record<string, number> }> {
  const query = params.query.trim();
  const limit = Math.max(1, Math.min(25, Math.round(params.limit)));
  if (!query) throw new Error("Provide a prospect discovery query.");
  const apiKey = params.apiKey?.trim() || resolveGeminiApiKey({});
  if (!apiKey) throw new Error("Configure an AI search provider key before discovering prospects.");

  const prospects = await discoverNiche(query, apiKey, limit);
  const today = new Date().toISOString().slice(0, 10);
  const { data: pool, error: poolError } = await params.supabase
    .from("gmail_rotation_inboxes")
    .select("id,email,daily_limit,sent_today,count_date,status,smtp_status,bounce_rate")
    .eq("status", "active")
    .eq("smtp_status", "passed")
    .lte("bounce_rate", 3)
    .order("sent_today", { ascending: true });
  if (poolError) throw new Error("Could not load active tested Gmail pool senders.");
  const availablePool = (pool ?? []).filter((inbox: any) => {
    const sentToday = inbox.count_date === today ? inbox.sent_today : 0;
    return sentToday < inbox.daily_limit;
  });
  let senderRotationIndex = 0;
  const queuedPerSender = new Map<string, number>();
  const segments: Record<string, number> = {
    "Solo Brokers": 0,
    "Small Agencies": 0,
    "Large IMOs/FMOs": 0,
  };
  let discovered = 0;
  let queued = 0;

  for (const prospect of prospects) {
    if (await dedupeAgainstSupabase(params.supabase, prospect)) continue;
    await insertProspect(params.supabase, prospect);
    discovered++;
    const agents = prospect.agent_count_hint ?? 0;
    const segment =
      agents > 0 && agents <= 3
        ? "Solo Brokers"
        : agents >= 25
          ? "Large IMOs/FMOs"
          : "Small Agencies";
    segments[segment] = (segments[segment] ?? 0) + 1;
    if (!prospect.email) continue;

    const sender = Array.from({ length: availablePool.length }, (_, offset) => {
      const inbox = availablePool[(senderRotationIndex + offset) % Math.max(availablePool.length, 1)];
      if (!inbox) return undefined;
      const sentToday = inbox.count_date === today ? inbox.sent_today : 0;
      const queued = queuedPerSender.get(inbox.id) ?? 0;
      return sentToday + queued < inbox.daily_limit ? inbox : undefined;
    }).find(Boolean);
    if (!sender) throw new Error("Active Gmail pool daily capacity is exhausted; remaining prospects were not queued.");
    senderRotationIndex = (availablePool.findIndex((inbox: any) => inbox.id === sender.id) + 1) %
      Math.max(availablePool.length, 1);
    const channels = await queueMultiChannelOutreach(
      params.supabase,
      prospect,
      "hyper_aggressive",
      { gmailOnly: true, gmailSender: { id: sender.id, email: sender.email } },
    );
    if (channels.includes("gmail")) {
      queued++;
      queuedPerSender.set(sender.id, (queuedPerSender.get(sender.id) ?? 0) + 1);
    }
  }

  return { discovered, queued, segments };
}

async function resolveMode(opts: HunterRunOptions): Promise<HunterMode | null> {
  if (opts.getMode) {
    const m = await opts.getMode();
    return isActiveHunterMode(m) ? m : null;
  }
  const envMode = (process.env.NIKO_AUTOPILOT_MODE || process.env.AUTOPILOT_MODE || "").trim();
  return isActiveHunterMode(envMode) ? (envMode as HunterMode) : null;
}

function resolveGeminiApiKey(opts: HunterRunOptions): string {
  if (typeof opts.geminiApiKey === "string") {
    return opts.geminiApiKey.trim();
  }
  const vaultGroq = getAdminSecret("GROQ_API_KEY");
  const vaultOpenAi = getAdminSecret("OPENAI_API_KEY");
  const vaultGemini = getAdminSecret("GEMINI_API_KEY");
  const viteGroq =
    typeof import.meta !== "undefined"
      ? (((import.meta as any).env?.VITE_GROQ_API_KEY as string | undefined) ?? "").trim()
      : "";
  const viteOpenAi =
    typeof import.meta !== "undefined"
      ? (((import.meta as any).env?.VITE_OPENAI_API_KEY as string | undefined) ?? "").trim()
      : "";
  const viteGemini =
    typeof import.meta !== "undefined"
      ? (((import.meta as any).env?.VITE_GEMINI_API_KEY as string | undefined) ?? "").trim()
      : "";

  const envProc = typeof process !== "undefined" && process?.env ? process.env : {};
  return (
    vaultGroq ||
    viteGroq ||
    envProc.GROQ_API_KEY ||
    vaultOpenAi ||
    viteOpenAi ||
    envProc.OPENAI_API_KEY ||
    vaultGemini ||
    viteGemini ||
    envProc.GEMINI_API_KEY ||
    envProc.VITE_GEMINI_API_KEY ||
    ""
  ).trim();
}

/**
 * Continuous autonomous hunter loop.
 * Active whenever HYPER or AGGRESSIVE mode is ON: discovers U.S. agency prospects
 * via Groq/OpenAI/Gemini search grounding + r.jina.ai scraping, prioritizes niches from Hermes Strategy,
 * dedupes into Supabase prospects, runs 24/7 digital outreach (Email + LinkedIn/IG/TikTok DMs) while pausing
 * outbound phone calls during Sunday Blackout / outside 8 AM-8 PM local time.
 */
export async function runAutonomousHunter(options: HunterRunOptions = {}): Promise<{ skippedReason?: string }> {
  const intervalMs = Math.max(15_000, options.intervalMs ?? 15_000);
  const nichesPerCycle = Math.max(1, Math.min(3, options.nichesPerCycle ?? 1));
  let nicheIndex = 0;

  do {
    if (options.signal?.aborted) return {};
    const mode = await resolveMode(options);
    if (!isActiveHunterMode(mode)) {
      if (options.runOnce) return { skippedReason: "comfort_mode" };
      await sleep(intervalMs, options.signal);
      continue;
    }

    const apiKey = resolveGeminiApiKey(options);
    if (!apiKey) {
      await options.onFeedEvent?.({
        type: "window_hold",
        message: "Autonomous Hunter on standby: add GROQ_API_KEY, OPENAI_API_KEY, or GEMINI_API_KEY in Admin API Vault to unlock live discovery.",
        at: new Date().toISOString(),
      });
      if (options.runOnce) return { skippedReason: "missing_gemini_key" };
      await sleep(intervalMs, options.signal);
      continue;
    }

    const supabase = await getSupabaseClient(options);
    const strategy = readHermesStrategyFromBridge();
    const nichePool =
      strategy?.prioritizedNiches?.length ? strategy.prioritizedNiches : ROTATING_US_NICHES;

    const cycleNiches: string[] = [];
    for (let i = 0; i < nichesPerCycle; i++) {
      cycleNiches.push(nichePool[(nicheIndex + i) % nichePool.length]);
    }
    nicheIndex = (nicheIndex + nichesPerCycle) % nichePool.length;

    for (const niche of cycleNiches) {
      if (options.signal?.aborted) return {};
      const currentMode = await resolveMode(options);
      if (!isActiveHunterMode(currentMode)) break;

      let prospects: HunterProspect[] = [];
      try {
        prospects = await discoverNiche(niche, apiKey);
      } catch {
        prospects = [];
      }

      for (const prospect of prospects) {
        if (options.signal?.aborted) return {};
        try {
          const isDup = await dedupeAgainstSupabase(supabase, prospect);
          if (isDup) continue;

          await insertProspect(supabase, prospect);
          const hook = buildCommissionRecoveryHook(prospect);
          const discoveredMsg = `Discovered ${prospect.agency_name || "agency"}${prospect.owner_name ? ` (${prospect.owner_name})` : ""} in ${prospect.state || "US"} · ${prospect.niche || niche}. Hook: ${hook}`;
          await logLiveFeed(supabase, { type: "discovered", prospect, message: discoveredMsg });
          await options.onFeedEvent?.({
            type: "discovered",
            prospect,
            message: discoveredMsg,
            at: new Date().toISOString(),
          });

          const targetState = prospect.state || "TX";
          if (!canContactNow(targetState)) {
            const { day } = localHourInState(targetState);
            const holdMsg =
              day === 0
                ? `Sunday Blackout active for ${targetState} (0 phone calls dispatched; 24/7 digital outreach + Email/Social DMs active).`
                : `Outside 8 AM–8 PM calling window in ${targetState} (0 phone calls dispatched; 24/7 Email & Social DM queued).`;
            await logLiveFeed(supabase, { type: "window_hold", prospect, message: holdMsg });
            await options.onFeedEvent?.({
              type: "window_hold",
              prospect,
              message: holdMsg,
              at: new Date().toISOString(),
            });
          }

          const channels = await queueMultiChannelOutreach(supabase, prospect, currentMode);
          const contactedMsg = `Queued personalized outreach to ${prospect.agency_name || prospect.owner_name || "prospect"} via ${channels.join(", ")}. Commission-recovery hook attached.`;
          await logLiveFeed(supabase, { type: "contacted", prospect, channels, message: contactedMsg });
          await options.onFeedEvent?.({
            type: "contacted",
            prospect,
            channels,
            message: contactedMsg,
            at: new Date().toISOString(),
          });
          await notifySuperAdminWhatsApp(supabase, `Outbound batch queued: ${contactedMsg}`);
        } catch {
          // continue hunting other prospects on per-record failures
        }
      }
    }

    await maybeStreamRevenueEvents(supabase, options);
    if (options.runOnce) return {};
    await sleep(intervalMs, options.signal);
  } while (!options.signal?.aborted);
  return {};
}

/** Ensure a single background hunter loop is running in this process (idempotent). */
export function ensureAutonomousHunterRunning(options: HunterRunOptions = {}): boolean {
  if (activeHunterPromise) return false;
  const controller = new AbortController();
  activeHunterAbort = controller;

  const composedSignal = options.signal;
  if (composedSignal) {
    if (composedSignal.aborted) controller.abort();
    else composedSignal.addEventListener("abort", () => controller.abort(), { once: true });
  }

  const runOpts: HunterRunOptions = { ...options, signal: controller.signal };
  activeHunterPromise = runAutonomousHunter(runOpts)
    .then(() => undefined)
    .catch(() => {
      // best-effort background loop; never crash caller
    })
    .finally(() => {
      if (activeHunterAbort === controller) activeHunterAbort = null;
      activeHunterPromise = null;
    });
  return true;
}

/** Stop the singleton background hunter loop if running. */
export function stopAutonomousHunter(): void {
  if (activeHunterAbort) {
    activeHunterAbort.abort();
    activeHunterAbort = null;
  }
}

export function isAutonomousHunterRunning(): boolean {
  return Boolean(activeHunterPromise);
}



export async function runAutonomousHunterCycle(options: HunterRunOptions = {}): Promise<{
  skippedReason?: string;
  discovered: number;
  contacted: number;
  events: HunterFeedEvent[];
}> {
  const events: HunterFeedEvent[] = [];
  const resolvedMode =
    typeof options.mode === "string"
      ? options.mode
      : options.getMode
        ? await options.getMode()
        : undefined;
  if (resolvedMode === "comfort") {
    return { skippedReason: "comfort_mode", discovered: 0, contacted: 0, events };
  }
  const runResult = await runAutonomousHunter({
    ...options,
    runOnce: true,
    getMode: options.getMode ?? (resolvedMode ? () => resolvedMode as HunterMode : undefined),
    onFeedEvent: async (evt) => {
      events.push(evt);
      await options.onFeedEvent?.(evt);
    },
  });
  return {
    ...(runResult?.skippedReason ? { skippedReason: runResult.skippedReason } : {}),
    discovered: events.filter((e) => e.type === "discovered").length,
    contacted: events.filter((e) => e.type === "contacted").length,
    events,
  };
}
export interface HunterFeedEvent {
  id?: string;
  type: string;
  prospect?: HunterProspect;
  channels?: string[];
  message: string;
  at: string;
}
export default runAutonomousHunter;
