import { getStateDialingStatus } from "./cadence";
import { detectOptOut, sanitizeLifeInsurancePitch } from "./compliance";
import {
  calculateDepositUnlock,
  calculateTransferCharge,
  authorizeNextTransfer,
  getVolumeTierPricing,
  NIKO_ENGINE_LIMITS,
} from "./niko-engine";

export const TRANSFER_UNIT_PRICE_USD = NIKO_ENGINE_LIMITS.transferPriceUsd;
export const FREE_TRIAL_TRANSFERS_TOTAL = NIKO_ENGINE_LIMITS.freeTransfers;
export const ANTI_CHURN_FREE_TRANSFER_LIMIT = 3;
export const QUALIFIED_TALK_TIME_THRESHOLD_SECONDS =
  NIKO_ENGINE_LIMITS.billableCloserTalkTimeSeconds;
export const CALLS_PER_LINE_PER_DAY = NIKO_ENGINE_LIMITS.callsPerLinePerDay;
export const CALLS_PER_DID_DAILY_CAP = NIKO_ENGINE_LIMITS.dialsPerDidPerDay;
export const GMAIL_DAILY_SEND_LIMIT = 20;
export const LINKEDIN_DAILY_DM_LIMIT = 25;
export const INSTAGRAM_DAILY_DM_LIMIT = 30;
export const FACEBOOK_DAILY_DM_LIMIT = 30;
export const TIKTOK_DAILY_DM_LIMIT = 30;
export const OUTREACH_DAILY_SIGNUP_TARGET = 50;

export interface WalletRecord {
  id: string;
  agency_id: string;
  cleared_balance: number;
  pending_balance: number;
  free_transfers_total: number;
  free_transfers_used: number;
  is_locked: boolean;
  subscription_renews_at?: string;
  updated_at: string;
}

export interface LockedLeadData {
  name: string;
  phone: string;
  state: string;
  previous_plan?: string;
  unsubscribe_reason?: string;
  policy_type?: string;
  consent_token?: string;
}

export interface LockedLeadRecord {
  id: string;
  agency_id: string;
  lead_data: LockedLeadData;
  is_unlocked: boolean;
  unlocked_at: string | null;
  created_at: string;
}

export type ScriptProposalCategory = "objection" | "hook" | "closing" | "cadence";

export interface ScriptProposalRecord {
  id: string;
  agency_id: string;
  agency_name: string;
  niche: string;
  category?: ScriptProposalCategory;
  objection_trigger: string;
  current_response: string;
  suggested_response: string;
  confidence_score: number;
  transcript_snippet: string;
  rationale: string;
  status: "pending" | "approved" | "rejected";
  created_at: string;
  reviewed_by?: string;
  reviewed_at?: string;
}

export type AgentReportStatusFlag = "nominal" | "warning" | "paused";

export interface HourlyAgentReportRecord {
  id: string;
  agency_id: string;
  agent_name: string;
  hour_timestamp: string;
  dials_made: number;
  transfers_connected: number;
  active_objections: string[];
  summary_text: string;
  status_flag: AgentReportStatusFlag;
}

export type OutreachChannelKind = "gmail" | "linkedin" | "instagram" | "facebook" | "tiktok";

export interface OutreachAccountRecord {
  id: string;
  channel: OutreachChannelKind;
  identifier: string;
  sent_today: number;
  daily_limit: number;
  bounce_rate: number;
  status: "active" | "paused" | "warmup_hold";
  notes?: string;
  updated_at: string;
}

export interface ChannelReplyRecord {
  id: string;
  channel: OutreachChannelKind;
  account_identifier: string;
  sender_name: string;
  sender_handle: string;
  agency_name: string;
  message: string;
  status: "unread" | "replied" | "converted";
  ai_suggested_reply?: string;
  received_at: string;
  replied_at?: string;
}

export interface ProspectRecordDb {
  id: string;
  visitor_name: string;
  agency_name: string;
  niche: string;
  stated_volume?: string;
  phone_number?: string;
  email?: string;
  source: "landing_demo" | "outreach" | "waitlist";
  tag: "hot" | "warm" | "cold" | "price_waitlist";
  outcome_summary: string;
  duration_seconds: number;
  created_at: string;
}

export type LearnedSkillCategory =
  "playbook" | "rebuttal" | "pricing" | "underwriting" | "system_rule";

export interface VersionedSkillRecord {
  id: string;
  version: number;
  title: string;
  category: LearnedSkillCategory;
  markdownContent: string;
  sourcePrompt?: string;
  createdAt: string;
}

export interface AgentMemoryRecord {
  customPlaybooks: string;
  objectionRebuttals: string;
  carrierRoiMath: string;
  underwritingRules: string;
  systemRulesPrompt: string;
  mainAgentCanReadReplies: boolean;
  winningScripts: Array<{
    id: string;
    niche: string;
    anonymizedTranscript: string;
    createdAt: string;
  }>;
  versionedSkills?: VersionedSkillRecord[];
  updatedAt: string;
}

export type ComplianceEventType =
  | "DNC_VERBAL_OPTOUT"
  | "TCPA_WINDOW_PASS"
  | "TCPA_WINDOW_BLOCK"
  | "SUNDAY_BLOCK"
  | "CARRIER_SPAM_FLAG"
  | "NAIC_570_SANITIZED"
  | "DNC_REGISTRY_UNVERIFIED"
  | "LEAD_DNC_SUPPRESSED"
  | "TCPA_EMERGENCY_HALT";

export interface ComplianceLogRecord {
  id: string;
  agency_id: string;
  agency_name: string;
  call_sid: string;
  event_type: ComplianceEventType;
  state: string;
  details: string;
  created_at: string;
}

export interface SettlementRequestRecord {
  id: string;
  agency_id: string;
  agency_name: string;
  amount: number;
  rail: "elevate_ach" | "stripe";
  reference_code: string;
  status: "pending" | "settled" | "rejected";
  created_at: string;
  settled_at?: string;
  unlocked_leads_count?: number;
  whatsapp_notified?: boolean;
}

export interface PriceWaitlistRecord {
  id: string;
  contact_name: string;
  agency_name: string;
  email: string;
  channel: "gmail" | "linkedin";
  reason: string;
  days_elapsed: number;
  status: "waiting" | "day25_sent" | "day31_sent" | "converted";
  created_at: string;
  last_triggered_at?: string;
}

export interface DidReputationRecord {
  id: string;
  agency_id: string;
  agency_name: string;
  did_number: string;
  state: string;
  carrier: string;
  attestation: "A" | "B" | "C";
  reputation_score: number;
  calls_today: number;
  max_daily: number;
  status: "healthy" | "flagged" | "quarantined";
}

export type TransferDispositionLabel = "DONE - POLICY BOUND" | "NOT DONE - CALLBACK" | "LOSS";

export interface SettlementComputation {
  newClearedBalance: number;
  newPendingBalance: number;
  unlockedCount: number;
  isLocked: boolean;
}

/** Deterministic Pillar 2 settlement & partial locked-lead unlock calculator. */
export function calculateSettlementOutcome(
  wallet: Pick<
    WalletRecord,
    "cleared_balance" | "pending_balance" | "free_transfers_used" | "free_transfers_total"
  >,
  settledAmount: number,
  pendingLockedQueueCount: number,
  activeLines = 10,
): SettlementComputation {
  const safeDeposit = Math.max(0, Number.isFinite(settledAmount) ? settledAmount : 0);
  if (safeDeposit < NIKO_ENGINE_LIMITS.minimumDepositUsd) {
    throw new RangeError(
      `Custom deposits must be at least $${NIKO_ENGINE_LIMITS.minimumDepositUsd}.`,
    );
  }
  const newClearedBalance = Number((wallet.cleared_balance + safeDeposit).toFixed(2));
  const newPendingBalance = Number(Math.max(0, wallet.pending_balance - safeDeposit).toFixed(2));
  const { unlockedLeads: unlockedCount, transferRateUsd } = calculateDepositUnlock(
    safeDeposit,
    Math.max(0, pendingLockedQueueCount),
    activeLines,
  );
  const freeLeft = Math.max(
    0,
    Math.min(wallet.free_transfers_total, FREE_TRIAL_TRANSFERS_TOTAL) - wallet.free_transfers_used,
  );
  const isLocked = freeLeft === 0 && newClearedBalance < transferRateUsd;

  return {
    newClearedBalance,
    newPendingBalance,
    unlockedCount,
    isLocked,
  };
}

export interface CallOutcomeEvaluationInput {
  state: string;
  transcript: string;
  talkTimeWithCloserSeconds: number;
  wallet: WalletRecord;
  monthOneSetupPaid?: boolean;
  activeLines?: number;
  now?: Date;
}

export interface CallOutcomeEvaluation {
  allowedByTcpaWindow: boolean;
  isSunday: boolean;
  tcpaReason: string;
  verbalOptOutPhrase: string | null;
  naicViolations: string[];
  sanitizedTranscript: string;
  qualifiedTransfer: boolean;
  usedFreeTransfer: boolean;
  billedAmount: number;
  triggeredLockout: boolean;
  setupPaymentRequired: boolean;
  nextWallet: WalletRecord;
}

/** Pure Pillar 2 call outcome evaluator enforcing TCPA 8-8 Mon-Sat, DNC, NAIC 570, 10 free transfers, and >20s tiered billing. */
export function evaluateCallOutcomeBillingAndCompliance(
  input: CallOutcomeEvaluationInput,
): CallOutcomeEvaluation {
  const now = input.now ?? new Date();
  const stateCode = (input.state || "TX").trim().toUpperCase().slice(0, 2) || "TX";
  const windowStatus = getStateDialingStatus(stateCode, now);
  const isSunday = (windowStatus.reason ?? "").toLowerCase().includes("sunday");
  const verbalOptOutPhrase = detectOptOut(input.transcript);
  const naic = sanitizeLifeInsurancePitch(input.transcript);
  const monthOneSetupPaid = input.monthOneSetupPaid ?? true;
  const activeLines = input.activeLines ?? 10;
  const unitRate = getVolumeTierPricing(activeLines).transferRateUsd;
  const transferAuthorization = authorizeNextTransfer({
    monthOneSetupPaid,
    transfersCompleted: input.wallet.free_transfers_used,
    clearedWalletBalance: input.wallet.cleared_balance,
    activeLines,
  });

  const qualifiedTransfer =
    transferAuthorization.allowed &&
    windowStatus.isOpen &&
    !verbalOptOutPhrase &&
    input.talkTimeWithCloserSeconds > QUALIFIED_TALK_TIME_THRESHOLD_SECONDS;

  let nextUsedFree = input.wallet.free_transfers_used;
  let nextCleared = input.wallet.cleared_balance;
  let usedFreeTransfer = false;
  let billedAmount = 0;
  let triggeredLockout = input.wallet.is_locked || !transferAuthorization.allowed;

  if (qualifiedTransfer) {
    if (nextUsedFree < FREE_TRIAL_TRANSFERS_TOTAL) {
      nextUsedFree += 1;
      usedFreeTransfer = true;
      // Lock on 10th free transfer completion unless wallet already covers Transfer #11 at active tier rate
      triggeredLockout = nextUsedFree >= FREE_TRIAL_TRANSFERS_TOTAL && nextCleared < unitRate;
    } else if (nextCleared >= unitRate) {
      billedAmount = calculateTransferCharge(input.talkTimeWithCloserSeconds, activeLines);
      nextCleared = Number((nextCleared - billedAmount).toFixed(2));
      triggeredLockout = nextCleared < unitRate;
    } else {
      triggeredLockout = true;
    }
  } else {
    triggeredLockout = input.wallet.is_locked || !transferAuthorization.allowed;
  }

  return {
    allowedByTcpaWindow: windowStatus.isOpen,
    isSunday,
    tcpaReason: windowStatus.reason ?? "Calling window open (8:00 AM - 8:00 PM local)",
    verbalOptOutPhrase,
    naicViolations: naic.violations,
    sanitizedTranscript: naic.sanitizedText,
    qualifiedTransfer,
    usedFreeTransfer,
    billedAmount,
    triggeredLockout,
    setupPaymentRequired: !monthOneSetupPaid,
    nextWallet: {
      ...input.wallet,
      cleared_balance: nextCleared,
      free_transfers_used: nextUsedFree,
      is_locked: triggeredLockout,
      updated_at: now.toISOString(),
    },
  };
}

/**
 * Anti-Churn Lock: Agencies that have consumed more than 3 free qualified transfers
 * cannot cancel or remove their account until onboarding / transfer settlement is cleared.
 */
export function canCancelAgencyAccount(
  wallet: Pick<WalletRecord, "free_transfers_used" | "cleared_balance">,
  paid: boolean,
): { allowed: boolean; reason?: string } {
  if (
    wallet.free_transfers_used > ANTI_CHURN_FREE_TRANSFER_LIMIT &&
    !paid &&
    wallet.cleared_balance < TRANSFER_UNIT_PRICE_USD
  ) {
    return {
      allowed: false,
      reason: `Anti-Churn Lock active: ${wallet.free_transfers_used} free qualified transfers already delivered (>3 threshold). Settle onboarding or fund at least $${TRANSFER_UNIT_PRICE_USD} in your wallet before closing this account.`,
    };
  }
  return { allowed: true };
}
