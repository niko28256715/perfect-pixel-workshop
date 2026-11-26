import { STATE_TIMEZONE_MAP, US_TIMEZONES } from "./cadence";
import { detectOptOut, sanitizeLifeInsurancePitch } from "./compliance";

export const NIKO_ENGINE_LIMITS = {
  callsPerLinePerDay: 60,
  dialsPerDidPerDay: 50,
  baselineTransferRate: 0.08,
  callingDaysPerMonth: 26,
  amdDropWindowMs: 1_500,
  monthOneSetupUsd: 2_500,
  freeTransfers: 10,
  transferPriceUsd: 50,
  scale100TransferPriceUsd: 47.5,
  scale100DailyBlockUsd: 22_000,
  scale100DailySavingsUsd: 2_000,
  enterprise1000TransferPriceUsd: 45,
  enterprise1000DailyBlockUsd: 200_000,
  enterprise1000DailySavingsUsd: 16_000,
  billableCloserTalkTimeSeconds: 20,
  minimumDepositUsd: 500,
  selfServeMinLines: 10,
  selfServeMaxLines: 1_000,
} as const;

export const NIKO_TRANSFER_VELOCITY_BENCHMARKS = [8.4, 9.2, 8.1, 10.6] as const;

export interface VolumeTierPricing {
  tierId: "standard" | "scale_100" | "custom_1000";
  label: string;
  transferRateUsd: number;
  dailyBlockPriceUsd: number | null;
  dailyBlockStandardUsd: number | null;
  dailyBlockSavingsUsd: number;
  requiresCustomApproval: boolean;
}

export function getVolumeTierPricing(activeLines: number): VolumeTierPricing {
  if (activeLines >= 1_000) {
    return {
      tierId: "custom_1000",
      label: "1,000+ Lines Enterprise",
      transferRateUsd: NIKO_ENGINE_LIMITS.enterprise1000TransferPriceUsd,
      dailyBlockPriceUsd: NIKO_ENGINE_LIMITS.enterprise1000DailyBlockUsd,
      dailyBlockStandardUsd: 216_000,
      dailyBlockSavingsUsd: NIKO_ENGINE_LIMITS.enterprise1000DailySavingsUsd,
      requiresCustomApproval: activeLines > NIKO_ENGINE_LIMITS.selfServeMaxLines,
    };
  }
  if (activeLines >= 100) {
    return {
      tierId: "scale_100",
      label: "100–999 Lines Scale",
      transferRateUsd: NIKO_ENGINE_LIMITS.scale100TransferPriceUsd,
      dailyBlockPriceUsd: NIKO_ENGINE_LIMITS.scale100DailyBlockUsd,
      dailyBlockStandardUsd: 24_000,
      dailyBlockSavingsUsd: NIKO_ENGINE_LIMITS.scale100DailySavingsUsd,
      requiresCustomApproval: false,
    };
  }
  return {
    tierId: "standard",
    label: "10–99 Lines Standard",
    transferRateUsd: NIKO_ENGINE_LIMITS.transferPriceUsd,
    dailyBlockPriceUsd: null,
    dailyBlockStandardUsd: null,
    dailyBlockSavingsUsd: 0,
    requiresCustomApproval: false,
  };
}

export type Day31PlanTierId = "basic" | "enterprise" | "custom";

export const DAY31_PLAN_TIERS: ReadonlyArray<{
  id: Day31PlanTierId;
  name: string;
  lineRange: string;
  minLines: number;
  maxLines: number | null;
  maxStates: 5 | 50;
  rateLabel: string;
  summary: string;
}> = [
  {
    id: "basic",
    name: "Basic",
    lineRange: "10–100 Lines",
    minLines: 10,
    maxLines: 100,
    maxStates: 5,
    rateLabel: "$50.00 / transfer",
    summary: "Standard CPaaS win-back desk with TCPA firewall & local DID pool.",
  },
  {
    id: "enterprise",
    name: "Enterprise",
    lineRange: "100–1,000 Lines",
    minLines: 100,
    maxLines: 1_000,
    maxStates: 50,
    rateLabel: "$47.50 / transfer · $22k/day block",
    summary:
      "Full multi-voice rotation, 100+ line volume pricing, and daily block savings ($2k/day).",
  },
  {
    id: "custom",
    name: "Custom",
    lineRange: "1,000+ Lines",
    minLines: 1_000,
    maxLines: null,
    maxStates: 50,
    rateLabel: "$45.00 / transfer · $200k/day block",
    summary:
      "Super-Admin custom trunk allocation ($16,000/day block savings) & dedicated SIP lanes.",
  },
];

export interface DialerCapacity {
  dailyDials: number;
  maxDailyTransfers: number;
  maxMonthlyTransfers: number;
  affordableTransfers: number;
  cappedTransfers: number;
  transferRateUsd: number;
  dailyBlockPriceUsd: number | null;
  dailyBlockSavingsUsd: number;
  tierLabel: string;
  requiresCustomApproval: boolean;
}

export function calculateDialerCapacity(
  activeLines: number,
  cleanUploadedLeadsCount: number,
  depositUsd: number,
): DialerCapacity {
  if (!Number.isInteger(activeLines) || activeLines < 0) {
    throw new RangeError("Active line count must be a non-negative integer.");
  }
  if (!Number.isInteger(cleanUploadedLeadsCount) || cleanUploadedLeadsCount < 0) {
    throw new RangeError("Clean uploaded lead count must be a non-negative integer.");
  }
  if (!Number.isFinite(depositUsd) || depositUsd < 0) {
    throw new RangeError("Deposit amount must be a non-negative number.");
  }

  const pricing = getVolumeTierPricing(activeLines);
  const dailyDials = activeLines * NIKO_ENGINE_LIMITS.callsPerLinePerDay;
  const maxDailyTransfers = Math.floor(dailyDials * NIKO_ENGINE_LIMITS.baselineTransferRate);
  const maxMonthlyTransfers = maxDailyTransfers * NIKO_ENGINE_LIMITS.callingDaysPerMonth;
  const affordableTransfers = Math.floor(depositUsd / pricing.transferRateUsd);

  return {
    dailyDials,
    maxDailyTransfers,
    maxMonthlyTransfers,
    affordableTransfers,
    cappedTransfers: Math.min(affordableTransfers, maxMonthlyTransfers, cleanUploadedLeadsCount),
    transferRateUsd: pricing.transferRateUsd,
    dailyBlockPriceUsd: pricing.dailyBlockPriceUsd,
    dailyBlockSavingsUsd: pricing.dailyBlockSavingsUsd,
    tierLabel: pricing.label,
    requiresCustomApproval: pricing.requiresCustomApproval,
  };
}

export interface DialPolicyInput {
  dayOfWeek: number;
  callsOnLineToday: number;
  dialsOnDidToday: number;
  activeBridgedCalls: number;
  availableClosers: number;
}

export type DialPolicyResult =
  | { allowed: true }
  | {
      allowed: false;
      reason:
        "invalid_day" | "sunday_blackout" | "line_daily_cap" | "did_daily_cap" | "closer_capacity";
    };

export function evaluateDialPolicy(input: DialPolicyInput): DialPolicyResult {
  if (!Number.isInteger(input.dayOfWeek) || input.dayOfWeek < 0 || input.dayOfWeek > 6) {
    return { allowed: false, reason: "invalid_day" };
  }
  if (input.dayOfWeek === 0) return { allowed: false, reason: "sunday_blackout" };
  if (input.callsOnLineToday >= NIKO_ENGINE_LIMITS.callsPerLinePerDay) {
    return { allowed: false, reason: "line_daily_cap" };
  }
  if (input.dialsOnDidToday >= NIKO_ENGINE_LIMITS.dialsPerDidPerDay) {
    return { allowed: false, reason: "did_daily_cap" };
  }
  if (input.activeBridgedCalls >= input.availableClosers) {
    return { allowed: false, reason: "closer_capacity" };
  }
  return { allowed: true };
}

export function estimateBaselineTransfers(calls: number): number {
  if (!Number.isFinite(calls) || calls < 0) {
    throw new RangeError("Call count must be a non-negative number.");
  }
  return calls * NIKO_ENGINE_LIMITS.baselineTransferRate;
}

export function shouldDropForAmd(speechDurationMs: number): boolean {
  return (
    Number.isFinite(speechDurationMs) &&
    speechDurationMs >= 0 &&
    speechDurationMs <= NIKO_ENGINE_LIMITS.amdDropWindowMs
  );
}

export function calculateTransferCharge(closerTalkTimeSeconds: number, activeLines = 10): number {
  if (!Number.isFinite(closerTalkTimeSeconds) || closerTalkTimeSeconds < 0) {
    throw new RangeError("Closer talk time must be a non-negative number.");
  }
  const unitRate = getVolumeTierPricing(activeLines).transferRateUsd;
  return closerTalkTimeSeconds > NIKO_ENGINE_LIMITS.billableCloserTalkTimeSeconds ? unitRate : 0;
}

export interface TransferAuthorization {
  monthOneSetupPaid: boolean;
  transfersCompleted: number;
  clearedWalletBalance: number;
  activeLines?: number;
}

export function authorizeNextTransfer(account: TransferAuthorization): {
  allowed: boolean;
  reason?: "setup_payment_required" | "transfer_paywall";
} {
  if (!account.monthOneSetupPaid) return { allowed: false, reason: "setup_payment_required" };
  if (account.transfersCompleted < NIKO_ENGINE_LIMITS.freeTransfers) return { allowed: true };
  const unitRate = getVolumeTierPricing(account.activeLines ?? 10).transferRateUsd;
  if (account.clearedWalletBalance < unitRate) {
    return { allowed: false, reason: "transfer_paywall" };
  }
  return { allowed: true };
}

export function calculateDepositUnlock(
  depositUsd: number,
  lockedLeadCount = Number.POSITIVE_INFINITY,
  activeLines = 10,
): {
  unlockedLeads: number;
  remainingCredit: number;
  stillLocked: number;
  transferRateUsd: number;
} {
  if (!Number.isFinite(depositUsd) || depositUsd < NIKO_ENGINE_LIMITS.minimumDepositUsd) {
    throw new RangeError(
      `Custom deposits must be at least $${NIKO_ENGINE_LIMITS.minimumDepositUsd}.`,
    );
  }
  if (
    lockedLeadCount !== Number.POSITIVE_INFINITY &&
    (!Number.isInteger(lockedLeadCount) || lockedLeadCount < 0)
  ) {
    throw new RangeError("Locked lead count must be a non-negative integer.");
  }

  const transferRateUsd = getVolumeTierPricing(activeLines).transferRateUsd;
  const affordable = Math.floor(depositUsd / transferRateUsd);
  const unlockedLeads = Math.min(affordable, lockedLeadCount);
  const remainingCredit = Number((depositUsd - unlockedLeads * transferRateUsd).toFixed(2));
  const stillLocked =
    lockedLeadCount === Number.POSITIVE_INFINITY ? 0 : lockedLeadCount - unlockedLeads;
  return { unlockedLeads, remainingCredit, stillLocked, transferRateUsd };
}

const PRICE_OBJECTION_PATTERN =
  /\b(?:too expensive|out of (?:my )?budget|can't afford|cannot afford|price(?:y)?|costs? too much|budget is tight|not in (?:my )?budget|solo agent)\b/i;

export function isPriceWaitlistObjection(message: string): boolean {
  return PRICE_OBJECTION_PATTERN.test(message);
}

export type NikoFallbackMode = "admin_hermes" | "demo_roleplay" | "client_copilot";

export interface NikoFallbackMessage {
  role: "user" | "assistant";
  content: string;
}

export function buildNikoFallbackReply(
  messages: NikoFallbackMessage[],
  mode: NikoFallbackMode,
  context = "",
): string {
  const lastUserMessage = [...messages].reverse().find((message) => message.role === "user");
  const latestUserMessage = lastUserMessage?.content.trim() ?? "";
  const latestRequest = latestUserMessage.slice(0, 240);
  const agency = context.match(/\bAgency:\s*([^.\n]+)/i)?.[1]?.trim();
  const linesMatch = context.match(/\b(?:active calling )?lines:\s*(\d+)/i);
  const lineCount = linesMatch ? Number(linesMatch[1]) : null;
  const priorUserMessages = messages
    .filter((message) => message.role === "user")
    .slice(-3, -1)
    .map((message) => message.content.trim())
    .filter(Boolean);

  if (mode === "demo_roleplay") {
    if (/demo call has connected|first briefly roleplay/i.test(latestUserMessage)) {
      return "As a policyholder, I have let my life coverage lapse and I am cautious about restarting because I am unsure what it will cost. Stepping out of roleplay: Niko can help your team prioritize follow-up conversations, but results depend on your lead data and carrier rules. How many active calling lines does your agency run?";
    }

    return `I understand the concern about ${latestRequest || "restarting a lapsed policy"}. As the policyholder, I would want a clear explanation of the coverage, cost, and next step before deciding. Stepping out of roleplay, keep the conversation consultative and avoid promising a sale or a specific result. What would you like to explore next about your agency's follow-up workflow?`;
  }

  const contextLine = agency ? ` For ${agency},` : "";
  if (/activate|checkout|deposit|payment/i.test(latestUserMessage)) {
    return `${contextLine} before activating anything, confirm the setup payment is settled, the lead list is clean and authorized, and an eligible closer is available. The first $${NIKO_ENGINE_LIMITS.minimumDepositUsd} deposit is the minimum; transfer capacity is still limited by clean leads, calling limits, and available closer capacity. Which of those checks should we review first?`.trim();
  }

  if (isPriceWaitlistObjection(latestUserMessage)) {
    return `${contextLine} a practical next step is to avoid overcommitting: the minimum custom deposit is $${NIKO_ENGINE_LIMITS.minimumDepositUsd}, and each billable transfer is $${NIKO_ENGINE_LIMITS.transferPriceUsd} after the ${NIKO_ENGINE_LIMITS.freeTransfers} free transfers. You can compare the expected lead volume with the capped transfer capacity before deciding, or defer activation while the budget is tight. What monthly spend ceiling should the plan respect?`.trim();
  }

  if (/line|dial|capacity|transfer|volume|lead/i.test(latestUserMessage) && lineCount !== null) {
    const dailyDials = lineCount * NIKO_ENGINE_LIMITS.callsPerLinePerDay;
    const estimatedTransfers = Math.floor(dailyDials * NIKO_ENGINE_LIMITS.baselineTransferRate);
    return `${contextLine} the current ${lineCount}-line setup has a planning ceiling of ${dailyDials} dials per day (${NIKO_ENGINE_LIMITS.callsPerLinePerDay} per line). At the ${NIKO_ENGINE_LIMITS.baselineTransferRate * 100}% baseline, that is about ${estimatedTransfers} potential transfers per day, not a guarantee. Keep the final plan capped by clean authorized leads, DID limits, local calling windows, and available closers. Are you reviewing daily capacity or a specific bottleneck?`.trim();
  }

  const conversationHint = priorUserMessages.length
    ? ` This follows your earlier question about "${priorUserMessages[priorUserMessages.length - 1]?.slice(0, 100)}".`
    : "";
  const quotedRequest = latestRequest ? ` I understand you're asking: "${latestRequest}".` : "";

  if (mode === "admin_hermes") {
    return `Hermes operational fallback is active.${quotedRequest}${conversationHint} I cannot verify a live system change from this response, so treat this as guidance rather than an executed action. Check the relevant fleet telemetry, confirm each line stays within ${NIKO_ENGINE_LIMITS.callsPerLinePerDay} calls per day and each DID within ${NIKO_ENGINE_LIMITS.dialsPerDidPerDay}, then verify calling windows and closer capacity before changing campaign status. Which metric or action should I break down first?`;
  }

  return `Niko client co-pilot is ready.${quotedRequest}${contextLine} start with the live workspace counters, then confirm the approved script and lead eligibility before adjusting a campaign. Capacity planning is limited by ${NIKO_ENGINE_LIMITS.callsPerLinePerDay} calls per line per day, ${NIKO_ENGINE_LIMITS.dialsPerDidPerDay} dials per DID per day, local calling rules, and available closers. Tell me whether you want help with workspace stats, lead follow-up, or an objection response.`.trim();
}

export interface CloserConcurrencyEvaluation {
  activeLines: number;
  projectedDailyDials: number;
  projectedDailyTransfers: number;
  requiredCloserSeats: number;
  availableClosers: number;
  concurrencyUtilizationPct: number;
  governorStatus: "optimal" | "elevated" | "saturated";
}

export function evaluateCloserConcurrency(input: {
  activeLines: number;
  availableClosers?: number;
  activeBridgedCalls?: number;
}): CloserConcurrencyEvaluation {
  const safeLines = Math.max(0, Math.round(input.activeLines));
  const projectedDailyDials = safeLines * NIKO_ENGINE_LIMITS.callsPerLinePerDay;
  const projectedDailyTransfers = Math.floor(
    projectedDailyDials * NIKO_ENGINE_LIMITS.baselineTransferRate,
  );
  // Assuming an 8-hour active dialing shift where a licensed closer closes ~2.5 bridges/hr (~20/day)
  const requiredCloserSeats =
    projectedDailyTransfers === 0 ? 0 : Math.max(1, Math.ceil(projectedDailyTransfers / 20));
  const availableClosers = Math.max(
    1,
    Math.round(input.availableClosers ?? Math.max(requiredCloserSeats, 4)),
  );
  const activeBridged = Math.max(
    0,
    Math.round(input.activeBridgedCalls ?? Math.round(projectedDailyTransfers / 16)),
  );
  const seatRatio = requiredCloserSeats / availableClosers;
  const liveRatio = activeBridged / availableClosers;
  const concurrencyUtilizationPct = Math.min(100, Math.round(Math.max(seatRatio, liveRatio) * 100));
  const governorStatus =
    concurrencyUtilizationPct >= 90
      ? "saturated"
      : concurrencyUtilizationPct >= 70
        ? "elevated"
        : "optimal";

  return {
    activeLines: safeLines,
    projectedDailyDials,
    projectedDailyTransfers,
    requiredCloserSeats,
    availableClosers,
    concurrencyUtilizationPct,
    governorStatus,
  };
}

export interface FleetEngineSnapshot {
  totalAgencies: number;
  activeAgencies: number;
  liveDialingLines: number;
  totalAllocatedLines: number;
  totalProjectedDailyDials: number;
  totalProjectedDailyTransfers: number;
  transfer11LockedCount: number;
  weightedUnitRateUsd: number;
  closerConcurrencyPct: number;
  requiredCloserSeats: number;
  governorStatus: "optimal" | "elevated" | "saturated";
  outreachActiveAccounts: number;
  outreachTotalAccounts: number;
  outreachSentToday: number;
  outreachDailyCapacity: number;
  outreachUtilizationPct: number;
  scaleModeLabel: string;
}

export function computeFleetEngineSnapshot(input: {
  fleet: ReadonlyArray<{
    activeLines: number;
    auto_calling: boolean;
    archived?: boolean;
    dialerStatus: string;
    transfers: number;
    paid: boolean;
    wallet: {
      cleared_balance: number;
      is_locked: boolean;
      free_transfers_used: number;
    };
  }>;
  outreach: ReadonlyArray<{
    sent_today: number;
    daily_limit: number;
    status: string;
  }>;
  operationMode: "comfort" | "aggressive_scale" | "hyper_aggressive";
}): FleetEngineSnapshot {
  const nonArchived = input.fleet.filter((a) => !a.archived && a.dialerStatus !== "archived");
  const activeFleet = nonArchived.filter(
    (a) => a.auto_calling && a.dialerStatus === "active" && !a.wallet.is_locked,
  );
  const liveDialingLines = activeFleet.reduce((sum, a) => sum + Math.max(0, a.activeLines), 0);
  const totalAllocatedLines = nonArchived.reduce((sum, a) => sum + Math.max(0, a.activeLines), 0);

  let totalProjectedDailyDials = 0;
  let totalProjectedDailyTransfers = 0;
  let weightedRateSum = 0;

  for (const agency of activeFleet) {
    const cap = calculateDialerCapacity(
      Math.max(0, agency.activeLines),
      Math.max(agency.activeLines * NIKO_ENGINE_LIMITS.callsPerLinePerDay, 10_000),
      Math.max(agency.wallet.cleared_balance, NIKO_ENGINE_LIMITS.minimumDepositUsd),
    );
    totalProjectedDailyDials += cap.dailyDials;
    totalProjectedDailyTransfers += cap.maxDailyTransfers;
    weightedRateSum += cap.transferRateUsd * Math.max(1, agency.activeLines);
  }

  const weightedUnitRateUsd =
    liveDialingLines > 0
      ? Number((weightedRateSum / liveDialingLines).toFixed(2))
      : NIKO_ENGINE_LIMITS.transferPriceUsd;

  const transfer11LockedCount = nonArchived.filter((agency) => {
    if (agency.wallet.is_locked || agency.dialerStatus === "locked") return true;
    const auth = authorizeNextTransfer({
      monthOneSetupPaid: agency.paid,
      transfersCompleted: agency.wallet.free_transfers_used ?? agency.transfers,
      clearedWalletBalance: agency.wallet.cleared_balance,
      activeLines: agency.activeLines,
    });
    return auth.reason === "transfer_paywall";
  }).length;

  const governor = evaluateCloserConcurrency({
    activeLines: liveDialingLines,
    availableClosers: Math.max(8, activeFleet.length * 6),
  });

  const activeOutreach = input.outreach.filter((o) => o.status === "active");
  const outreachSentToday = input.outreach.reduce((sum, o) => sum + Math.max(0, o.sent_today), 0);
  const baseCapacity = activeOutreach.reduce((sum, o) => sum + Math.max(0, o.daily_limit), 0);
  const outreachDailyCapacity =
    input.operationMode === "hyper_aggressive"
      ? Math.max(Math.round(baseCapacity * 2.5), activeOutreach.length * 110)
      : input.operationMode === "aggressive_scale"
        ? Math.max(baseCapacity, activeOutreach.length * 45)
        : baseCapacity;
  const outreachUtilizationPct =
    outreachDailyCapacity > 0
      ? Math.min(100, Math.round((outreachSentToday / outreachDailyCapacity) * 100))
      : 0;

  return {
    totalAgencies: input.fleet.length,
    activeAgencies: activeFleet.length,
    liveDialingLines,
    totalAllocatedLines,
    totalProjectedDailyDials,
    totalProjectedDailyTransfers,
    transfer11LockedCount,
    weightedUnitRateUsd,
    closerConcurrencyPct: governor.concurrencyUtilizationPct,
    requiredCloserSeats: governor.requiredCloserSeats,
    governorStatus: governor.governorStatus,
    outreachActiveAccounts: activeOutreach.length,
    outreachTotalAccounts: input.outreach.length,
    outreachSentToday,
    outreachDailyCapacity,
    outreachUtilizationPct,
    scaleModeLabel:
      input.operationMode === "hyper_aggressive"
        ? "Hyper Mode (30m Retargeting · Max Concurrency)"
        : input.operationMode === "aggressive_scale"
          ? "Hyper Mode (legacy scaling profile)"
          : "Basic Mode (Warm Cap)",
  };
}

/* =========================================================================
   CLIENT RESULT MAXIMIZATION ENGINE (Whisper, 7-Day Retry & 48h Recovery)
   ========================================================================= */

export interface CloserWhisperBrief {
  text: string;
  wordCount: number;
  estimatedSeconds: number;
  readyForBridge: boolean;
}

/**
 * 3-Second Closer Whisper Generator:
 * Speaks a crisp <=3s whisper brief directly to the licensed closer before bridging:
 * Prospect Name, State, Age/Product Interest, and Primary Objection Overcome.
 */
export function generateCloserWhisperBrief(input: {
  prospectName: string;
  state: string;
  ageOrProduct?: string;
  age?: number;
  product?: string;
  primaryObjectionOvercome: string;
  closerTalkSeconds?: number;
}): CloserWhisperBrief {
  const name = (input.prospectName.trim() || "Prospect").split(/\s+/).slice(0, 2).join(" ");
  const st = (input.state || "TX").trim().toUpperCase().slice(0, 2) || "TX";
  const combinedProduct = input.ageOrProduct?.trim() ?? "";
  const ageFromCombined = combinedProduct.match(/\bage\s*(\d{2,3})\b/i)?.[1];
  const providedAge =
    typeof input.age === "number" &&
    Number.isInteger(input.age) &&
    input.age >= 18 &&
    input.age <= 105
      ? input.age
      : undefined;
  const age = providedAge !== undefined ? String(providedAge) : ageFromCombined || "unverified";
  const rawProduct =
    input.product?.trim() ||
    combinedProduct.replace(/\bage\s*\d{2,3}\b/i, "").trim() ||
    "Term Life";
  const product = sanitizeLifeInsurancePitch(rawProduct)
    .sanitizedText.split(/\s+/)
    .slice(0, 2)
    .join(" ");
  const objection = sanitizeLifeInsurancePitch(
    input.primaryObjectionOvercome.trim() || "rate check",
  )
    .sanitizedText.split(/\s+/)
    .slice(0, 3)
    .join(" ");

  // Keep each dossier field short enough to include in a sub-three-second handoff.
  const rawWhisper = `${name}, ${st}, ${product}, Age ${age}; overcame ${objection}.`;
  const words = rawWhisper.split(/\s+/).filter(Boolean).slice(0, 14);
  const text = words.join(" ");
  const estimatedSeconds = Number(Math.min(3, Math.max(1.2, (words.length / 5) * 1.1)).toFixed(1));
  const readyForBridge =
    input.closerTalkSeconds === undefined
      ? true
      : input.closerTalkSeconds > NIKO_ENGINE_LIMITS.billableCloserTalkTimeSeconds;

  return {
    text,
    wordCount: words.length,
    estimatedSeconds,
    readyForBridge,
  };
}

export interface RetryDidInput {
  id: string;
  did_number: string;
  state: string;
  calls_today: number;
  max_daily?: number;
  status: string;
}

export interface RetryWaveSlot {
  waveNumber: 1 | 2 | 3 | 4 | 5;
  dayOffset: number;
  scheduledForIso: string;
  localCallingHours: string;
  state: string;
  timezone: string;
  didId: string;
  didNumber: string;
}

export interface SevenDayRetryPlan {
  leadId: string;
  suppressedByOptOut: boolean;
  maxWaves: 5;
  windowDays: 7;
  sundayBlackoutEnforced: true;
  waves: RetryWaveSlot[];
}

const RETRY_DAY_OFFSETS = [0, 1, 3, 5, 7] as const;
const RETRY_LOCAL_HOURS = [9, 13, 17, 10, 18] as const;

interface LocalDateParts {
  year: number;
  month: number;
  day: number;
}

function getLocalDateParts(date: Date, timeZone: string): LocalDateParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  return {
    year: Number(parts.find((part) => part.type === "year")?.value),
    month: Number(parts.find((part) => part.type === "month")?.value),
    day: Number(parts.find((part) => part.type === "day")?.value),
  };
}

function addLocalCalendarDays(date: LocalDateParts, days: number): LocalDateParts {
  const result = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return {
    year: result.getUTCFullYear(),
    month: result.getUTCMonth() + 1,
    day: result.getUTCDate(),
  };
}

function localDateTimeToUtc(
  date: LocalDateParts,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  const targetLocalAsUtc = Date.UTC(date.year, date.month - 1, date.day, hour, minute);
  let timestamp = targetLocalAsUtc;
  for (let attempt = 0; attempt < 4; attempt++) {
    const formatted = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(timestamp));
    const actualLocalAsUtc = Date.UTC(
      Number(formatted.find((part) => part.type === "year")?.value),
      Number(formatted.find((part) => part.type === "month")?.value) - 1,
      Number(formatted.find((part) => part.type === "day")?.value),
      Number(formatted.find((part) => part.type === "hour")?.value),
      Number(formatted.find((part) => part.type === "minute")?.value),
    );
    const adjustment = targetLocalAsUtc - actualLocalAsUtc;
    timestamp += adjustment;
    if (adjustment === 0) break;
  }
  return new Date(timestamp);
}

/**
 * 7-Day Multi-Wave Retry Plan:
 * Schedules up to 5 staggered call attempts across 7 days, rotating healthy local DIDs
 * capped strictly at 50 dials/day and skipping Sundays (advancing Sunday slots to Monday).
 */
export function buildSevenDayRetryPlan(input: {
  leadId: string;
  state: string;
  localDids: ReadonlyArray<RetryDidInput>;
  startDate?: Date;
  optOut?: boolean;
}): SevenDayRetryPlan {
  const st = (input.state || "TX").trim().toUpperCase().slice(0, 2) || "TX";
  if (input.optOut) {
    return {
      leadId: input.leadId,
      suppressedByOptOut: true,
      maxWaves: 5,
      windowDays: 7,
      sundayBlackoutEnforced: true,
      waves: [],
    };
  }

  const tzCode = STATE_TIMEZONE_MAP[st] ?? "ET";
  const tzInfo = US_TIMEZONES[tzCode];
  const baseDate = input.startDate ? new Date(input.startDate.getTime()) : new Date();
  const baseLocalDate = getLocalDateParts(baseDate, tzInfo.tzIdentifier);

  const didUsage = input.localDids
    .filter((d) => d.status !== "quarantined")
    .map((d) => ({
      ...d,
      maxDaily: Math.min(
        d.max_daily ?? NIKO_ENGINE_LIMITS.dialsPerDidPerDay,
        NIKO_ENGINE_LIMITS.dialsPerDidPerDay,
      ),
    }));

  // Prefer matching-state healthy DIDs first, then other healthy DIDs
  didUsage.sort((a, b) => {
    const aMatch = a.state.toUpperCase() === st ? 0 : 1;
    const bMatch = b.state.toUpperCase() === st ? 0 : 1;
    if (aMatch !== bMatch) return aMatch - bMatch;
    return a.calls_today - b.calls_today;
  });

  const waves: RetryWaveSlot[] = [];
  const usedCalendarDays = new Set<string>();

  for (let i = 0; i < RETRY_DAY_OFFSETS.length; i++) {
    const offset = RETRY_DAY_OFFSETS[i] ?? i;
    const targetLocalHour = RETRY_LOCAL_HOURS[i] ?? 10;
    let localDate = addLocalCalendarDays(baseLocalDate, offset);
    let dayKey = `${localDate.year}-${String(localDate.month).padStart(2, "0")}-${String(localDate.day).padStart(2, "0")}`;
    while (
      new Date(Date.UTC(localDate.year, localDate.month - 1, localDate.day)).getUTCDay() === 0 ||
      usedCalendarDays.has(dayKey)
    ) {
      localDate = addLocalCalendarDays(localDate, 1);
      dayKey = `${localDate.year}-${String(localDate.month).padStart(2, "0")}-${String(localDate.day).padStart(2, "0")}`;
    }
    usedCalendarDays.add(dayKey);
    const slotDate = localDateTimeToUtc(localDate, targetLocalHour, 15, tzInfo.tzIdentifier);

    const eligibleDid = didUsage.find((d) => d.calls_today < d.maxDaily) ?? didUsage[0];
    if (!eligibleDid) break;

    if (eligibleDid.calls_today >= eligibleDid.maxDaily) {
      // No healthy DID under the 50/day cap available for additional rotation
      continue;
    }

    eligibleDid.calls_today += 1;
    didUsage.sort((a, b) => {
      const aMatch = a.state.toUpperCase() === st ? 0 : 1;
      const bMatch = b.state.toUpperCase() === st ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return a.calls_today - b.calls_today;
    });

    waves.push({
      waveNumber: (i + 1) as 1 | 2 | 3 | 4 | 5,
      dayOffset: offset,
      scheduledForIso: slotDate.toISOString(),
      localCallingHours: "08:00-20:00",
      state: st,
      timezone: tzCode,
      didId: eligibleDid.id,
      didNumber: eligibleDid.did_number,
    });
  }

  return {
    leadId: input.leadId,
    suppressedByOptOut: false,
    maxWaves: 5,
    windowDays: 7,
    sundayBlackoutEnforced: true,
    waves,
  };
}

export type SecondChanceSignal = "Hot Re-Engage" | "Nurture" | "DNC";

export interface SecondChanceRecoveryResult {
  transferId: string;
  eligibleAt48Hours: boolean;
  signal: SecondChanceSignal;
  nextAction: "requeue_closer_bridge" | "schedule_nurture_drip" | "permanent_dnc_suppress";
  smsBody: string;
  whatsappBody: string;
}

const HOT_REENGAGE_PATTERN =
  /\b(?:yes|yeah|yep|call me|ready|interested|let'?s talk|reschedule|available|today|tomorrow|send link|go ahead)\b/i;

/**
 * 48-Hour Second-Chance Recovery:
 * Triggers automated SMS/WhatsApp follow-ups after 48 hours on missed callbacks,
 * classifying prospect responses into 3 deterministic signals: Hot Re-Engage, Nurture, or DNC.
 */
export function evaluateSecondChanceRecovery(input: {
  transferId: string;
  prospectName: string;
  prospectPhone: string;
  previousPlan?: string;
  hoursSinceMissedCallback: number;
  inboundReply?: string;
}): SecondChanceRecoveryResult {
  const firstName = input.prospectName.trim().split(/\s+/)[0] || "there";
  const reply = (input.inboundReply ?? "").trim();
  const eligibleAt48Hours = input.hoursSinceMissedCallback >= 48 || reply.length > 0;

  let signal: SecondChanceSignal = "Nurture";
  let nextAction: SecondChanceRecoveryResult["nextAction"] = "schedule_nurture_drip";

  if (reply) {
    const optOut =
      detectOptOut(`Customer: ${reply}`) ||
      /\b(?:stop|dnc|do not call|unsubscribe|remove me|never call)\b/i.test(reply);
    if (optOut) {
      signal = "DNC";
      nextAction = "permanent_dnc_suppress";
    } else if (HOT_REENGAGE_PATTERN.test(reply)) {
      signal = "Hot Re-Engage";
      nextAction = "requeue_closer_bridge";
    }
  }

  const planNote = sanitizeLifeInsurancePitch(
    input.previousPlan || "life protection",
  ).sanitizedText;
  const canContact = signal !== "DNC";

  return {
    transferId: input.transferId,
    eligibleAt48Hours,
    signal,
    nextAction,
    smsBody: canContact
      ? `Hi ${firstName}, we tried reconnecting about your ${planNote} review. Reply YES for a priority licensed specialist callback or STOP to opt out.`
      : "",
    whatsappBody: canContact
      ? `Hi ${firstName}, quick follow-up regarding your ${planNote} options — let us know if you'd like a 3-minute licensed review today (reply YES to bridge now or STOP to opt out).`
      : "",
  };
}

/* =========================================================================
   SYMBIOTIC CLIENT SUB-AGENT GUIDANCE (Ava/James/Sophia/Marcus/Elena)
   ========================================================================= */

export interface CsvListDiagnosis {
  leadCount: number;
  activeLines: number;
  projectedDailyDials: number;
  projectedDailyTransfers: number;
  recommendedHumanClosers: number;
  governorStatus: "optimal" | "elevated" | "saturated";
  concurrencyUtilizationPct: number;
}

export function diagnoseCsvListCapacity(input: {
  leadCount: number;
  activeLines: number;
  availableClosers?: number;
}): CsvListDiagnosis {
  const activeLines = Math.max(1, Math.round(input.activeLines || 10));
  const projectedDailyDials = activeLines * NIKO_ENGINE_LIMITS.callsPerLinePerDay;
  const projectedDailyTransfers = Math.max(
    0,
    Math.round(projectedDailyDials * NIKO_ENGINE_LIMITS.baselineTransferRate),
  );
  const gov = evaluateCloserConcurrency({
    activeLines,
    availableClosers: input.availableClosers,
  });
  const recommendedHumanClosers = Math.max(
    gov.requiredCloserSeats,
    projectedDailyTransfers === 0 ? 1 : Math.ceil(projectedDailyTransfers / 20),
  );
  return {
    leadCount: Math.max(0, Math.round(input.leadCount || 0)),
    activeLines,
    projectedDailyDials,
    projectedDailyTransfers,
    recommendedHumanClosers,
    governorStatus: gov.governorStatus,
    concurrencyUtilizationPct: gov.concurrencyUtilizationPct,
  };
}

export function pickNightlyWinningObjectionScripts<
  T extends {
    rebuttal_script?: string;
    objection_pattern?: string;
    updated_at?: string;
    created_at?: string;
  },
>(scripts: readonly T[], limit = 3): T[] {
  const sorted = [...scripts].sort((a, b) =>
    String(b.updated_at || b.created_at || "").localeCompare(
      String(a.updated_at || a.created_at || ""),
    ),
  );
  const seen = new Set<string>();
  const deduped: T[] = [];
  for (const item of sorted) {
    const key = (item.rebuttal_script || item.objection_pattern || "").trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
    if (deduped.length >= Math.max(1, limit)) break;
  }
  return deduped;
}

export function buildTransfer10ScalePitch(input?: { agencyName?: string }) {
  const name = input?.agencyName ? `${input.agencyName}: ` : "";
  return (
    `${name}Transfer #10 milestone reached — triggering AI Call + WhatsApp upgrade. ` +
    `Scale to 100 lines at $47.50/transfer ($22k/day flat) or 1,000 lines at $45/transfer ($200k/day flat) ` +
    `to maximize warm-transfer throughput while keeping the Closer Concurrency Governor stable.`
  );
}

export function buildCloserDossier(input: Parameters<typeof generateCloserWhisperBrief>[0]) {
  const whisper = generateCloserWhisperBrief(input);
  const billingNote = "Bill strictly on >20s closer talk-time for qualified warm transfer.";
  return {
    ...whisper,
    billingNote,
    dossier: `${whisper.text} · ${billingNote}`,
  };
}
