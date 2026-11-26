import { deepSanitizeUtf8, hasInvalidUtf8, safeDecode, stripInvalidUtf8 } from "@/lib/utf8-sanitize";

export interface HermesWinningScriptItem {
  id: string;
  niche: string;
  objection_pattern: string;
  rebuttal_script: string;
  pricing_hook: string;
  source: "hermes_brain" | "flywheel" | "proposal" | "skill";
  updated_at: string;
}

export interface HermesStrategySnapshot {
  updatedAt: string;
  conversionRatePct: number;
  prioritizedNiches: string[];
  nicheScores: Array<{ niche: string; score: number; transfers: number; calls: number; replies: number }>;
  bottlenecks: string[];
  winningScripts: HermesWinningScriptItem[];
  pricingHooks: string[];
  recommendedMode: "comfort" | "aggressive_scale" | "hyper_aggressive";
}

export const HERMES_STRATEGY_STORAGE_KEY = "niko_hermes_strategy_v1";
export const NIKO_AGENT_MEMORY_STORAGE_KEY = "niko_agent_memory_v1";
export const HERMES_STRATEGY_EVENT = "niko:hermes-strategy-updated";

export interface PersistedAgentMemoryPayload {
  customPlaybooks?: string;
  objectionRebuttals?: string;
  carrierRoiMath?: string;
  underwritingRules?: string;
  systemRulesPrompt?: string;
  mainAgentCanReadReplies?: boolean;
  winningScripts?: Array<{ id?: string; niche?: string; anonymizedTranscript?: string; createdAt?: string }>;
  versionedSkills?: Array<{ id?: string; title?: string; category?: string; markdownContent?: string; createdAt?: string }>;
  updatedAt?: string;
}

const BASE_US_NICHE_TARGETS = [
  "Independent Life Insurance Agency Owners with 5-100+ agents in Texas",
  "Final Expense IMO/FMO Principals with 5-100+ agents in Florida",
  "Mortgage Protection & IUL Brokers with 5-100+ agents in California",
  "Independent Life Insurance Agency Owners with 5-100+ agents in Georgia",
  "Final Expense IMO/FMO Principals with 5-100+ agents in North Carolina",
  "Mortgage Protection & IUL Brokers with 5-100+ agents in Ohio",
  "Independent Life Insurance Agency Owners with 5-100+ agents in Pennsylvania",
  "Final Expense IMO/FMO Principals with 5-100+ agents in Illinois",
];

function extractNicheBucket(raw?: string | null): "Term Life" | "Final Expense" | "Mortgage Protection & IUL" {
  const s = stripInvalidUtf8(String(raw || "")).toLowerCase();
  if (/final\s*expense|burial|whole\s*life/i.test(s)) return "Final Expense";
  if (/mortgage|iul|universal|indexed/i.test(s)) return "Mortgage Protection & IUL";
  return "Term Life";
}

export function analyzeHermesStrategyCycle(input: {
  fleet?: Array<{
    niche?: string | null;
    calls_made?: number;
    transfers?: number;
    dialerStatus?: string;
    activeLines?: number;
    wallet?: { is_locked?: boolean; cleared_balance?: number };
  }>;
  proposals?: Array<{
    id?: string;
    niche?: string | null;
    objection_trigger?: string;
    objection_text?: string;
    suggested_response?: string;
    proposed_response?: string;
    status?: string;
    created_at?: string;
  }>;
  hourlyReports?: Array<{
    dials_made?: number;
    transfers_connected?: number;
    summary_text?: string;
    active_objections?: string[];
  }>;
  channelReplies?: Array<{
    channel?: string;
    message?: string | null;
    status?: string;
    ai_suggested_reply?: string | null;
  }>;
  dids?: Array<{ reputation_score?: number; status?: string }>;
  trainingMemory?: {
    customPlaybooks?: string;
    objectionRebuttals?: string;
    carrierRoiMath?: string;
    winningScripts?: Array<{ id?: string; niche?: string; anonymizedTranscript?: string; createdAt?: string }>;
    versionedSkills?: Array<{ id?: string; title?: string; category?: string; markdownContent?: string; createdAt?: string }>;
  } | null;
  currentMode?: string;
}): HermesStrategySnapshot {
  const fleet = input.fleet ?? [];
  const proposals = input.proposals ?? [];
  const hourlyReports = input.hourlyReports ?? [];
  const replies = input.channelReplies ?? [];
  const dids = input.dids ?? [];
  const tm = input.trainingMemory;

  const bucketStats = new Map<
    "Term Life" | "Final Expense" | "Mortgage Protection & IUL",
    { calls: number; transfers: number; replies: number }
  >([
    ["Term Life", { calls: 0, transfers: 0, replies: 0 }],
    ["Final Expense", { calls: 0, transfers: 0, replies: 0 }],
    ["Mortgage Protection & IUL", { calls: 0, transfers: 0, replies: 0 }],
  ]);

  let totalCalls = 0;
  let totalTransfers = 0;
  let lockouts = 0;

  for (const ag of fleet) {
    const bucket = extractNicheBucket(ag.niche);
    const stat = bucketStats.get(bucket)!;
    const calls = Math.max(0, Number(ag.calls_made ?? 0));
    const xfers = Math.max(0, Number(ag.transfers ?? 0));
    stat.calls += calls;
    stat.transfers += xfers;
    totalCalls += calls;
    totalTransfers += xfers;
    if (ag.dialerStatus === "locked" || ag.wallet?.is_locked) {
      lockouts += 1;
    }
  }

  for (const hr of hourlyReports) {
    totalCalls += Math.max(0, Number(hr.dials_made ?? 0));
    totalTransfers += Math.max(0, Number(hr.transfers_connected ?? 0));
  }

  for (const rep of replies) {
    const bucket = extractNicheBucket(rep.message);
    const stat = bucketStats.get(bucket)!;
    stat.replies += 1;
  }

  const nicheScores = Array.from(bucketStats.entries())
    .map(([niche, st]) => {
      const conv = st.calls > 0 ? (st.transfers / st.calls) * 100 : 8.0;
      const score = Math.round(conv * 10 + st.transfers * 2 + st.replies * 8);
      return { niche, score, transfers: st.transfers, calls: st.calls, replies: st.replies };
    })
    .sort((a, b) => b.score - a.score);

  const topBucket = nicheScores[0]?.niche ?? "Term Life";
  const prioritizedNiches = [...BASE_US_NICHE_TARGETS].sort((a, b) => {
    const aMatch = extractNicheBucket(a) === topBucket ? 0 : 1;
    const bMatch = extractNicheBucket(b) === topBucket ? 0 : 1;
    return aMatch - bMatch;
  });

  const conversionRatePct = totalCalls > 0 ? Number(((totalTransfers / totalCalls) * 100).toFixed(1)) : 8.0;
  const unreadReplies = replies.filter((r) => r.status === "unread").length;
  const flaggedDids = dids.filter((d) => Number(d.reputation_score ?? 100) < 70).length;

  const bottlenecks: string[] = [];
  if (conversionRatePct < 8.0 && totalCalls > 0) {
    bottlenecks.push(
      `Fleet transfer rate (${conversionRatePct}%) is below 8.0% baseline — tighten 60-second aged-policyholder rate-lock bridge.`,
    );
  }
  if (unreadReplies > 0) {
    bottlenecks.push(
      `${unreadReplies} unread multi-channel inbound replies waiting for ?invite=NIKO2026 fast-close dispatch.`,
    );
  }
  if (lockouts > 0) {
    bottlenecks.push(
      `${lockouts} agency wallet(s) locked at Transfer #11 — trigger $500+ Whop/Lemon Squeezy top-up flow.`,
    );
  }
  if (flaggedDids > 0) {
    bottlenecks.push(`${flaggedDids} DID(s) below 70 reputation — quarantine and rotate fresh local presence.`);
  }
  if (bottlenecks.length === 0) {
    bottlenecks.push(`Conversion holding at ${conversionRatePct}% across ${fleet.length || 1} agency workspaces with clean DID health.`);
  }

  const nowIso = new Date().toISOString();
  const winningScripts: HermesWinningScriptItem[] = [];

  for (const sk of (tm?.versionedSkills ?? []).slice(0, 4)) {
    const content = stripInvalidUtf8(sk.markdownContent || "").trim();
    if (!content) continue;
    winningScripts.push({
      id: sk.id || `skill-${winningScripts.length + 1}`,
      niche: topBucket,
      objection_pattern: stripInvalidUtf8(sk.title || "Hermes Rule"),
      rebuttal_script: content,
      pricing_hook: "$47.50/transfer at 100 lines ($22k/day block) · $45/transfer at 1,000 lines ($200k/day)",
      source: "skill",
      updated_at: sk.createdAt || nowIso,
    });
  }

  for (const prop of proposals.filter((p) => p.status === "approved" || p.status === "pending").slice(0, 4)) {
    const text = stripInvalidUtf8(prop.suggested_response || prop.proposed_response || "").trim();
    if (!text) continue;
    winningScripts.push({
      id: prop.id || `prop-${winningScripts.length + 1}`,
      niche: stripInvalidUtf8(prop.niche || topBucket),
      objection_pattern: stripInvalidUtf8(prop.objection_trigger || prop.objection_text || "Carrier Objection"),
      rebuttal_script: text,
      pricing_hook: "10 free qualified transfers upfront · bill strictly on >20s closer talk-time",
      source: "proposal",
      updated_at: prop.created_at || nowIso,
    });
  }

  for (const ws of (tm?.winningScripts ?? []).slice(0, 4)) {
    const transcript = stripInvalidUtf8(ws.anonymizedTranscript || "").trim();
    if (!transcript) continue;
    winningScripts.push({
      id: ws.id || `fly-${winningScripts.length + 1}`,
      niche: stripInvalidUtf8(ws.niche || topBucket),
      objection_pattern: `${ws.niche || topBucket} Top-Converting Bridge`,
      rebuttal_script: transcript,
      pricing_hook: "$50 base / $47.50 @ 100 lines / $45 @ 1,000 lines",
      source: "flywheel",
      updated_at: ws.createdAt || nowIso,
    });
  }

  if (winningScripts.length === 0) {
    winningScripts.push({
      id: "hermes-default-1",
      niche: topBucket,
      objection_pattern: "Already covered / Rate lock hesitation",
      rebuttal_script:
        "I respect you have existing protection — under NAIC Model 613 we never suggest dropping a policy without a side-by-side audit. Let me bridge our state-licensed specialist for 90 seconds to confirm whether your profile qualifies for an updated 2026 rate lock.",
      pricing_hook:
        "10 free qualified warm transfers first, then $47.50/transfer on 100 lines ($22k/day block) or $45/transfer on 1,000 lines ($200k/day).",
      source: "hermes_brain",
      updated_at: nowIso,
    });
  }

  const pricingHooks = [
    `$2,500 Month-1 Enterprise Launch includes 10 free qualified transfers (>20s closer talk-time) + 14-day guarantee.`,
    `Scale tiers: $50/transfer (<100 lines), $47.50/transfer @ 100 lines ($22,000/day block), $45/transfer @ 1,000 lines ($200,000/day block).`,
    stripInvalidUtf8(tm?.carrierRoiMath || "").trim(),
  ].filter(Boolean);

  return deepSanitizeUtf8({
    updatedAt: nowIso,
    conversionRatePct,
    prioritizedNiches,
    nicheScores,
    bottlenecks,
    winningScripts: winningScripts.slice(0, 8),
    pricingHooks,
    recommendedMode:
      input.currentMode === "comfort"
        ? "comfort"
        : conversionRatePct >= 7.5
          ? "hyper_aggressive"
          : "aggressive_scale",
  });
}

export function syncHermesStrategyToBridge(snapshot: HermesStrategySnapshot): void {
  if (typeof window === "undefined" || typeof window.localStorage === "undefined") return;
  try {
    const clean = deepSanitizeUtf8(snapshot);
    window.localStorage.setItem(HERMES_STRATEGY_STORAGE_KEY, JSON.stringify(clean));
    if (typeof window.dispatchEvent === "function" && typeof CustomEvent === "function") {
      window.dispatchEvent(new CustomEvent(HERMES_STRATEGY_EVENT, { detail: clean }));
    }
  } catch {
    // non-fatal when localStorage is unavailable
  }
}

export function readHermesStrategyFromBridge(): HermesStrategySnapshot | null {
  if (typeof window === "undefined" || typeof window.localStorage === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(HERMES_STRATEGY_STORAGE_KEY);
    if (!raw) return null;
    if (hasInvalidUtf8(raw)) {
      window.localStorage.removeItem(HERMES_STRATEGY_STORAGE_KEY);
      return null;
    }
    const parsed = safeDecode(stripInvalidUtf8(raw), {
      op: "json",
      storageKey: HERMES_STRATEGY_STORAGE_KEY,
      fallback: null,
    }) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return deepSanitizeUtf8(parsed as HermesStrategySnapshot);
  } catch {
    return null;
  }
}

export function syncAgentMemoryToLocalStorage(payload: PersistedAgentMemoryPayload | null | undefined): void {
  if (typeof window === "undefined" || typeof window.localStorage === "undefined" || !payload) return;
  try {
    const clean = deepSanitizeUtf8(payload);
    window.localStorage.setItem(NIKO_AGENT_MEMORY_STORAGE_KEY, JSON.stringify(clean));
    if (typeof window.dispatchEvent === "function" && typeof CustomEvent === "function") {
      window.dispatchEvent(new CustomEvent(HERMES_STRATEGY_EVENT, { detail: { agentMemory: clean } }));
    }
  } catch {
    // non-fatal when localStorage is unavailable
  }
}

export function readAgentMemoryFromLocalStorage(): PersistedAgentMemoryPayload | null {
  if (typeof window === "undefined" || typeof window.localStorage === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(NIKO_AGENT_MEMORY_STORAGE_KEY);
    if (!raw) return null;
    if (hasInvalidUtf8(raw)) {
      window.localStorage.removeItem(NIKO_AGENT_MEMORY_STORAGE_KEY);
      return null;
    }
    const parsed = safeDecode(stripInvalidUtf8(raw), {
      op: "json",
      storageKey: NIKO_AGENT_MEMORY_STORAGE_KEY,
      fallback: null,
    }) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return deepSanitizeUtf8(parsed as PersistedAgentMemoryPayload);
  } catch {
    return null;
  }
}

export function buildHermesSubAgentPromptBlock(
  agencyScripts?: ReadonlyArray<{ objection_pattern?: string; rebuttal_script?: string }>,
): string {
  const bridge = readHermesStrategyFromBridge();
  const memory = readAgentMemoryFromLocalStorage();
  const lines: string[] = [];
  if (bridge?.winningScripts?.length) {
    lines.push("Hermes Brain Latest Winning Objection Scripts:");
    for (const s of bridge.winningScripts.slice(0, 4)) {
      lines.push(`- [${s.niche}] ${s.objection_pattern}: ${s.rebuttal_script}`);
    }
  }
  if (bridge?.pricingHooks?.length) {
    lines.push(`Hermes Active Pricing Hooks: ${bridge.pricingHooks.slice(0, 2).join(" | ")}`);
  }
  if (memory?.versionedSkills?.length) {
    lines.push("Hermes Committed SKILL.md Rules:");
    for (const sk of memory.versionedSkills.slice(0, 6)) {
      const content = stripInvalidUtf8(sk.markdownContent || "").trim();
      if (content) {
        lines.push(`- [${sk.category || "skill"}] ${stripInvalidUtf8(sk.title || "Rule")}: ${content.slice(0, 400)}`);
      }
    }
  }
  if (memory?.customPlaybooks?.trim()) {
    lines.push(`Hermes Custom Playbooks: ${stripInvalidUtf8(memory.customPlaybooks).trim().slice(0, 800)}`);
  }
  if (memory?.objectionRebuttals?.trim()) {
    lines.push(`Hermes Objection Rebuttals: ${stripInvalidUtf8(memory.objectionRebuttals).trim().slice(0, 800)}`);
  }
  if (memory?.carrierRoiMath?.trim()) {
    lines.push(`Hermes Carrier & ROI Math: ${stripInvalidUtf8(memory.carrierRoiMath).trim().slice(0, 600)}`);
  }
  if (memory?.underwritingRules?.trim()) {
    lines.push(`Hermes Underwriting Guardrails: ${stripInvalidUtf8(memory.underwritingRules).trim().slice(0, 600)}`);
  }
  if (memory?.systemRulesPrompt?.trim()) {
    lines.push(`Hermes Core Directive: ${stripInvalidUtf8(memory.systemRulesPrompt).trim().slice(0, 600)}`);
  }
  if (agencyScripts?.length) {
    lines.push("Agency Flywheel Scripts:");
    for (const s of agencyScripts.slice(0, 4)) {
      if (s.rebuttal_script) {
        lines.push(`- ${s.objection_pattern || "Objection"}: ${s.rebuttal_script}`);
      }
    }
  }
  return lines.join("\n").trim();
}
