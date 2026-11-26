import { describe, expect, it } from "vitest";
import {
  BETA_PLAN,
  DEMO_CALL_ALREADY_COMPLETED_MESSAGE,
  DEMO_CALL_MAX_SECONDS,
  EXECUTIVE_DEMO_SCRIPT,
  FOUNDER_BETA_PLAN,
  US_E164,
  estimateCommissionRecovery,
  estimateCommissionRecoveryFromLeadCount,
  estimatePotentialDailyTransfers,
} from "@/lib/beta-plan";
import { PLAN_TIERS } from "@/lib/store";

describe("founder beta onboarding", () => {
  it("uses the beta price and includes the plan transfer cap", () => {
    expect(BETA_PLAN.setupFeeUsd).toBe(2500);
    expect(BETA_PLAN.originalSetupFeeUsd).toBe(5000);
    expect(BETA_PLAN.freeTransfers).toBe(10);
    for (const tier of Object.values(PLAN_TIERS)) {
      expect(tier.freeTransferCap).toBe(10);
    }
  });

  it("defines the 30-day Founder beta and active calling limits", () => {
    expect(FOUNDER_BETA_PLAN).toMatchObject({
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
    });
  });

  it("covers the advisor role, time savings, and calling safeguards", () => {
    expect(EXECUTIVE_DEMO_SCRIPT).toMatch(/Executive Sales and Compliance Advisor/);
    expect(EXECUTIVE_DEMO_SCRIPT).toMatch(/40 or more hours a week/);
    expect(EXECUTIVE_DEMO_SCRIPT).toMatch(/8 AM through 8 PM/);
    expect(EXECUTIVE_DEMO_SCRIPT).toMatch(
      /backend architecture.*algorithms.*infrastructure secrets/i,
    );
    expect(EXECUTIVE_DEMO_SCRIPT).toMatch(/26 active calling days/);
    expect(EXECUTIVE_DEMO_SCRIPT).toMatch(/do-not-call requests/);
    expect(EXECUTIVE_DEMO_SCRIPT).not.toMatch(/Day 31|Basic at \$|Enterprise at \$/);
  });

  it("shows a clear notice when either unique demo lock has already been used", () => {
    expect(DEMO_CALL_ALREADY_COMPLETED_MESSAGE).toBe(
      "This number has already completed its complimentary 45-second founder demo. Contact sales or enroll in the founder beta to scale active lines.",
    );
  });

  it("limits the phone demo to 45 seconds and accepts valid US E.164 numbers", () => {
    expect(DEMO_CALL_MAX_SECONDS).toBe(45);
    expect(US_E164.test("+13055550199")).toBe(true);
    expect(US_E164.test("+447700900123")).toBe(false);
  });

  it("calculates a transparent daily transfer-volume estimate from active lines", () => {
    expect(estimatePotentialDailyTransfers(100)).toBe(480);
    expect(estimatePotentialDailyTransfers(1000)).toBe(4800);
    expect(() => estimatePotentialDailyTransfers(0)).toThrow(RangeError);
    expect(() => estimatePotentialDailyTransfers(1001)).toThrow(RangeError);
  });

  it("calculates commission recovery with explicit lead, transfer, close-rate, and commission assumptions", () => {
    expect(estimateCommissionRecovery(100, "2,500 aged leads/mo")).toEqual({
      eligibleMonthlyLeads: 2500,
      projectedMonthlyTransfers: 200,
      projectedBoundPolicies: 40,
      projectedMonthlyCommissionUsd: 42_000,
    });
    expect(estimateCommissionRecovery(10, "1,000 aged leads/mo")).toMatchObject({
      eligibleMonthlyLeads: 1000,
      projectedMonthlyCommissionUsd: 16_800,
    });
    expect(estimateCommissionRecovery(100, "unknown")).toBeNull();
    expect(estimateCommissionRecoveryFromLeadCount(10)).toBe(0);
    expect(() => estimateCommissionRecoveryFromLeadCount(-1)).toThrow(RangeError);
  });
});
