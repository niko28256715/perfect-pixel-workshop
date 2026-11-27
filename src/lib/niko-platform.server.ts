import type {
  AgentMemoryRecord,
  ChannelReplyRecord,
  ComplianceLogRecord,
  DidReputationRecord,
  HourlyAgentReportRecord,
  LockedLeadRecord,
  OutreachAccountRecord,
  OutreachChannelKind,
  PriceWaitlistRecord,
  ProspectRecordDb,
  ScriptProposalCategory,
  ScriptProposalRecord,
  SettlementRequestRecord,
  WalletRecord,
} from "./niko-platform.types";
import {
  FACEBOOK_DAILY_DM_LIMIT,
  FREE_TRIAL_TRANSFERS_TOTAL,
  GMAIL_DAILY_SEND_LIMIT,
  INSTAGRAM_DAILY_DM_LIMIT,
  LINKEDIN_DAILY_DM_LIMIT,
  TIKTOK_DAILY_DM_LIMIT,
} from "./niko-platform.types";
import type { OperationMode } from "../../niko-brain/autopilot/acquisition";
import type { RetentionAction } from "../../niko-brain/autopilot/retention";

const KEYS = {
  wallets: "niko_wallets_v1",
  lockedQueue: "niko_locked_leads_queue_v1",
  proposals: "script_proposals",
  outreach: "niko_outreach_accounts_v1",
  channelReplies: "niko_channel_replies_v1",
  prospects: "niko_prospects_v1",
  compliance: "niko_compliance_logs_v1",
  settlements: "niko_settlement_requests_v1",
  priceWaitlist: "niko_price_waitlist_v1",
  didPool: "niko_did_pool_v1",
  agencyControl: "niko_agency_controls_v1",
  hourlyReports: "niko_hourly_agent_reports_v1",
  autopilot: "niko_autopilot_settings_v1",
  retentionActions: "niko_retention_actions_v1",
  trainingStudio: "niko_training_studio_v1",
  agentMemory: "agent_memory",
} as const;

export type TrainingStudioMemory = AgentMemoryRecord;

export const NIKO_MASTER_SYSTEM_RULES = [
  "1. THROTTLE OUTBOUND LINES CONTROL: Client self-serve scales 10 to 1,000 lines (up to maxLines * 60 dials/day at 8% transfer conversion); Admin Throttle caps any agency up to maxLines * 60 dials/day; >1,000 lines requires Admin Custom approval.",
  "2. MONTH-1 ONBOARDING & HARD PAYWALL: $2,500 Month-1 Founder setup unlocks the Closer Deck with 10 free qualified warm transfers. Transfer #11 enforces a hard paywall + PII masking unless cleared balance covers the tier rate.",
  "3. QUALIFIED TALK-TIME BILLING: Bill $50/transfer (10-99 lines), $47.50/transfer or $22k/day flat (100-999 lines), or $45/transfer or $200k/day flat (1,000+ lines) STRICTLY when closer talk-time > 20 seconds.",
  "4. ANTI-CHURN LOCK: Once freeTransfersUsed > 3, self-serve cancellation/archival is locked until setup or transfer settlement is cleared.",
  "5. DAY-31 MANDATORY TRANSITION: Month-1 agencies transition cleanly at Day 31 into Basic (10-100), Enterprise (100-1,000), or Custom (1,000+).",
  "6. DAY-25 / DAY-30 RE-MATCH POOL & PRICE WAITLIST: Stalled or budget-constrained leads route into price_waitlist for Day-25 and Day-30/31 automated win-back follow-ups via ?invite=NIKO2026.",
  "7. DNC REGISTRY FAIL-CLOSED: No authoritative Federal/State DNC lookup is configured. Quarantine imported leads and never call them or describe them as registry-cleared until an audited provider returns a verified clear result.",
  "8. TCPA & SUNDAY BLACKOUT: Calling enforces Mon-Sat 8:00 AM-8:00 PM local recipient time; Sundays execute ZERO outbound calls (digital outreach only).",
].join("\n");

const DEFAULT_TRAINING_STUDIO: TrainingStudioMemory = {
  customPlaybooks:
    "Term Life & Mortgage Protection 90-second gap audit hook -> verify state license & prior carrier -> bridge warm closer cleanly under NAIC 570 & 613 rules.",
  objectionRebuttals:
    '1) "Already renewed": Offer secondary beneficiary & mortgage balance gap check. 2) "Fixed income / tight budget": Adjust guaranteed death benefit tier cleanly with specialist. 3) "Too expensive / solo agent": Tag as price_waitlist and invite to Day-31 Basic cohort.',
  carrierRoiMath:
    "Average U.S. policy benchmark: ~$1,200 Annualized Premium (AP) x 75% first-year carrier advance = ~$900 cash-on-day-one per bound policy vs $45-$50 qualified transfer cost.",
  underwritingRules:
    "Never guarantee insurability or quote exact carrier premiums on AI outbound leg. Zero savings/investment/pension framing (NAIC Model Reg 570). Strict 8 AM-8 PM recipient local Mon-Sat; Sunday closed.",
  systemRulesPrompt: NIKO_MASTER_SYSTEM_RULES,
  mainAgentCanReadReplies: true,
  winningScripts: [],
  updatedAt: new Date(0).toISOString(),
};

export type PaymentInstructionRail = "elevate_ach" | "mercury_fedwire" | "stripe_auto";

export interface AutopilotSettings {
  operationMode: OperationMode;
  paymentRail: PaymentInstructionRail;
  entityReadiness: {
    stripeAtlasDelawareLlc: boolean;
    simpleBooksSlTin: boolean;
    mercuryUsBank: boolean;
    slUsdBfca: boolean;
  };
}

const DEFAULT_AUTOPILOT_SETTINGS: AutopilotSettings = {
  operationMode: "hyper_aggressive",
  paymentRail: "elevate_ach",
  entityReadiness: {
    stripeAtlasDelawareLlc: false,
    simpleBooksSlTin: false,
    mercuryUsBank: false,
    slUsdBfca: false,
  },
};

export async function readAutopilotSettings(): Promise<AutopilotSettings> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("app_settings")
    .select("value")
    .eq("key", KEYS.autopilot)
    .maybeSingle();
  if (error) throw new Error(`Could not load autopilot settings: ${error.message}`);
  if (!data?.value) {
    await writeSetting(KEYS.autopilot, DEFAULT_AUTOPILOT_SETTINGS);
    return {
      ...DEFAULT_AUTOPILOT_SETTINGS,
      entityReadiness: { ...DEFAULT_AUTOPILOT_SETTINGS.entityReadiness },
    };
  }
  const raw = typeof data.value === "object" && !Array.isArray(data.value) ? data.value : {};
  const readinessValue = raw["entityReadiness"];
  const readiness =
    readinessValue && typeof readinessValue === "object" && !Array.isArray(readinessValue)
      ? readinessValue
      : {};
  const paymentRail = raw["paymentRail"];
  const rawMode = raw["operationMode"];
  return {
    operationMode:
      rawMode === "comfort" || rawMode === "hyper_aggressive" ? rawMode : "aggressive_scale",
    paymentRail:
      paymentRail === "mercury_fedwire" || paymentRail === "stripe_auto"
        ? paymentRail
        : "elevate_ach",
    entityReadiness: {
      stripeAtlasDelawareLlc: readiness["stripeAtlasDelawareLlc"] === true,
      simpleBooksSlTin: readiness["simpleBooksSlTin"] === true,
      mercuryUsBank: readiness["mercuryUsBank"] === true,
      slUsdBfca: readiness["slUsdBfca"] === true,
    },
  };
}

export async function writeAutopilotSettings(settings: AutopilotSettings): Promise<void> {
  await writeSetting(KEYS.autopilot, settings);
}

export async function readRetentionActions(): Promise<RetentionAction[]> {
  const actions = await readSetting<RetentionAction[]>(KEYS.retentionActions, []);
  return Array.isArray(actions) ? actions : [];
}

export async function appendRetentionActions(actions: RetentionAction[]): Promise<void> {
  if (actions.length === 0) return;
  const existing = await readRetentionActions();
  const ids = new Set(existing.map((item) => item.id));
  const oneTimeKinds = new Set(["welcome_concierge", "transfer_10_upgrade"]);
  const existingOneTimeKeys = new Set(
    existing
      .filter((item) => oneTimeKinds.has(item.kind))
      .map((item) => `${item.agencyId}:${item.kind}`),
  );
  const additions = actions.filter((item) => {
    if (ids.has(item.id)) return false;
    if (!oneTimeKinds.has(item.kind)) return true;
    const key = `${item.agencyId}:${item.kind}`;
    if (existingOneTimeKeys.has(key)) return false;
    existingOneTimeKeys.add(key);
    return true;
  });
  await writeSetting(KEYS.retentionActions, [...additions, ...existing].slice(0, 1000));
}

export interface SeededAgencyRow {
  user_id: string;
  agency_name: string;
  agent_name: string;
  plan: string;
  paid: boolean;
  auto_pay: boolean;
  calls_made: number;
  transfers: number;
  free_quota: number;
  auto_calling: boolean;
  agent_voice: string;
  niche: string;
  states: string[];
  sip_trunk: string | null;
  updated_at: string;
}

export function getSeededAgencyProfiles(nowIso = new Date().toISOString()): SeededAgencyRow[] {
  return [
    {
      user_id: "00000000-0000-4000-8000-000000000001",
      agency_name: "Apex Mutual Brokers",
      agent_name: "Ava",
      plan: "enterprise",
      paid: true,
      auto_pay: true,
      calls_made: 642,
      transfers: 14,
      free_quota: 10,
      auto_calling: true,
      agent_voice: "Ava",
      niche: "Term Life",
      states: ["TX", "FL", "GA"],
      sip_trunk: "sip:apex@telnyx.niko.ai",
      updated_at: nowIso,
    },
    {
      user_id: "00000000-0000-4000-8000-000000000002",
      agency_name: "Vanguard Senior Life",
      agent_name: "James",
      plan: "founder",
      paid: false,
      auto_pay: false,
      calls_made: 388,
      transfers: 10,
      free_quota: 10,
      auto_calling: false,
      agent_voice: "James",
      niche: "Final Expense",
      states: ["OH", "PA", "NC"],
      sip_trunk: "sip:vanguard@telnyx.niko.ai",
      updated_at: nowIso,
    },
    {
      user_id: "00000000-0000-4000-8000-000000000003",
      agency_name: "LoneStar Medicare Solutions",
      agent_name: "Sophia",
      plan: "enterprise",
      paid: true,
      auto_pay: true,
      calls_made: 514,
      transfers: 11,
      free_quota: 10,
      auto_calling: true,
      agent_voice: "Sophia",
      niche: "Mortgage Protection",
      states: ["TX", "AZ", "CO"],
      sip_trunk: "sip:lonestar@bandwidth.niko.ai",
      updated_at: nowIso,
    },
    {
      user_id: "00000000-0000-4000-8000-000000000004",
      agency_name: "Beacon Term Group",
      agent_name: "Marcus",
      plan: "enterprise",
      paid: true,
      auto_pay: true,
      calls_made: 279,
      transfers: 8,
      free_quota: 10,
      auto_calling: true,
      agent_voice: "Marcus",
      niche: "IUL & Estate Life",
      states: ["CA", "WA", "NV"],
      sip_trunk: "sip:beacon@telnyx.niko.ai",
      updated_at: nowIso,
    },
  ];
}

export interface AgencyControlFlags {
  agency_id: string;
  throttled_lines?: number;
  archived?: boolean;
  updated_at: string;
}

async function readSetting<T>(key: string, fallback: T): Promise<T> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("app_settings")
    .select("value")
    .eq("key", key)
    .maybeSingle();
  if (!data?.value) return fallback;
  return data.value as unknown as T;
}

async function writeSetting<T>(key: string, value: T): Promise<void> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.from("app_settings").upsert({
    key,
    value: value as never,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(`Failed to persist ${key}: ${error.message}`);
}

export async function readTrainingStudioMemory(): Promise<TrainingStudioMemory> {
  const fromAgentMemory = await readSetting<Partial<TrainingStudioMemory> | null>(
    KEYS.agentMemory,
    null,
  );
  const raw =
    fromAgentMemory && typeof fromAgentMemory === "object"
      ? fromAgentMemory
      : await readSetting<Partial<TrainingStudioMemory> | null>(KEYS.trainingStudio, null);

  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_TRAINING_STUDIO, winningScripts: [] };
  }
  return {
    customPlaybooks:
      typeof raw.customPlaybooks === "string" && raw.customPlaybooks.trim()
        ? raw.customPlaybooks
        : DEFAULT_TRAINING_STUDIO.customPlaybooks,
    objectionRebuttals:
      typeof raw.objectionRebuttals === "string" && raw.objectionRebuttals.trim()
        ? raw.objectionRebuttals
        : DEFAULT_TRAINING_STUDIO.objectionRebuttals,
    carrierRoiMath:
      typeof raw.carrierRoiMath === "string" && raw.carrierRoiMath.trim()
        ? raw.carrierRoiMath
        : DEFAULT_TRAINING_STUDIO.carrierRoiMath,
    underwritingRules:
      typeof raw.underwritingRules === "string" && raw.underwritingRules.trim()
        ? raw.underwritingRules
        : DEFAULT_TRAINING_STUDIO.underwritingRules,
    systemRulesPrompt:
      typeof raw.systemRulesPrompt === "string" && raw.systemRulesPrompt.trim()
        ? raw.systemRulesPrompt
        : DEFAULT_TRAINING_STUDIO.systemRulesPrompt,
    mainAgentCanReadReplies: raw.mainAgentCanReadReplies !== false,
    winningScripts: Array.isArray(raw.winningScripts) ? raw.winningScripts.slice(0, 50) : [],
    versionedSkills: Array.isArray(raw.versionedSkills) ? raw.versionedSkills.slice(0, 100) : [],
    updatedAt:
      typeof raw.updatedAt === "string" ? raw.updatedAt : DEFAULT_TRAINING_STUDIO.updatedAt,
  };
}

export async function writeTrainingStudioMemory(memory: TrainingStudioMemory): Promise<void> {
  await Promise.all([
    writeSetting(KEYS.agentMemory, memory),
    writeSetting(KEYS.trainingStudio, memory),
  ]);
}

export async function getAgencyActiveLines(agencyId: string): Promise<number> {
  const raw = await readSetting<{ activeLines?: unknown; outboundLines?: unknown[] } | null>(
    `agency_ext:${agencyId}`,
    null,
  );
  if (raw && typeof raw.activeLines === "number" && Number.isFinite(raw.activeLines)) {
    return Math.max(10, Math.round(raw.activeLines));
  }
  if (raw && Array.isArray(raw.outboundLines) && raw.outboundLines.length > 0) {
    return Math.max(10, raw.outboundLines.length);
  }
  return 10;
}

function defaultRenewalIso(fromMs = Date.now()): string {
  return new Date(fromMs + 30 * 86_400_000).toISOString();
}

function normalizeWallet(raw: WalletRecord): WalletRecord {
  return {
    ...raw,
    subscription_renews_at: raw.subscription_renews_at || defaultRenewalIso(),
  };
}

export async function readWallets(): Promise<WalletRecord[]> {
  const list = await readSetting<WalletRecord[]>(KEYS.wallets, []);
  return Array.isArray(list) ? list.map(normalizeWallet) : [];
}

export async function writeWallets(list: WalletRecord[]): Promise<void> {
  await writeSetting(KEYS.wallets, list);
}

export async function ensureAgencyWallet(
  agencyId: string,
  transfersFallback = 0,
  paidFallback = false,
): Promise<WalletRecord> {
  const wallets = await readWallets();
  const existing = wallets.find((w) => w.agency_id === agencyId);
  if (existing) return existing;

  const usedFree = Math.min(FREE_TRIAL_TRANSFERS_TOTAL, Math.max(0, transfersFallback));
  // Onboarding is not a wallet top-up. Never mint prepaid credit on a page read.
  const initialBalance = 0;
  const nowIso = new Date().toISOString();
  const created: WalletRecord = {
    id: crypto.randomUUID(),
    agency_id: agencyId,
    cleared_balance: initialBalance,
    pending_balance: 0,
    free_transfers_total: FREE_TRIAL_TRANSFERS_TOTAL,
    free_transfers_used: usedFree,
    is_locked: !paidFallback || (usedFree >= FREE_TRIAL_TRANSFERS_TOTAL && initialBalance < 50),
    subscription_renews_at: defaultRenewalIso(),
    updated_at: nowIso,
  };
  await writeWallets([created, ...wallets]);
  return created;
}

export async function upsertWallet(wallet: WalletRecord): Promise<void> {
  const wallets = await readWallets();
  const idx = wallets.findIndex((w) => w.agency_id === wallet.agency_id);
  if (idx >= 0) {
    wallets[idx] = wallet;
  } else {
    wallets.unshift(wallet);
  }
  await writeWallets(wallets);
}

export async function readLockedLeadsQueue(agencyId?: string): Promise<LockedLeadRecord[]> {
  const list = await readSetting<LockedLeadRecord[]>(KEYS.lockedQueue, []);
  const safe = Array.isArray(list) ? list : [];
  return agencyId ? safe.filter((item) => item.agency_id === agencyId) : safe;
}

export async function writeLockedLeadsQueue(list: LockedLeadRecord[]): Promise<void> {
  await writeSetting(KEYS.lockedQueue, list);
}

export async function appendLockedLead(record: LockedLeadRecord): Promise<void> {
  const list = await readLockedLeadsQueue();
  await writeLockedLeadsQueue([record, ...list]);
}

function normalizeProposal(raw: Record<string, unknown>): ScriptProposalRecord {
  const suggested = String(raw["suggested_response"] ?? raw["proposed"] ?? "");
  const trigger = String(raw["objection_trigger"] ?? raw["objection"] ?? "General");
  const current = String(raw["current_response"] ?? raw["current"] ?? "");
  const statusRaw = String(raw["status"] ?? "pending");
  const status: ScriptProposalRecord["status"] =
    statusRaw === "approved" || statusRaw === "rejected" ? statusRaw : "pending";
  const catRaw = String(raw["category"] ?? "objection");
  const category: ScriptProposalCategory =
    catRaw === "hook" || catRaw === "closing" || catRaw === "cadence" ? catRaw : "objection";

  return {
    id: String(raw["id"] ?? crypto.randomUUID()),
    agency_id: String(raw["agency_id"] ?? raw["agencyId"] ?? ""),
    agency_name: String(raw["agency_name"] ?? raw["agencyName"] ?? "Agency Partner"),
    niche: String(raw["niche"] ?? "Term Life"),
    category,
    objection_trigger: trigger,
    current_response: current,
    suggested_response: suggested,
    confidence_score: typeof raw["confidence_score"] === "number" ? raw["confidence_score"] : 92,
    transcript_snippet: String(
      raw["transcript_snippet"] ??
        raw["rationale"] ??
        "Prospect raised objection during live win-back qualification.",
    ),
    rationale: String(raw["rationale"] ?? ""),
    status,
    created_at: String(raw["created_at"] ?? raw["createdAt"] ?? new Date().toISOString()),
    ...(raw["reviewed_by"] ? { reviewed_by: String(raw["reviewed_by"]) } : {}),
    ...(raw["reviewed_at"] || raw["reviewedAt"]
      ? { reviewed_at: String(raw["reviewed_at"] ?? raw["reviewedAt"]) }
      : {}),
  };
}

export async function readScriptProposalsUnified(): Promise<ScriptProposalRecord[]> {
  const raw = await readSetting<Record<string, unknown>[]>(KEYS.proposals, []);
  const list = Array.isArray(raw) ? raw.map(normalizeProposal) : [];
  if (list.length > 0) return list;

  const seeded: ScriptProposalRecord[] = [
    {
      id: "11111111-1111-4111-8111-111111111101",
      agency_id: "00000000-0000-4000-8000-000000000001",
      agency_name: "Apex Life Partners",
      niche: "Term Life",
      objection_trigger: "I already renewed with State Farm last month",
      current_response: "Would you still like a quick comparison quote today?",
      suggested_response:
        "Glad you kept protection active. Under NAIC 613 guidelines, we can simply check for any secondary beneficiary or mortgage balance gaps - takes 90 seconds.",
      confidence_score: 94,
      transcript_snippet:
        "Prospect: I already renewed my State Farm term last month. Agent: Let's check for any mortgage balance gaps...",
      rationale: "Avoids NAIC 613 replacement friction while converting gap audits at 11.2%.",
      status: "pending",
      created_at: new Date(Date.now() - 3600_000).toISOString(),
    },
    {
      id: "11111111-1111-4111-8111-111111111102",
      agency_id: "00000000-0000-4000-8000-000000000002",
      agency_name: "Heritage Final Expense",
      niche: "Final Expense",
      objection_trigger: "My budget is tight right now on fixed income",
      current_response: "We have affordable plans starting lower.",
      suggested_response:
        "Completely understand protecting your monthly budget. Our state-licensed specialist can adjust death-benefit tiers so your guaranteed protection stays comfortable.",
      confidence_score: 91,
      transcript_snippet:
        "Prospect: Everything went up this year, money is tight. Agent: Let me bridge you to our licensed specialist to fit your budget...",
      rationale: "NAIC 570 compliant phrasing focusing on guaranteed death benefit flexibility.",
      status: "pending",
      created_at: new Date(Date.now() - 7200_000).toISOString(),
    },
  ];
  await writeSetting(KEYS.proposals, seeded);
  return seeded;
}

export async function writeScriptProposalsUnified(list: ScriptProposalRecord[]): Promise<void> {
  // Keep legacy camelCase fields mirrored on each stored entry so legacy readers still see them
  const dual = list.slice(0, 200).map((item) => ({
    ...item,
    agencyId: item.agency_id,
    agencyName: item.agency_name,
    objection: item.objection_trigger,
    current: item.current_response,
    proposed: item.suggested_response,
    createdAt: item.created_at,
    reviewedAt: item.reviewed_at,
  }));
  await writeSetting(KEYS.proposals, dual);
}

export function defaultDailyLimitForChannel(channel: OutreachChannelKind): number {
  switch (channel) {
    case "gmail":
      return GMAIL_DAILY_SEND_LIMIT;
    case "linkedin":
      return LINKEDIN_DAILY_DM_LIMIT;
    case "instagram":
      return INSTAGRAM_DAILY_DM_LIMIT;
    case "facebook":
      return FACEBOOK_DAILY_DM_LIMIT;
    case "tiktok":
      return TIKTOK_DAILY_DM_LIMIT;
  }
}

export async function readOutreachAccounts(): Promise<OutreachAccountRecord[]> {
  const existing = await readSetting<OutreachAccountRecord[] | null>(KEYS.outreach, null);
  if (Array.isArray(existing)) {
    return existing.map((acc) => {
      const dailyLimit =
        typeof acc.daily_limit === "number" && acc.daily_limit > 0
          ? acc.daily_limit
          : defaultDailyLimitForChannel(acc.channel);
      return {
        ...acc,
        daily_limit: dailyLimit,
        sent_today: Math.min(Math.max(0, acc.sent_today ?? 0), dailyLimit),
      };
    });
  }

  const now = new Date().toISOString();
  const seeded: OutreachAccountRecord[] = [
    {
      id: "gmail-pool-1",
      channel: "gmail",
      identifier: "niko.exec1@niko-winback.ai",
      sent_today: 16,
      daily_limit: GMAIL_DAILY_SEND_LIMIT,
      bounce_rate: 0.6,
      status: "active",
      notes: "Warmup cohort A · Term Life agency principals",
      updated_at: now,
    },
    {
      id: "gmail-pool-2",
      channel: "gmail",
      identifier: "niko.exec2@niko-winback.ai",
      sent_today: 18,
      daily_limit: GMAIL_DAILY_SEND_LIMIT,
      bounce_rate: 0.9,
      status: "active",
      notes: "Warmup cohort A · Final Expense principals",
      updated_at: now,
    },
    {
      id: "gmail-pool-3",
      channel: "gmail",
      identifier: "niko.exec3@niko-winback.ai",
      sent_today: 12,
      daily_limit: GMAIL_DAILY_SEND_LIMIT,
      bounce_rate: 0.4,
      status: "active",
      notes: "Warmup cohort B · Mortgage protection",
      updated_at: now,
    },
    {
      id: "gmail-pool-4",
      channel: "gmail",
      identifier: "niko.exec4@niko-winback.ai",
      sent_today: 20,
      daily_limit: GMAIL_DAILY_SEND_LIMIT,
      bounce_rate: 1.8,
      status: "active",
      notes: "Warmup cohort B · Medicare & health agency principals",
      updated_at: now,
    },
    {
      id: "gmail-pool-5",
      channel: "gmail",
      identifier: "niko.exec5@niko-winback.ai",
      sent_today: 14,
      daily_limit: GMAIL_DAILY_SEND_LIMIT,
      bounce_rate: 0.5,
      status: "active",
      notes: "Warmup cohort C · IUL & Estate Life books",
      updated_at: now,
    },
    {
      id: "gmail-pool-6",
      channel: "gmail",
      identifier: "niko.exec6@niko-winback.ai",
      sent_today: 11,
      daily_limit: GMAIL_DAILY_SEND_LIMIT,
      bounce_rate: 0.3,
      status: "active",
      notes: "Warmup cohort C · Multi-state IMO directors",
      updated_at: now,
    },
    {
      id: "gmail-pool-7",
      channel: "gmail",
      identifier: "niko.exec7@niko-winback.ai",
      sent_today: 10,
      daily_limit: GMAIL_DAILY_SEND_LIMIT,
      bounce_rate: 0.4,
      status: "active",
      notes: "Aged Gmail cohort D · Independent broker principals",
      updated_at: now,
    },
    {
      id: "gmail-pool-8",
      channel: "gmail",
      identifier: "niko.exec8@niko-winback.ai",
      sent_today: 9,
      daily_limit: GMAIL_DAILY_SEND_LIMIT,
      bounce_rate: 0.5,
      status: "active",
      notes: "Aged Gmail cohort D · Final Expense directors",
      updated_at: now,
    },
    {
      id: "gmail-pool-9",
      channel: "gmail",
      identifier: "niko.exec9@niko-winback.ai",
      sent_today: 13,
      daily_limit: GMAIL_DAILY_SEND_LIMIT,
      bounce_rate: 0.3,
      status: "active",
      notes: "Aged Gmail cohort E · Life insurance agencies",
      updated_at: now,
    },
    {
      id: "gmail-pool-10",
      channel: "gmail",
      identifier: "niko.exec10@niko-winback.ai",
      sent_today: 12,
      daily_limit: GMAIL_DAILY_SEND_LIMIT,
      bounce_rate: 0.6,
      status: "active",
      notes: "Aged Gmail cohort E · Regional IMOs",
      updated_at: now,
    },
    {
      id: "gmail-pool-11",
      channel: "gmail",
      identifier: "niko.exec11@niko-winback.ai",
      sent_today: 8,
      daily_limit: GMAIL_DAILY_SEND_LIMIT,
      bounce_rate: 0.2,
      status: "active",
      notes: "Aged Gmail cohort F · National agency principals",
      updated_at: now,
    },
    {
      id: "linkedin-worker-1",
      channel: "linkedin",
      identifier: "LinkedIn Executive Profile #1 (Founder DM Engine)",
      sent_today: 18,
      daily_limit: LINKEDIN_DAILY_DM_LIMIT,
      bounce_rate: 0,
      status: "active",
      notes: "25 DMs/day cap · 3-8m jitter active · 50 signups/day target",
      updated_at: now,
    },
    {
      id: "linkedin-worker-2",
      channel: "linkedin",
      identifier: "LinkedIn Executive Profile #2 (Founder DM Engine)",
      sent_today: 0,
      daily_limit: LINKEDIN_DAILY_DM_LIMIT,
      bounce_rate: 0,
      status: "active",
      notes: "25 DMs/day cap · 3-8m jitter active · queue 2",
      updated_at: now,
    },
    {
      id: "instagram-worker-1",
      channel: "instagram",
      identifier: "@niko.winback.exec (Instagram B2B Reel & DM)",
      sent_today: 9,
      daily_limit: INSTAGRAM_DAILY_DM_LIMIT,
      bounce_rate: 0.4,
      status: "active",
      notes: "30 DMs/day cap · Insurance producer creator outreach",
      updated_at: now,
    },
    {
      id: "facebook-worker-1",
      channel: "facebook",
      identifier: "Niko Insurance Partners (Facebook Page & Messenger DM)",
      sent_today: 8,
      daily_limit: FACEBOOK_DAILY_DM_LIMIT,
      bounce_rate: 0.2,
      status: "active",
      notes: "30 DMs/day cap · IMO group founders & brokerage owners",
      updated_at: now,
    },
    {
      id: "tiktok-worker-1",
      channel: "tiktok",
      identifier: "@niko.insurance.ai (TikTok Agency DM Worker)",
      sent_today: 7,
      daily_limit: TIKTOK_DAILY_DM_LIMIT,
      bounce_rate: 0.5,
      status: "active",
      notes: "30 DMs/day cap · Final Expense & Term Life video hooks",
      updated_at: now,
    },
  ];
  await writeSetting(KEYS.outreach, seeded);
  return seeded;
}

export async function writeOutreachAccounts(list: OutreachAccountRecord[]): Promise<void> {
  await writeSetting(KEYS.outreach, list);
}

export async function readChannelReplies(): Promise<ChannelReplyRecord[]> {
  const existing = await readSetting<ChannelReplyRecord[] | null>(KEYS.channelReplies, null);
  if (Array.isArray(existing)) return existing;

  const now = Date.now();
  const seeded: ChannelReplyRecord[] = [
    {
      id: "reply-gmail-1",
      channel: "gmail",
      account_identifier: "niko.exec1@niko-winback.ai",
      sender_name: "Derek Whitaker",
      sender_handle: "derek@whitakerlife.com",
      agency_name: "Whitaker Life Partners",
      message:
        "We have 4,200 aged Term Life leads from 2023-2024. If we start on 100 lines, does the $47.50 transfer discount apply right away?",
      status: "unread",
      ai_suggested_reply:
        "Yes, scaling to 100 active lines drops your transfer rate to $47.50 (or $22k/day flat block, saving $2k/day) immediately after your 10 free Month-1 proof transfers. Here is your ?invite=NIKO2026 onboarding link.",
      received_at: new Date(now - 28 * 60_000).toISOString(),
    },
    {
      id: "reply-linkedin-1",
      channel: "linkedin",
      account_identifier: "LinkedIn Executive Profile #1 (Founder DM Engine)",
      sender_name: "Elena Morales",
      sender_handle: "linkedin.com/in/elenamorales-imo",
      agency_name: "Sunbelt Senior Benefits",
      message:
        "Saw your post on TCPA 8-8 Mon-Sat windows. Can my 6 closers receive instant WhatsApp hot deal cards on Final Expense transfers?",
      status: "unread",
      ai_suggested_reply:
        "Yes—every qualified bridge (>20s closer talk-time) pushes a structured Hot Deal Card to your closers with [DONE - POLICY BOUND], [NOT DONE - CALLBACK], and [LOSS] controls.",
      received_at: new Date(now - 95 * 60_000).toISOString(),
    },
    {
      id: "reply-ig-1",
      channel: "instagram",
      account_identifier: "@niko.winback.exec (Instagram B2B Reel & DM)",
      sender_name: "Jordan Brooks",
      sender_handle: "@jordanbrooks.insurance",
      agency_name: "Brooks Protection Agency",
      message:
        "Interested in the 10 free warm transfers, but $2,500 setup feels heavy this month until Q2 renewals clear.",
      status: "replied",
      ai_suggested_reply:
        "No problem Jordan—added you to our Day-31 Basic cohort waitlist with ?invite=NIKO2026 so we lock your spot as soon as Q2 renewals settle.",
      received_at: new Date(now - 4 * 3600_000).toISOString(),
      replied_at: new Date(now - 3 * 3600_000).toISOString(),
    },
    {
      id: "reply-fb-1",
      channel: "facebook",
      account_identifier: "Niko Insurance Partners (Facebook Page & Messenger DM)",
      sender_name: "Travis Caldwell",
      sender_handle: "fb.com/travis.caldwell.insurance",
      agency_name: "Caldwell Mortgage Protection",
      message: "Do you support BYO-SIP on Telnyx for 250 lines and Sunday strict dialer blackout?",
      status: "unread",
      ai_suggested_reply:
        "Yes—BYO Telnyx/Twilio/Bandwidth SIP trunks scale 10 to 1,000 lines self-serve with automatic Sunday blackout enforcement and STIR/SHAKEN A-attestation checks.",
      received_at: new Date(now - 6 * 3600_000).toISOString(),
    },
  ];
  await writeSetting(KEYS.channelReplies, seeded);
  return seeded;
}

export async function writeChannelReplies(list: ChannelReplyRecord[]): Promise<void> {
  await writeSetting(KEYS.channelReplies, list.slice(0, 200));
}

export async function readProspectsStore(): Promise<ProspectRecordDb[]> {
  const existing = await readSetting<ProspectRecordDb[] | null>(KEYS.prospects, null);
  return Array.isArray(existing) ? existing : [];
}

export async function upsertProspectRecord(record: ProspectRecordDb): Promise<void> {
  const existing = await readProspectsStore();
  const filtered = existing.filter((p) => p.id !== record.id);
  await writeSetting(KEYS.prospects, [record, ...filtered].slice(0, 300));
}

export async function readPriceWaitlist(): Promise<PriceWaitlistRecord[]> {
  const existing = await readSetting<PriceWaitlistRecord[]>(KEYS.priceWaitlist, []);
  if (Array.isArray(existing) && existing.length > 0) return existing;

  const seeded: PriceWaitlistRecord[] = [
    {
      id: "pw-1",
      contact_name: "Marcus Vance",
      agency_name: "Vance Family Assurance",
      email: "marcus@vancefamily.insure",
      channel: "gmail",
      reason: "Requested Basic cohort after $2,500 budget check",
      days_elapsed: 25,
      status: "waiting",
      created_at: new Date(Date.now() - 25 * 86400_000).toISOString(),
    },
    {
      id: "pw-2",
      contact_name: "Sandra Kowalski",
      agency_name: "Great Lakes Protection",
      email: "sandra@glprotection.com",
      channel: "linkedin",
      reason: "Awaiting Q2 carrier commission payout before onboarding",
      days_elapsed: 31,
      status: "waiting",
      created_at: new Date(Date.now() - 31 * 86400_000).toISOString(),
    },
  ];
  await writeSetting(KEYS.priceWaitlist, seeded);
  return seeded;
}

export async function writePriceWaitlist(list: PriceWaitlistRecord[]): Promise<void> {
  await writeSetting(KEYS.priceWaitlist, list);
}

export async function readComplianceLogs(agencyId?: string): Promise<ComplianceLogRecord[]> {
  const existing = await readSetting<ComplianceLogRecord[]>(KEYS.compliance, []);
  let list = Array.isArray(existing) ? existing : [];
  if (list.length === 0) {
    list = [
      {
        id: "comp-1",
        agency_id: "00000000-0000-4000-8000-000000000001",
        agency_name: "Apex Life Partners",
        call_sid: "CA998124001",
        event_type: "DNC_VERBAL_OPTOUT",
        state: "TX",
        details:
          'Detected verbal opt-out phrase "stop calling"; permanently suppressed in sub-500ms.',
        created_at: new Date(Date.now() - 1800_000).toISOString(),
      },
      {
        id: "comp-2",
        agency_id: "00000000-0000-4000-8000-000000000001",
        agency_name: "Apex Life Partners",
        call_sid: "CA998124009",
        event_type: "NAIC_570_SANITIZED",
        state: "FL",
        details:
          'Intercepted banned term "savings plan" and replaced with "guaranteed death benefit".',
        created_at: new Date(Date.now() - 5400_000).toISOString(),
      },
    ];
    await writeSetting(KEYS.compliance, list);
  }
  return agencyId ? list.filter((l) => l.agency_id === agencyId) : list;
}

export async function appendComplianceLog(entry: ComplianceLogRecord): Promise<void> {
  const list = await readComplianceLogs();
  await writeSetting(KEYS.compliance, [entry, ...list].slice(0, 300));
}

export async function readSettlementRequests(
  agencyId?: string,
): Promise<SettlementRequestRecord[]> {
  const existing = await readSetting<SettlementRequestRecord[]>(KEYS.settlements, []);
  let list = Array.isArray(existing) ? existing : [];
  if (list.length === 0) {
    list = [
      {
        id: "settle-demo-1",
        agency_id: "00000000-0000-4000-8000-000000000001",
        agency_name: "Apex Mutual Brokers",
        amount: 2500,
        rail: "elevate_ach",
        reference_code: "ELV-ACH-88412",
        status: "pending",
        created_at: new Date(Date.now() - 2400_000).toISOString(),
      },
      {
        id: "settle-demo-2",
        agency_id: "00000000-0000-4000-8000-000000000002",
        agency_name: "Vanguard Senior Life",
        amount: 500,
        rail: "stripe",
        reference_code: "pi_3Qx8Niko500",
        status: "pending",
        created_at: new Date(Date.now() - 900_000).toISOString(),
      },
    ];
    await writeSetting(KEYS.settlements, list);
  }
  return agencyId ? list.filter((s) => s.agency_id === agencyId) : list;
}

export async function writeSettlementRequests(list: SettlementRequestRecord[]): Promise<void> {
  await writeSetting(KEYS.settlements, list.slice(0, 200));
}

export async function readDidPool(): Promise<DidReputationRecord[]> {
  const existing = await readSetting<DidReputationRecord[]>(KEYS.didPool, []);
  if (Array.isArray(existing) && existing.length > 0) return existing;

  const seeded: DidReputationRecord[] = [
    {
      id: "did-1",
      agency_id: "00000000-0000-4000-8000-000000000001",
      agency_name: "Apex Mutual Brokers",
      did_number: "+1 (214) 555-0142",
      state: "TX",
      carrier: "Telnyx STIR/SHAKEN",
      attestation: "A",
      reputation_score: 96,
      calls_today: 42,
      max_daily: 50,
      status: "healthy",
    },
    {
      id: "did-2",
      agency_id: "00000000-0000-4000-8000-000000000002",
      agency_name: "Vanguard Senior Life",
      did_number: "+1 (305) 555-0188",
      state: "OH",
      carrier: "Telnyx STIR/SHAKEN",
      attestation: "B",
      reputation_score: 64,
      calls_today: 48,
      max_daily: 50,
      status: "flagged",
    },
    {
      id: "did-3",
      agency_id: "00000000-0000-4000-8000-000000000003",
      agency_name: "LoneStar Medicare Solutions",
      did_number: "+1 (512) 555-0119",
      state: "TX",
      carrier: "Bandwidth Direct",
      attestation: "A",
      reputation_score: 92,
      calls_today: 46,
      max_daily: 50,
      status: "healthy",
    },
    {
      id: "did-4",
      agency_id: "00000000-0000-4000-8000-000000000004",
      agency_name: "Beacon Term Group",
      did_number: "+1 (415) 555-0174",
      state: "CA",
      carrier: "Telnyx STIR/SHAKEN",
      attestation: "A",
      reputation_score: 94,
      calls_today: 31,
      max_daily: 50,
      status: "healthy",
    },
  ];
  await writeSetting(KEYS.didPool, seeded);
  return seeded;
}

export async function writeDidPool(list: DidReputationRecord[]): Promise<void> {
  await writeSetting(KEYS.didPool, list);
}

export async function readAgencyControls(): Promise<Record<string, AgencyControlFlags>> {
  const map = await readSetting<Record<string, AgencyControlFlags>>(KEYS.agencyControl, {});
  return map && typeof map === "object" ? map : {};
}

export async function writeAgencyControls(map: Record<string, AgencyControlFlags>): Promise<void> {
  await writeSetting(KEYS.agencyControl, map);
}

export async function readHourlyAgentReports(
  agencyId?: string,
): Promise<HourlyAgentReportRecord[]> {
  const existing = await readSetting<HourlyAgentReportRecord[]>(KEYS.hourlyReports, []);
  let list = Array.isArray(existing) ? existing : [];
  if (list.length === 0) {
    const now = Date.now();
    list = [
      {
        id: "hr-seed-1",
        agency_id: "00000000-0000-4000-8000-000000000001",
        agent_name: "Ava",
        hour_timestamp: new Date(now - 3600_000).toISOString(),
        dials_made: 54,
        transfers_connected: 5,
        active_objections: ["Already renewed with existing carrier", "Monthly budget check"],
        summary_text:
          "Ava completed 54 TX/FL Term Life win-back dials with 5 warm closer bridges (>20s talk-time).",
        status_flag: "nominal",
      },
      {
        id: "hr-seed-2",
        agency_id: "00000000-0000-4000-8000-000000000002",
        agent_name: "James",
        hour_timestamp: new Date(now - 5400_000).toISOString(),
        dials_made: 39,
        transfers_connected: 3,
        active_objections: ["Fixed income rate hesitation"],
        summary_text:
          "James paused at Transfer #10 lockout; OH DID dropped to 64 reputation - awaiting Elevate ACH settlement.",
        status_flag: "paused",
      },
      {
        id: "hr-seed-3",
        agency_id: "00000000-0000-4000-8000-000000000003",
        agent_name: "Sophia",
        hour_timestamp: new Date(now - 7200_000).toISOString(),
        dials_made: 48,
        transfers_connected: 4,
        active_objections: ["Spouse joint decision"],
        summary_text:
          "Sophia cleared 4 Mortgage Protection warm bridges across TX & CO within local TCPA window.",
        status_flag: "nominal",
      },
      {
        id: "hr-seed-4",
        agency_id: "00000000-0000-4000-8000-000000000004",
        agent_name: "Marcus",
        hour_timestamp: new Date(now - 9000_000).toISOString(),
        dials_made: 33,
        transfers_connected: 2,
        active_objections: ["Opening hook clarity"],
        summary_text:
          "Marcus running California & Nevada IUL win-back cadence with 94 DID reputation and zero DNC alerts.",
        status_flag: "nominal",
      },
    ];
    await writeSetting(KEYS.hourlyReports, list);
  }
  return agencyId ? list.filter((r) => r.agency_id === agencyId) : list;
}

export async function appendHourlyAgentReport(entry: HourlyAgentReportRecord): Promise<void> {
  const list = await readHourlyAgentReports();
  await writeSetting(KEYS.hourlyReports, [entry, ...list].slice(0, 200));
}
