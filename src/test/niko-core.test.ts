import { describe, expect, it } from "vitest";
import { prospectDiscoveryEngine } from "../../niko-brain/discovery/prospects";
import { linkedInOutreachWorker } from "../../niko-brain/channels/linkedin";
import { gmailWarmupManager } from "../../niko-brain/channels/gmail";
import { closerConcurrencyGovernor } from "@/lib/throttle";
import { prepaidBillingEngine } from "@/lib/billing";
import { callerIdRotationManager } from "@/lib/caller-id";
import { nikoCoreAgent } from "../../niko-agent/core/agent-loop";
import {
  authorizeNextTransfer,
  calculateDialerCapacity,
  calculateDepositUnlock,
  buildNikoFallbackReply,
  estimateBaselineTransfers,
  evaluateDialPolicy,
  NIKO_ENGINE_LIMITS,
  NIKO_TRANSFER_VELOCITY_BENCHMARKS,
  shouldDropForAmd,
} from "@/lib/niko-engine";

describe("Niko Core Agent & CPaaS Hardening Modules", () => {
  it("keeps the admin transfer velocity benchmark samples above the 8% baseline", () => {
    expect(NIKO_TRANSFER_VELOCITY_BENCHMARKS).toEqual([8.4, 9.2, 8.1, 10.6]);
    expect(NIKO_TRANSFER_VELOCITY_BENCHMARKS.every((rate) => rate >= 8)).toBe(true);
  });

  it("classifies multi-persona prospects with deduplication", () => {
    const p1 = prospectDiscoveryEngine.discoverAndClassify({
      name: "Jane Doe",
      company: "Apex FMO",
      persona: "agency_owner",
      email: "jane@apex.com",
      linkedinUrl: "https://linkedin.com/in/janedoe",
      profileSummary: "Managing General Agent with 500 brokers",
    });

    const p2 = prospectDiscoveryEngine.discoverAndClassify({
      name: "Jane Doe",
      company: "Apex FMO",
      persona: "agency_owner",
      email: "jane@apex.com",
      linkedinUrl: "https://linkedin.com/in/janedoe",
      profileSummary: "Duplicate check",
    });

    expect(p1.id).toBe(p2.id);
    expect(p1.persona).toBe("agency_owner");
  });

  it("generates human personalization hooks and enforces LinkedIn guardrails", () => {
    const hook = linkedInOutreachWorker.generatePersonalizationHook(
      "Independent Broker in Life Insurance",
      "Bob",
    );
    expect(hook).toContain("Bob");
    expect(hook).toContain("Independent Broker");

    expect(linkedInOutreachWorker.canSendConnection("li_1")).toBe(true);
    expect(linkedInOutreachWorker.canSendDm("li_1")).toBe(true);
  });

  it("detects price objections and triggers price_waitlist tagging", () => {
    const isObjection = gmailWarmupManager.detectPriceObjection(
      "This is way too expensive for our solo agency budget.",
    );
    expect(isObjection).toBe(true);

    const prospect = prospectDiscoveryEngine.discoverAndClassify({
      name: "Price Review",
      company: "Test Agency",
      persona: "agency_owner",
      email: "price-review@test.invalid",
      linkedinUrl: "https://linkedin.com/in/price-review-test",
      profileSummary: "Asked about the partner program.",
    });
    const reply = gmailWarmupManager.processIncomingReply(
      prospect.email,
      "Too expensive right now",
    );
    expect(reply.action).toBe("price_waitlist");
    expect(prospect.status).toBe("price_waitlist");
  });

  it("governs closer concurrency", () => {
    closerConcurrencyGovernor.registerClosers("tenant-1", ["+12145550199"]);
    expect(closerConcurrencyGovernor.canDialNewCall("tenant-1", 0)).toBe(true);
  });

  it("enforces guaranteed prepaid settlement and partial unlock math", () => {
    const canDial = prepaidBillingEngine.canPlaceOutboundCall({
      tenantId: "t1",
      monthOneSetupPaid: true,
      freeTransfersRemaining: 0,
      freeTransfersUsed: 1,
      clearedWalletBalance: 25,
      campaignBudgetTotal: 0,
      paymentMode: "stripe_auto",
      fundsSettled: true,
      lockedQueueCount: 10,
      campaignStatus: "active",
    });
    expect(canDial).toBe(false);

    const unlock = prepaidBillingEngine.calculatePartialUnlock(500);
    expect(unlock.unlockedLeads).toBe(10);
    expect(unlock.remainingCredit).toBe(0);
  });

  it("unlocks 10 of 100 locked leads on a $500 deposit and keeps 90 queued", () => {
    const unlock = prepaidBillingEngine.calculatePartialUnlock(500, 100);
    expect(unlock.unlockedLeads).toBe(10);
    expect(unlock.stillLocked).toBe(90);
  });

  it("rotates caller ID and validates 20s talk-time billing threshold", () => {
    const bestDid = callerIdRotationManager.selectOptimalCallerId([
      { number: "+13055550101", dialsToday: 45, maxDailyDials: 60, status: "active" },
      { number: "+13055550102", dialsToday: 10, maxDailyDials: 60, status: "active" },
    ]);
    expect(bestDid).toBe("+13055550102");

    expect(callerIdRotationManager.calculateTransferFee(15)).toBe(0);
    expect(callerIdRotationManager.calculateTransferFee(20)).toBe(0);
    expect(callerIdRotationManager.calculateTransferFee(25)).toBe(50);
    expect(
      callerIdRotationManager.selectOptimalCallerId([
        { number: "+13055550103", dialsToday: 60, maxDailyDials: 60, status: "active" },
      ]),
    ).toBeNull();
  });

  it("enforces daily dial caps, Sunday blackout, and closer concurrency", () => {
    const base = {
      dayOfWeek: 1,
      callsOnLineToday: 59,
      dialsOnDidToday: 49,
      activeBridgedCalls: 0,
      availableClosers: 1,
    };
    expect(evaluateDialPolicy(base)).toEqual({ allowed: true });
    expect(evaluateDialPolicy({ ...base, dayOfWeek: 0 })).toEqual({
      allowed: false,
      reason: "sunday_blackout",
    });
    expect(evaluateDialPolicy({ ...base, callsOnLineToday: 60 })).toEqual({
      allowed: false,
      reason: "line_daily_cap",
    });
    expect(evaluateDialPolicy({ ...base, dialsOnDidToday: 50 })).toEqual({
      allowed: false,
      reason: "did_daily_cap",
    });
    expect(evaluateDialPolicy({ ...base, activeBridgedCalls: 1 })).toEqual({
      allowed: false,
      reason: "closer_capacity",
    });
    expect(shouldDropForAmd(1_500)).toBe(true);
    expect(shouldDropForAmd(1_501)).toBe(false);
    expect(estimateBaselineTransfers(100)).toBe(8);
    expect(NIKO_ENGINE_LIMITS.callsPerLinePerDay).toBe(60);
    expect(NIKO_ENGINE_LIMITS.dialsPerDidPerDay).toBe(50);
  });

  it("calculates deposit and dialer capacity capped by clean uploaded leads", () => {
    expect(calculateDialerCapacity(10, 15, 1000)).toEqual({
      dailyDials: 600,
      maxDailyTransfers: 48,
      maxMonthlyTransfers: 1248,
      affordableTransfers: 20,
      cappedTransfers: 15,
      transferRateUsd: 50,
      dailyBlockPriceUsd: null,
      dailyBlockSavingsUsd: 0,
      tierLabel: "10–99 Lines Standard",
      requiresCustomApproval: false,
    });
    expect(calculateDialerCapacity(1000, 100, 500)).toEqual({
      dailyDials: 60_000,
      maxDailyTransfers: 4800,
      maxMonthlyTransfers: 124_800,
      affordableTransfers: 11,
      cappedTransfers: 11,
      transferRateUsd: 45,
      dailyBlockPriceUsd: 200_000,
      dailyBlockSavingsUsd: 16_000,
      tierLabel: "1,000+ Lines Enterprise",
      requiresCustomApproval: false,
    });
    expect(calculateDialerCapacity(10, 0, 500).cappedTransfers).toBe(0);
    expect(() => calculateDialerCapacity(-1, 0, 500)).toThrow("Active line count");
    expect(() => calculateDialerCapacity(1, -1, 500)).toThrow("Clean uploaded lead count");
  });

  it("builds deterministic Niko replies from role, conversation, and workspace context", () => {
    const clientReply = buildNikoFallbackReply(
      [{ role: "user", content: "How much capacity do our lines have?" }],
      "client_copilot",
      "Agency: North Star. Active calling lines: 3.",
    );
    expect(clientReply).toContain("North Star");
    expect(clientReply).toContain("180 dials per day");
    expect(clientReply).toContain("14 potential transfers per day");

    const demoReply = buildNikoFallbackReply(
      [{ role: "user", content: "The simulated demo call has connected." }],
      "demo_roleplay",
    );
    expect(demoReply).toContain("Stepping out of roleplay");
    expect(demoReply).toContain("How many active calling lines");

    const adminReply = buildNikoFallbackReply(
      [{ role: "user", content: "Give me the fleet status." }],
      "admin_hermes",
    );
    expect(adminReply).toContain("cannot verify a live system change");
    expect(adminReply).toContain("60 calls per day");
  });

  it("requires setup payment and settled funds after ten free transfers", () => {
    expect(
      authorizeNextTransfer({
        monthOneSetupPaid: false,
        transfersCompleted: 0,
        clearedWalletBalance: 0,
      }),
    ).toEqual({ allowed: false, reason: "setup_payment_required" });
    expect(
      authorizeNextTransfer({
        monthOneSetupPaid: true,
        transfersCompleted: 9,
        clearedWalletBalance: 0,
      }),
    ).toEqual({ allowed: true });
    expect(
      authorizeNextTransfer({
        monthOneSetupPaid: true,
        transfersCompleted: 10,
        clearedWalletBalance: 0,
      }),
    ).toEqual({ allowed: false, reason: "transfer_paywall" });
    expect(
      authorizeNextTransfer({
        monthOneSetupPaid: true,
        transfersCompleted: 10,
        clearedWalletBalance: 50,
      }),
    ).toEqual({ allowed: true });
    expect(() => calculateDepositUnlock(499)).toThrow("at least $500");
    expect(calculateDepositUnlock(525)).toEqual({
      unlockedLeads: 10,
      remainingCredit: 25,
      stillLocked: 0,
      transferRateUsd: 50,
    });
  });
});
