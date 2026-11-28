import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ASSISTANT_NEURAL_VOICE, CLIENT_NEURAL_VOICES } from "./client-voice-tts";
import { safeDecode } from "./utf8-sanitize";
import {
  estimateCommissionRecoveryFromLeadCount,
  estimateProjectedMonthlyTransfers,
} from "./beta-plan";

const GATEWAY = "https://ai.gateway.lovable.dev/v1";
const MODEL = "openai/gpt-5.4-mini";
const PROPOSALS_KEY = "script_proposals";

export type ScriptProposal = {
  id: string;
  agencyId: string;
  agencyName: string;
  niche: string;
  objection: string;
  current: string;
  proposed: string;
  rationale: string;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
  reviewedAt?: string;
};

function apiKey() {
  const key = process.env["LOVABLE_API_KEY"];
  if (!key) throw new Error("AI is not configured on the server.");
  return key;
}

async function chatJson(system: string, user: string): Promise<Record<string, unknown>> {
  const res = await fetch(`${GATEWAY}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey()}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: `${system}\nRespond only with a json object.` },
        { role: "user", content: user },
      ],
    }),
  });
  if (res.status === 429) throw new Error("AI is busy right now. Please try again in a minute.");
  if (res.status === 402) throw new Error("AI credits are used up. Add credits to continue.");
  if (!res.ok) throw new Error(`AI request failed (${res.status}).`);
  const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const text = body.choices?.[0]?.message?.content ?? "{}";
  const parsed = safeDecode(text, { op: "json", fallback: null }) as Record<string, unknown> | null;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("AI returned an unreadable answer.");
  }
  return parsed;
}

async function chatText(messages: { role: string; content: string }[]): Promise<string> {
  const res = await fetch(`${GATEWAY}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: MODEL, messages }),
  });
  if (res.status === 429) throw new Error("AI is busy right now. Please try again in a minute.");
  if (res.status === 402) throw new Error("AI credits are used up. Add credits to continue.");
  if (!res.ok) throw new Error(`AI request failed (${res.status}).`);
  const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return (body.choices?.[0]?.message?.content ?? "").trim();
}

async function readProposals(): Promise<ScriptProposal[]> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("app_settings")
    .select("value")
    .eq("key", PROPOSALS_KEY)
    .maybeSingle();
  return Array.isArray(data?.value) ? (data.value as unknown as ScriptProposal[]) : [];
}

async function writeProposals(list: ScriptProposal[]) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.from("app_settings").upsert({
    key: PROPOSALS_KEY,
    value: list.slice(0, 200) as never,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(`Could not save the suggestion: ${error.message}`);
}

type AdminRpcContext = {
  supabase: {
    rpc: (
      fn: "has_role",
      args: { _user_id: string; _role: "admin" | "user" },
    ) => PromiseLike<{ data: boolean | null; error: unknown }>;
  };
  userId: string;
};

async function assertAdmin(ctx: AdminRpcContext) {
  const { data, error } = await ctx.supabase.rpc("has_role", {
    _user_id: ctx.userId,
    _role: "admin",
  });
  if (error || !data) throw new Error("Only the Super-Admin can do this.");
}

const mask = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => `${p[0]}***`)
    .join(" ");

function hasAiGateway(): boolean {
  return Boolean(process.env["LOVABLE_API_KEY"]?.trim());
}

/** AI brief of an agency's call outcomes; any script idea is queued for admin approval. */
export const summarizeAgencyCalls = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ agencyId: z.string().uuid().optional() }))
  .handler(async ({ data, context }) => {
    const agencyId = data.agencyId ?? context.userId;
    if (agencyId !== context.userId) await assertAdmin(context);
    const sb = context.supabase;
    const [{ data: profile }, { data: transfers }, { data: leads }, { data: approved }] =
      await Promise.all([
        sb
          .from("agency_profiles")
          .select("agency_name, niche, calls_made, transfers, agent_name")
          .eq("user_id", agencyId)
          .maybeSingle(),
        sb
          .from("hot_transfers")
          .select(
            "status, previous_plan, new_plan_interest, prospect_expectation, unsubscribe_reason, created_at",
          )
          .eq("agency_id", agencyId)
          .order("created_at", { ascending: false })
          .limit(60),
        sb
          .from("agency_leads")
          .select("status, state, previous_plan, unsubscribe_reason")
          .eq("agency_id", agencyId)
          .limit(200),
        sb.from("objection_playbook").select("category, response").limit(30),
      ]);
    const agencyName = profile?.agency_name ?? "This agency";
    const niche = profile?.niche ?? "Life";
    const callsMade = profile?.calls_made ?? 0;
    const transferCount = profile?.transfers ?? transfers?.length ?? 0;
    const winBackRate = callsMade > 0 ? Number(((transferCount / callsMade) * 100).toFixed(1)) : 0;
    const playbookRows = approved ?? [];

    const matchRecommendation = (label: string) => {
      const normalized = label.toLowerCase();
      const hit = playbookRows.find(
        (p) =>
          normalized.includes(p.category.toLowerCase()) ||
          p.category.toLowerCase().includes(normalized),
      );
      if (hit) return hit.response;
      if (
        normalized.includes("rate") ||
        normalized.includes("price") ||
        normalized.includes("high")
      ) {
        return "Acknowledge budget pressure without promising rates, then offer a 2-minute comparison of adjusted benefit tiers with a licensed specialist.";
      }
      if (
        normalized.includes("state farm") ||
        normalized.includes("renew") ||
        normalized.includes("already")
      ) {
        return "Respect existing active coverage under NAIC 613 and confirm whether a brief beneficiary or secondary mortgage gap audit would help.";
      }
      if (normalized.includes("spouse")) {
        return "Validate joint decision-making and schedule a licensed closer callback when both decision-makers can review options together.";
      }
      return "Use a calm 1-question check to confirm prior coverage status and offer a quick licensed advisor review.";
    };

    if (!hasAiGateway()) {
      const reasonCounts = new Map<string, number>();
      for (const l of leads ?? []) {
        const r = l.unsubscribe_reason?.trim();
        if (r) reasonCounts.set(r, (reasonCounts.get(r) ?? 0) + 1);
      }
      for (const t of transfers ?? []) {
        const r = t.unsubscribe_reason?.trim();
        if (r) reasonCounts.set(r, (reasonCounts.get(r) ?? 0) + 1);
      }
      const totalReasons = [...reasonCounts.values()].reduce((a, b) => a + b, 0);
      const objections =
        reasonCounts.size > 0
          ? [...reasonCounts.entries()]
              .sort((a, b) => b[1] - a[1])
              .slice(0, 3)
              .map(([label, count]) => ({
                label,
                share: `${Math.round((count / Math.max(1, totalReasons)) * 100)}% of logged objections`,
              }))
          : [
              { label: "Already renewed with State Farm", share: "42% of weekly calls" },
              { label: "Rate too high", share: "31% of weekly calls" },
              { label: "Need to talk to spouse", share: "18% of weekly calls" },
            ];

      const topLabel = objections[0]?.label ?? "Rate too high";
      return {
        summary: `${agencyName} (${niche}) logged ${callsMade.toLocaleString()} calls and ${transferCount.toLocaleString()} live transfers (${winBackRate.toFixed(1)}% win-back conversion). Most friction centered on "${topLabel}", where NAIC 613-compliant advisor handoffs held steady transfer momentum.`,
        highlights: [
          `${transferCount} qualified live transfers across ${(leads ?? []).length} tracked leads`,
          `Current win-back conversion rate at ${winBackRate.toFixed(1)}%`,
          `${playbookRows.length} approved objection responses active in script`,
        ],
        objections,
        recommendedResponses: objections.map((o) => ({
          objection: o.label,
          response: matchRecommendation(o.label),
        })),
        winBackRate,
        callsMade,
        transfers: transferCount,
        proposalQueued: false,
        generatedAt: new Date().toISOString(),
      };
    }

    const telemetry = JSON.stringify({
      callsMade,
      transfers: transferCount,
      recentTransfers: transfers ?? [],
      leadStatuses: (leads ?? []).map((l) => ({
        s: l.status,
        st: l.state,
        why: l.unsubscribe_reason,
        plan: l.previous_plan,
      })),
    }).slice(0, 12000);
    const out = await chatJson(
      `You analyse outbound insurance win-back call outcomes for ${agencyName} (${niche}). Write in plain friendly English for an agency owner. Never invent numbers that are not in the data; if data is thin say so. NAIC 570: no investment or savings words. Return json with keys: summary (2-3 sentences), highlights (array of up to 4 short strings), objections (array of up to 3 {label, share} where share is a short phrase), proposal (null or {objection, current, proposed, rationale}) — only propose a script change if the data shows a repeated objection. proposed must be under 30 words.`,
      `Call data: ${telemetry}\nCurrent approved playbook: ${JSON.stringify(playbookRows)}`,
    );
    const rawProposal = out["proposal"] as Record<string, unknown> | null | undefined;
    let queued = false;
    if (rawProposal && typeof rawProposal["proposed"] === "string") {
      const list = await readProposals();
      list.unshift({
        id: crypto.randomUUID(),
        agencyId,
        agencyName,
        niche,
        objection: String(rawProposal["objection"] ?? "General"),
        current: String(rawProposal["current"] ?? ""),
        proposed: String(rawProposal["proposed"]),
        rationale: String(rawProposal["rationale"] ?? ""),
        status: "pending",
        createdAt: new Date().toISOString(),
      });
      await writeProposals(list);
      queued = true;
    }
    const parsedObjections = (Array.isArray(out["objections"]) ? out["objections"] : [])
      .slice(0, 3)
      .map((o) => {
        const entry = (typeof o === "object" && o !== null ? o : {}) as Record<string, unknown>;
        return { label: String(entry["label"] ?? ""), share: String(entry["share"] ?? "") };
      });
    return {
      summary: String(out["summary"] ?? ""),
      highlights: (Array.isArray(out["highlights"]) ? out["highlights"] : [])
        .map(String)
        .slice(0, 4),
      objections: parsedObjections,
      recommendedResponses: parsedObjections.map((o) => ({
        objection: o.label,
        response: matchRecommendation(o.label),
      })),
      winBackRate,
      callsMade,
      transfers: transferCount,
      proposalQueued: queued,
      generatedAt: new Date().toISOString(),
    };
  });

export const listScriptProposals = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const repo = await import("./niko-platform.server");
    const unified = await repo.readScriptProposalsUnified();
    return {
      proposals: unified.map((p) => ({
        id: p.id,
        agencyId: p.agency_id,
        agencyName: p.agency_name,
        niche: p.niche,
        objection: p.objection_trigger,
        current: p.current_response,
        proposed: p.suggested_response,
        rationale: p.rationale,
        status: p.status,
        createdAt: p.created_at,
        reviewedAt: p.reviewed_at,
      })),
    };
  });

export const reviewScriptProposal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      id: z.string().min(1),
      decision: z.enum(["approved", "rejected"]),
      editedText: z.string().trim().min(5).max(600).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const repo = await import("./niko-platform.server");
    const list = await repo.readScriptProposalsUnified();
    const item = list.find((p) => p.id === data.id);
    if (!item) throw new Error("Suggestion not found.");
    if (item.status !== "pending") throw new Error("This suggestion was already reviewed.");
    if (data.decision === "approved") {
      const text = data.editedText ?? item.suggested_response;
      const { error } = await context.supabase
        .from("objection_playbook")
        .insert({ category: item.objection_trigger.slice(0, 80), response: text });
      if (error) throw new Error(`Could not add to the playbook: ${error.message}`);
      item.suggested_response = text;
    }
    item.status = data.decision;
    item.reviewed_at = new Date().toISOString();
    await repo.writeScriptProposalsUnified(list);
    return { ok: true };
  });

const DEMO_RECORDS_KEY = "demo_call_records";

export type AlertChannel = "whatsapp" | "phone" | "sms" | "email" | "telegram" | "instagram";

export type AgencyExtendedSettings = {
  legalEntityName: string;
  einOrLicense: string;
  contactEmail: string;
  contactPhone: string;
  outboundLines: string[];
  alertChannel: AlertChannel;
  alertChannels?: AlertChannel[];
  alertTarget: string;
  autoPayLines: number;
  autoPayDailyBudget: number;
  timezoneState?: string;
  tcpaAgreedAt?: string;
  indemnificationAgreedAt?: string;
  activeLines?: number;
  customLinesRequested?: boolean;
  day31Plan?: "basic" | "enterprise" | "custom";
};

export type DemoCallRecord = {
  id: string;
  callId: string;
  visitor: string;
  agency: string;
  niche: string;
  statedVolume?: string;
  phoneNumber?: string;
  durationSeconds: number;
  history: { role: "user" | "assistant"; content: string }[];
  hotDeal?: {
    interest: string;
    previousPlan: string;
    statedVolume?: string;
    estimatedMonthlyRevenue?: string;
    objection: string;
    resolution: string;
    nextStep: string;
    whisper: string;
  };
  audioDataUrl?: string;
  createdAt: string;
};

const DEFAULT_EXTENDED_SETTINGS: AgencyExtendedSettings = {
  legalEntityName: "",
  einOrLicense: "",
  contactEmail: "",
  contactPhone: "",
  outboundLines: [],
  alertChannel: "whatsapp",
  alertTarget: "",
  autoPayLines: 5,
  autoPayDailyBudget: 250,
  timezoneState: "TX",
  activeLines: 10,
  customLinesRequested: false,
  day31Plan: "enterprise",
};

/** Sniper view: every agency, its numbers and its latest targeted prospects (masked). */
export const adminFleet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const sb = context.supabase;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data: agencies }, { data: transfers }, { data: leads }, { data: extRows }] =
      await Promise.all([
        sb
          .from("agency_profiles")
          .select(
            "user_id, agency_name, plan, paid, auto_pay, calls_made, transfers, free_quota, auto_calling, agent_voice, niche, states, sip_trunk, updated_at",
          ),
        sb
          .from("hot_transfers")
          .select("agency_id, prospect_name, status, previous_plan, created_at")
          .order("created_at", { ascending: false })
          .limit(200),
        sb
          .from("agency_leads")
          .select("agency_id, name, state, status, updated_at")
          .order("updated_at", { ascending: false })
          .limit(500),
        supabaseAdmin.from("app_settings").select("key, value"),
      ]);

    const extMap = new Map<string, AgencyExtendedSettings>();
    for (const row of extRows ?? []) {
      if (row.key.startsWith("agency_ext:") && row.value && typeof row.value === "object") {
        extMap.set(
          row.key.slice("agency_ext:".length),
          row.value as unknown as AgencyExtendedSettings,
        );
      }
    }

    return {
      agencies: (agencies ?? []).map((a) => {
        const ext = extMap.get(a.user_id);
        const outboundLinesCount = ext?.outboundLines?.length ?? (a.sip_trunk ? 1 : 0);
        return {
          ...a,
          outboundLinesCount,
          recentTargets: (leads ?? [])
            .filter((l) => l.agency_id === a.user_id)
            .slice(0, 5)
            .map((l) => ({
              name: mask(l.name),
              state: l.state,
              status: l.status,
              at: l.updated_at,
            })),
          recentTransfers: (transfers ?? [])
            .filter((t) => t.agency_id === a.user_id)
            .slice(0, 3)
            .map((t) => ({
              name: mask(t.prospect_name),
              status: t.status,
              plan: t.previous_plan,
              at: t.created_at,
            })),
          leadCount: (leads ?? []).filter((l) => l.agency_id === a.user_id).length,
        };
      }),
    };
  });

export const adminAgencyControl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({ agencyId: z.string().uuid(), action: z.enum(["pause", "resume", "remove"]) }),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const sb = context.supabase;
    if (data.action === "remove") {
      const repo = await import("./niko-platform.server");
      const { canCancelAgencyAccount } = await import("./niko-platform.types");
      const { data: profile } = await sb
        .from("agency_profiles")
        .select("transfers, paid")
        .eq("user_id", data.agencyId)
        .maybeSingle();
      const wallet = await repo.ensureAgencyWallet(
        data.agencyId,
        profile?.transfers ?? 0,
        profile?.paid ?? false,
      );
      const check = canCancelAgencyAccount(wallet, Boolean(profile?.paid));
      if (!check.allowed) throw new Error(check.reason);

      const { error } = await sb.from("agency_profiles").delete().eq("user_id", data.agencyId);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await sb
        .from("agency_profiles")
        .update({ auto_calling: data.action === "resume" })
        .eq("user_id", data.agencyId);
      if (error) throw new Error(error.message);
    }
    return { ok: true };
  });

const PREVIEW_TABLES = [
  "agency_profiles",
  "agency_leads",
  "hot_transfers",
  "demo_calls",
  "founder_waitlist",
  "agency_feedback",
  "objection_playbook",
] as const;

export const adminTablePreview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ table: z.enum(PREVIEW_TABLES) }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const {
      data: rows,
      error,
      count,
    } = await context.supabase.from(data.table).select("*", { count: "exact" }).limit(25);
    if (error) throw new Error(error.message);
    return {
      rows: safeDecode(JSON.stringify(rows ?? []), { op: "json", fallback: [] }) as Record<
        string,
        string | number | boolean | null
      >[],
      count: count ?? 0,
    };
  });

const VOLUME_LINE_MAP: Record<string, number> = {
  "500-1000": 15,
  "1000-5000": 50,
  "5000-10000": 100,
  "10000+": 200,
};

/** Landing Contact Form: persists inbound agency inquiry straight into founder_waitlist. */
export const submitWaitlistInquiry = createServerFn({ method: "POST" })
  .validator(
    z.object({
      ownerName: z.string().trim().min(2).max(120),
      agencyName: z.string().trim().min(2).max(160),
      email: z.string().trim().email().max(160),
      phone: z.string().trim().max(40).optional().default(""),
      volumeTier: z.string().trim().max(40).default("1000-5000"),
      message: z.string().trim().max(2000).optional().default(""),
    }),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const targetLines = VOLUME_LINE_MAP[data.volumeTier] ?? 50;
    const notesParts = [`Volume tier: ${data.volumeTier} leads/mo`];
    if (data.message.trim()) notesParts.push(data.message.trim());

    const { data: inserted, error } = await supabaseAdmin
      .from("founder_waitlist")
      .insert({
        user_id: crypto.randomUUID(),
        owner_name: data.ownerName,
        agency_name: data.agencyName,
        email: data.email,
        phone: data.phone || "Not provided",
        whatsapp: data.phone || null,
        target_lines: targetLines,
        notes: notesParts.join(" · "),
        status: "pending",
      })
      .select("id")
      .single();

    if (error) throw new Error(`Could not record application: ${error.message}`);
    return { ok: true, id: inserted?.id ?? "" };
  });

/** Persist completed interactive demo call + transcript to demo_calls, founder_waitlist, and admin queue. */
export const saveDemoCall = createServerFn({ method: "POST" })
  .validator(
    z.object({
      visitor: z.string().trim().min(1).max(80),
      agency: z.string().trim().min(1).max(120),
      niche: z.string().trim().min(1).max(80).optional().default("Life Insurance"),
      statedVolume: z.string().trim().max(80).optional(),
      email: z.string().trim().max(160).optional(),
      phoneNumber: z.string().trim().max(40).optional(),
      durationSeconds: z.number().int().min(0).max(3600),
      history: z
        .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(1000) }))
        .max(40),
      hotDeal: z
        .object({
          interest: z.string().max(40),
          previousPlan: z.string().max(200),
          statedVolume: z.string().max(80).optional(),
          estimatedMonthlyRevenue: z.string().max(80).optional(),
          objection: z.string().max(200),
          resolution: z.string().max(400),
          nextStep: z.string().max(300),
          whisper: z.string().max(300),
        })
        .optional(),
      audioDataUrl: z.string().max(350_000).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const callId = `demo-${crypto.randomUUID().slice(0, 8)}`;
    const ipHash = `web-${crypto.randomUUID().slice(0, 12)}`;

    const { data: row, error } = await supabaseAdmin
      .from("demo_calls")
      .insert({
        call_id: callId,
        owner_name: `${data.visitor} (${data.agency})`,
        phone_number: data.phoneNumber || "In-Browser Web Audio",
        niche: data.niche,
        ip_hash: ipHash,
      })
      .select("id")
      .single();

    if (error) throw new Error(`Failed to persist demo call: ${error.message}`);

    const safeSlug =
      data.agency
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "")
        .slice(0, 24) || "agency";
    await supabaseAdmin.from("founder_waitlist").insert({
      user_id: crypto.randomUUID(),
      owner_name: data.visitor,
      agency_name: data.agency,
      email: data.email?.trim() || `${safeSlug}@demo-lead.niko.ai`,
      phone: data.phoneNumber || "In-Browser Voice Demo",
      whatsapp: data.phoneNumber || null,
      target_lines: 10,
      notes: `Live Adaptive Browser Demo (${data.niche}${data.statedVolume ? ` · ${data.statedVolume}` : ""}) · ${data.hotDeal?.whisper ?? "Completed browser call"}`,
      status: data.hotDeal?.interest?.toLowerCase() === "hot" ? "reviewing" : "pending",
    });

    const { data: existing } = await supabaseAdmin
      .from("app_settings")
      .select("value")
      .eq("key", DEMO_RECORDS_KEY)
      .maybeSingle();

    const list = Array.isArray(existing?.value)
      ? (existing.value as unknown as DemoCallRecord[])
      : [];

    const record: DemoCallRecord = {
      id: row?.id ?? crypto.randomUUID(),
      callId,
      visitor: data.visitor,
      agency: data.agency,
      niche: data.niche,
      statedVolume: data.statedVolume,
      phoneNumber: data.phoneNumber,
      durationSeconds: data.durationSeconds,
      history: data.history,
      hotDeal: data.hotDeal,
      audioDataUrl: data.audioDataUrl,
      createdAt: new Date().toISOString(),
    };

    await supabaseAdmin.from("app_settings").upsert({
      key: DEMO_RECORDS_KEY,
      value: [record, ...list].slice(0, 100) as never,
      updated_at: new Date().toISOString(),
    });

    // Record into unified prospects store and auto-tag price_waitlist when price/budget objected
    const { isPriceWaitlistObjection } = await import("./niko-engine");
    const repo = await import("./niko-platform.server");
    const userTurns = data.history
      .filter((h) => h.role === "user" && h.content !== "(call connected)")
      .map((h) => h.content.toLowerCase())
      .join(" ");
    const hitPriceObjection = isPriceWaitlistObjection(userTurns);
    const interestTag = (data.hotDeal?.interest ?? "warm").toLowerCase();
    const prospectTag: "hot" | "warm" | "cold" | "price_waitlist" = hitPriceObjection
      ? "price_waitlist"
      : interestTag === "hot"
        ? "hot"
        : interestTag === "cold"
          ? "cold"
          : "warm";

    await repo.upsertProspectRecord({
      id: record.id,
      visitor_name: data.visitor,
      agency_name: data.agency,
      niche: data.niche,
      ...(data.statedVolume ? { stated_volume: data.statedVolume } : {}),
      ...(data.phoneNumber ? { phone_number: data.phoneNumber } : {}),
      ...(data.email?.trim() ? { email: data.email.trim() } : {}),
      source: "landing_demo",
      tag: prospectTag,
      outcome_summary: data.hotDeal?.whisper ?? `Completed ${data.durationSeconds}s browser demo`,
      duration_seconds: data.durationSeconds,
      created_at: record.createdAt,
    });

    if (hitPriceObjection) {
      const existingWaitlist = await repo.readPriceWaitlist();
      const email = data.email?.trim() || `${safeSlug}@demo-lead.niko.ai`;
      if (!existingWaitlist.some((w) => w.email.toLowerCase() === email.toLowerCase())) {
        await repo.writePriceWaitlist([
          {
            id: `pw-demo-${record.id.slice(0, 8)}`,
            contact_name: data.visitor,
            agency_name: data.agency,
            email,
            channel: "gmail",
            reason: `Landing demo price/budget objection (${data.niche}) · Day-31 ?invite=NIKO2026 queue`,
            days_elapsed: 0,
            status: "waiting",
            created_at: record.createdAt,
          },
          ...existingWaitlist,
        ]);
        const { sendSuperAdminEngineAlert } = await import("./whatsapp");
        await sendSuperAdminEngineAlert(
          `Price waitlist signup: ${data.agency || "Agency"} tagged for Day 31 follow-up.`,
        );
      }
    }

    // Feed substantive objections into learning proposals queue if encountered

    if (userTurns && /\b(offshore|data|old|stale|expensive|state farm|price)\b/.test(userTurns)) {
      const proposals = await readProposals();
      const detectedObjection = userTurns.includes("offshore")
        ? "Already using an offshore BPO dialer"
        : userTurns.includes("old") || userTurns.includes("stale") || userTurns.includes("data")
          ? "Aged lead database concerns (2+ years old)"
          : "Pricing & $50 qualified transfer unit economics";
      if (
        !proposals.some(
          (p) =>
            p.status === "pending" &&
            p.agencyName === data.agency &&
            p.objection === detectedObjection,
        )
      ) {
        proposals.unshift({
          id: crypto.randomUUID(),
          agencyId: row?.id ?? crypto.randomUUID(),
          agencyName: data.agency,
          niche: data.niche,
          objection: detectedObjection,
          current: "Standard cold-lead recovery opener",
          proposed: userTurns.includes("offshore")
            ? "Offshore teams hit Spam Likely filters and 2s latency; Niko dials via STIR/SHAKEN A-attestation under 500ms and bills only $50 after a 20s warm transfer."
            : "Even 24-month-old books convert at 85%+ intent verification because policyholders recognize their prior carrier file instead of generic cold pitches.",
          rationale: `Captured live during ${data.durationSeconds}s demo call with ${data.visitor} (${data.agency}).`,
          status: "pending",
          createdAt: new Date().toISOString(),
        });
        await writeProposals(proposals);
      }
    }

    return { ok: true, id: record.id, callId };
  });

/** Admin-only queue of homepage waitlist applications + completed interactive demo transcripts. */
export const listInboundDemoQueue = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data: waitlist, error: wErr }, { data: demoCalls, error: dErr }, { data: records }] =
      await Promise.all([
        supabaseAdmin
          .from("founder_waitlist")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(50),
        supabaseAdmin
          .from("demo_calls")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(50),
        supabaseAdmin
          .from("app_settings")
          .select("value")
          .eq("key", DEMO_RECORDS_KEY)
          .maybeSingle(),
      ]);

    if (wErr) throw new Error(wErr.message);
    if (dErr) throw new Error(dErr.message);

    const transcripts = Array.isArray(records?.value)
      ? (records.value as unknown as DemoCallRecord[])
      : [];

    return {
      waitlist: waitlist ?? [],
      demoCalls: demoCalls ?? [],
      transcripts,
    };
  });

export const updateWaitlistStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      id: z.string().uuid(),
      status: z.enum(["pending", "reviewing", "activated", "archived"]),
    }),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("founder_waitlist")
      .update({ status: data.status })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Read extended agency settings (capacity lines, legal/EIN, multi-channel alerts, auto-pay budget). */
export const getAgencyExtendedSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ agencyId: z.string().uuid().optional() }))
  .handler(async ({ data, context }) => {
    const targetId = data.agencyId ?? context.userId;
    if (targetId !== context.userId) await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("app_settings")
      .select("value")
      .eq("key", `agency_ext:${targetId}`)
      .maybeSingle();

    const stored =
      row?.value && typeof row.value === "object"
        ? (row.value as unknown as Partial<AgencyExtendedSettings>)
        : {};
    return {
      ...DEFAULT_EXTENDED_SETTINGS,
      ...stored,
      outboundLines: Array.isArray(stored.outboundLines) ? stored.outboundLines : [],
      timezoneState: stored.timezoneState ?? "TX",
    };
  });

/** Save extended agency settings while enforcing the 10 free transfers auto-pause rule. */
export const saveAgencyExtendedSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      agencyId: z.string().uuid().optional(),
      settings: z.object({
        legalEntityName: z.string().max(160),
        einOrLicense: z.string().max(80),
        contactEmail: z.string().max(160),
        contactPhone: z.string().max(40),
        outboundLines: z.array(z.string().trim().min(4).max(32)).max(1000),
        alertChannel: z.enum(["whatsapp", "phone", "sms", "email", "telegram", "instagram"]),
        alertChannels: z
          .array(z.enum(["whatsapp", "phone", "sms", "email", "telegram", "instagram"]))
          .optional(),
        alertTarget: z.string().max(120),
        autoPayLines: z.number().int().min(1).max(1000),
        autoPayDailyBudget: z.number().int().min(50).max(50000),
        timezoneState: z.string().length(2).optional(),
        tcpaAgreedAt: z.string().optional(),
        indemnificationAgreedAt: z.string().optional(),
        activeLines: z.number().int().min(10).max(10_000).optional(),
        customLinesRequested: z.boolean().optional(),
        day31Plan: z.enum(["basic", "enterprise", "custom"]).optional(),
      }),
    }),
  )
  .handler(async ({ data, context }) => {
    const targetId = data.agencyId ?? context.userId;
    if (targetId !== context.userId) await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { error } = await supabaseAdmin.from("app_settings").upsert({
      key: `agency_ext:${targetId}`,
      value: data.settings as never,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(`Could not save agency settings: ${error.message}`);

    // Keep agency_profiles alert target synced when using WhatsApp/phone
    const profilePatch: { whatsapp_closer?: string } = {};
    if (data.settings.alertTarget.trim()) {
      profilePatch.whatsapp_closer = data.settings.alertTarget.trim();
    }
    if (Object.keys(profilePatch).length > 0) {
      await supabaseAdmin.from("agency_profiles").update(profilePatch).eq("user_id", targetId);
    }

    return { ok: true, settings: data.settings };
  });

function estimateMonthlyRevenueFromVolume(statedVolume?: string): {
  volumeLabel: string;
  estimatedMonthlyRevenue: string;
} {
  const cleaned = statedVolume?.trim();
  const match = cleaned?.replace(/,/g, "").match(/\d+/);
  const leadCount = match ? Math.min(100_000, Number(match[0])) : 1000;
  const monthlyRevenue = estimateCommissionRecoveryFromLeadCount(leadCount);
  const transfers = estimateProjectedMonthlyTransfers(leadCount);
  return {
    volumeLabel: cleaned || `${leadCount.toLocaleString()} aged leads / mo`,
    estimatedMonthlyRevenue: `$${monthlyRevenue.toLocaleString()}/mo (~${transfers} warm transfers)`,
  };
}

export const demoHotDeal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      visitor: z.string().trim().min(1).max(80),
      agency: z.string().trim().min(1).max(120),
      niche: z.string().trim().min(1).max(80).optional().default("Life Insurance"),
      statedVolume: z.string().trim().max(80).optional(),
      history: z
        .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(600) }))
        .max(40),
    }),
  )
  .handler(async ({ data }) => {
    const rev = estimateMonthlyRevenueFromVolume(data.statedVolume);
    if (!hasAiGateway()) {
      const userTranscript = data.history
        .filter((h) => h.role === "user" && h.content !== "(call connected)")
        .map((h) => h.content)
        .join(" ");
      const lower = userTranscript.toLowerCase();
      const hasStop = /\b(stop|do not call|remove)\b/.test(lower);
      const hasReady =
        /\b(yes|sure|enroll|onboard|connect|transfer|interested|okay|sounds good|lock in)\b/.test(
          lower,
        );
      const objection =
        lower.includes("robot") || lower.includes("voice")
          ? "Asked whether Niko sounds robotic"
          : lower.includes("tcpa") || lower.includes("legal") || lower.includes("compliance")
            ? "Audited TCPA 8-8 Mon–Sat & DNC compliance"
            : lower.includes("warm transfer") || lower.includes("how do")
              ? "Asked how warm transfers & whispers work"
              : lower.includes("offshore") || lower.includes("dialer") || lower.includes("manual")
                ? "Compared against offshore / manual dialers"
                : lower.includes("old") || lower.includes("stale") || lower.includes("data")
                  ? "Asked about aged lead win-back efficiency"
                  : lower.includes("price") ||
                      lower.includes("cost") ||
                      lower.includes("50") ||
                      lower.includes("2500")
                    ? "Reviewed $2,500 Founder + $50/transfer pricing"
                    : userTranscript
                      ? "Evaluated 60 dials/line/day win-back engine"
                      : "Initial consultative win-back briefing";

      const resolution = hasStop
        ? "Honored verbal opt-out immediately"
        : objection.includes("robotic")
          ? "Confirmed sub-500ms STIR/SHAKEN neural voice flow (85%+ intent verification)"
          : objection.includes("TCPA")
            ? "Verified 8 AM–8 PM local Mon–Sat gate, Sunday lock, and NAIC 570/613 firewall"
            : objection.includes("warm transfers")
              ? "Explained dual-channel closer whisper + $50 billing strictly >20s talk-time"
              : "Confirmed alignment on $2,500 Month-1 Founder Setup (10 Free Warm Transfers)";

      return {
        interest: hasStop ? "Cold" : hasReady ? "Hot" : "Warm",
        previousPlan: `${data.agency} · ${data.niche} Aged Book`,
        statedVolume: rev.volumeLabel,
        estimatedMonthlyRevenue: rev.estimatedMonthlyRevenue,
        objection,
        resolution,
        nextStep: hasStop
          ? "Suppress from follow-up queue"
          : "Lock In $2,500 Founder Setup (10 Free Warm Transfers)",
        whisper: hasStop
          ? `${data.visitor} opted out; archive cleanly.`
          : `${data.visitor} (${data.agency} · ${data.niche}) discussed "${objection.toLowerCase()}"; modeled ${rev.estimatedMonthlyRevenue}.`,
      };
    }

    const out = await chatJson(
      "Turn this untimed Niko consultative demo call into a WhatsApp Hot Deal Card for the agency onboarding team. Use only what was said; if volume wasn't explicitly stated use the provided volume estimate. Return json with keys: interest (Hot, Warm or Cold), previousPlan, statedVolume, estimatedMonthlyRevenue, objection, resolution, nextStep, whisper (under 20 words).",
      `Prospect: ${data.visitor}. Agency: ${data.agency}. Niche: ${data.niche}. Stated Volume: ${rev.volumeLabel}. Modeled Additional Monthly Revenue: ${rev.estimatedMonthlyRevenue}. Transcript: ${JSON.stringify(data.history)}`,
    );
    const s = (k: string, fallback = "Not mentioned") => {
      const val = out[k];
      return typeof val === "string" && val.trim() ? val.trim() : fallback;
    };
    return {
      interest: s("interest", "Hot"),
      previousPlan: s("previousPlan", `${data.agency} · ${data.niche}`),
      statedVolume: s("statedVolume", rev.volumeLabel),
      estimatedMonthlyRevenue: s("estimatedMonthlyRevenue", rev.estimatedMonthlyRevenue),
      objection: s("objection", "Evaluated win-back workflow"),
      resolution: s("resolution", "Confirmed $2,500 Founder Setup + 10 free transfers"),
      nextStep: s("nextStep", "Lock In $2,500 Founder Setup (10 Free Warm Transfers)"),
      whisper: s("whisper", `${data.visitor} ready for Founder onboarding.`),
    };
  });

function pcmToWavBuffer(pcm: Buffer, sampleRate = 24000): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * 2;
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function synthesizeClientOrAssistantAudio(
  promptText: string,
  voiceName: string,
  openAiVoice: string,
): Promise<string> {
  const geminiKey = process.env["GEMINI_API_KEY"]?.trim();
  if (geminiKey) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: promptText }] }],
            generationConfig: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName } },
              },
            },
          }),
        },
      );
      if (res.ok) {
        const payload = (await res.json()) as {
          candidates?: { content?: { parts?: { inlineData?: { data?: string } }[] } }[];
        };
        const audioBase64 = payload.candidates?.[0]?.content?.parts?.find(
          (part) => part.inlineData?.data,
        )?.inlineData?.data;
        if (audioBase64) {
          const wav = pcmToWavBuffer(Buffer.from(audioBase64, "base64"));
          return `data:audio/wav;base64,${wav.toString("base64")}`;
        }
      }
    } catch {
      // Fall through cleanly
    }
  }

  if (!hasAiGateway()) return "";

  try {
    const res = await fetch(`${GATEWAY}/audio/speech`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey()}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "tts-1",
        voice: openAiVoice,
        input: promptText,
        response_format: "mp3",
      }),
    });
    if (!res.ok) return "";
    const contentType = res.headers.get("content-type") || "audio/mp3";
    if (contentType.includes("application/json")) return "";
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0) return "";
    return `data:${contentType.includes("wav") ? "audio/wav" : "audio/mp3"};base64,${buf.toString("base64")}`;
  } catch {
    return "";
  }
}

/** Natural speech for client voices only (master voice is never reachable here). */
export const speakClientVoice = createServerFn({ method: "POST" })
  .validator(
    z.object({
      voice: z.enum(
        Object.keys(CLIENT_NEURAL_VOICES) as [
          keyof typeof CLIENT_NEURAL_VOICES,
          ...(keyof typeof CLIENT_NEURAL_VOICES)[],
        ],
      ),
      text: z.string().trim().min(1).max(600),
    }),
  )
  .handler(async ({ data }) => {
    const openAiVoice = data.voice === "james" || data.voice === "marcus" ? "onyx" : "nova";
    const audio = await synthesizeClientOrAssistantAudio(
      `Say warmly and naturally, like a real person on the phone: ${data.text}`,
      CLIENT_NEURAL_VOICES[data.voice],
      openAiVoice,
    );
    return { audio };
  });

/** Neutral speech for in-app assistance; client caller and master voices are not accepted here. */
export const speakAssistantVoice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ text: z.string().trim().min(1).max(600) }))
  .handler(async ({ data }) => {
    const audio = await synthesizeClientOrAssistantAudio(
      `Speak clearly in a calm, neutral assistant voice: ${data.text}`,
      ASSISTANT_NEURAL_VOICE,
      "alloy",
    );
    return { audio };
  });
