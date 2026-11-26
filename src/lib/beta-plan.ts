import { NIKO_ENGINE_LIMITS } from "@/lib/niko-engine";

export const FOUNDER_BETA_OFFER_ID = "founder-beta-30-day";

export const FOUNDER_BETA_PLAN = {
  founderAgencyLimit: 50,
  durationDays: 30,
  activeCallingDays: 26,
  betaPriceUsd: 2500,
  standardPriceUsd: 5000,
  maxLines: 1000,
  voiceCount: 5,
  freeWarmTransfers: 10,
  callsPerLinePerDay: 60,
  callingWindow: "8:00 AM–8:00 PM prospect local time",
} as const;

export const BETA_PLAN = {
  name: "Beta Enterprise",
  setupFeeUsd: FOUNDER_BETA_PLAN.betaPriceUsd,
  originalSetupFeeUsd: FOUNDER_BETA_PLAN.standardPriceUsd,
  freeTransfers: FOUNDER_BETA_PLAN.freeWarmTransfers,
  perTransferUsd: 50,
  maxLines: FOUNDER_BETA_PLAN.maxLines,
  voices: FOUNDER_BETA_PLAN.voiceCount,
} as const;

export const DEMO_CALL_MAX_SECONDS = 45;
export const BROWSER_CONSULTATIVE_WINDOW = {
  minSeconds: 180,
  targetMaxSeconds: 300,
  label: "3–5 min Consultative Closer Call",
} as const;
export const DEMO_CALL_ALREADY_COMPLETED_MESSAGE =
  "This number has already completed its complimentary 45-second founder demo. Contact sales or enroll in the founder beta to scale active lines.";
export const US_E164 = /^\+1[2-9]\d{2}[2-9]\d{6}$/;

export const EXECUTIVE_DEMO_SCRIPT =
  "Hello, I'm Niko's AI Executive Sales and Compliance Advisor. Niko helps agencies re-engage lapsed life insurance policyholders and warm interested people for a licensed agency closer. For agencies with aged leads, Niko is designed to eliminate 40 or more hours a week of manual outbound cold calling; actual time savings depend on your operation. Calls are restricted to 8 AM through 8 PM in each prospect's local time, Sundays are scheduled rest days, and do-not-call requests are immediately suppressed. Niko never guarantees coverage, eligibility, or savings. I can explain agency workflows and compliance safeguards, but I can't disclose private backend architecture, proprietary algorithms, or infrastructure secrets. The founder package includes 30 days of operations across 26 active calling days, up to 1,000 active lines, 60 calls per line per day, and 10 complimentary warm transfers. Would you like to hear about onboarding or compliance?";

export function estimatePotentialDailyTransfers(activeLines: number): number {
  if (
    !Number.isInteger(activeLines) ||
    activeLines < NIKO_ENGINE_LIMITS.selfServeMinLines ||
    activeLines > FOUNDER_BETA_PLAN.maxLines
  ) {
    throw new RangeError(`activeLines must be an integer from 1 to ${FOUNDER_BETA_PLAN.maxLines}.`);
  }
  return (
    activeLines * NIKO_ENGINE_LIMITS.callsPerLinePerDay * NIKO_ENGINE_LIMITS.baselineTransferRate
  );
}

export const COMMISSION_RECOVERY_ASSUMPTIONS = {
  closerBindRate: 0.2,
  averageCommissionPerBoundPolicyUsd: 1050,
} as const;

export interface CommissionRecoveryEstimate {
  eligibleMonthlyLeads: number;
  projectedMonthlyTransfers: number;
  projectedBoundPolicies: number;
  projectedMonthlyCommissionUsd: number;
}

export function estimateProjectedMonthlyTransfers(monthlyLeadCount: number): number {
  if (!Number.isInteger(monthlyLeadCount) || monthlyLeadCount < 0) {
    throw new RangeError("monthlyLeadCount must be a non-negative integer.");
  }
  return Math.floor(monthlyLeadCount * NIKO_ENGINE_LIMITS.baselineTransferRate);
}

export function estimateCommissionRecoveryFromLeadCount(monthlyLeadCount: number): number {
  const transfers = estimateProjectedMonthlyTransfers(monthlyLeadCount);
  const boundPolicies = Math.floor(transfers * COMMISSION_RECOVERY_ASSUMPTIONS.closerBindRate);
  return boundPolicies * COMMISSION_RECOVERY_ASSUMPTIONS.averageCommissionPerBoundPolicyUsd;
}

export function estimateCommissionRecovery(
  activeLines: number,
  statedMonthlyLeadVolume: string,
): CommissionRecoveryEstimate | null {
  if (
    !Number.isInteger(activeLines) ||
    activeLines < 1 ||
    activeLines > FOUNDER_BETA_PLAN.maxLines
  ) {
    return null;
  }
  const match = statedMonthlyLeadVolume.replace(/,/g, "").match(/\d+/);
  if (!match) return null;
  const monthlyLeadCount = Number(match[0]);
  if (!Number.isSafeInteger(monthlyLeadCount) || monthlyLeadCount < 1) return null;

  const monthlyDialCapacity =
    activeLines * NIKO_ENGINE_LIMITS.callsPerLinePerDay * NIKO_ENGINE_LIMITS.callingDaysPerMonth;
  const eligibleMonthlyLeads = Math.min(monthlyLeadCount, monthlyDialCapacity);
  const projectedMonthlyTransfers = estimateProjectedMonthlyTransfers(eligibleMonthlyLeads);
  const projectedBoundPolicies = Math.floor(
    projectedMonthlyTransfers * COMMISSION_RECOVERY_ASSUMPTIONS.closerBindRate,
  );

  return {
    eligibleMonthlyLeads,
    projectedMonthlyTransfers,
    projectedBoundPolicies,
    projectedMonthlyCommissionUsd:
      projectedBoundPolicies * COMMISSION_RECOVERY_ASSUMPTIONS.averageCommissionPerBoundPolicyUsd,
  };
}

export function demoPersonaScript(name: string): string {
  const firstName = name.trim().slice(0, 80);
  return EXECUTIVE_DEMO_SCRIPT.replace("Hello,", `Hello ${firstName},`);
}
