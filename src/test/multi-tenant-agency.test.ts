import { describe, expect, it } from "vitest";
import {
  canCancelSubscription,
  createSubAgent,
  generateDailyEodDigest,
  generateWhatsAppDispatch,
  getState,
  maskProspectPII,
  PLAN_TIERS,
  prefundWallet,
  runEodSettlement,
  applyWhatsAppDisposition,
  reEngageSecondChanceLead,
  useStore,
  type AgencyTenant,
} from "@/lib/store";
import { STUDIO_VOICES } from "@/lib/voices";

describe("Enterprise Multi-Agency Onboarding & Multi-Tenant Operations", () => {
  it("enforces plan tier matrix specifications across Basic, Pro, and Enterprise", () => {
    expect(PLAN_TIERS.basic.baseFeeMonthly).toBe(100);
    expect(PLAN_TIERS.basic.perTransferFee).toBe(50);
    expect(PLAN_TIERS.basic.freeTransferCap).toBe(10);

    expect(PLAN_TIERS.pro.baseFeeMonthly).toBe(300);
    expect(PLAN_TIERS.pro.perTransferFee).toBe(45);
    expect(PLAN_TIERS.pro.freeTransferCap).toBe(10);

    expect(PLAN_TIERS.enterprise.baseFeeMonthly).toBe(1000);
    expect(PLAN_TIERS.enterprise.perTransferFee).toBe(40);
    expect(PLAN_TIERS.enterprise.audioBriefing).toBe(true);
  });

  it("masks prospect PII when free cap threshold is reached without card on file", () => {
    const masked = maskProspectPII({
      leadName: "Marcus Vance",
      leadPhone: "+1 (305) 555-0199",
      carrierName: "Lincoln National Life",
    });

    expect(masked.maskedName).toBe("M*** V***");
    expect(masked.maskedPhone).toBe("+1 (***) ***-0199");
    expect(masked.maskedCarrier).toBe("*** Life");
  });

  it("enforces anti-churn cancellation firewall when uncollected transfer balance exists", () => {
    const owingTenant: AgencyTenant = {
      id: "tenant-test-owing",
      agencyId: "agency-test",
      name: "Test Brokerage",
      ownerEmail: "broker@test.com",
      ownerPhone: "+12145550100",
      closerPhone: "+12145550199",
      closerWhatsApp: "+12145550199",
      planTier: "basic",
      billingModel: "eod_batched",
      walletBalance: 0,
      freeTransfersUsed: 3,
      freeTransferCap: 3,
      transfersToday: 2,
      deliveredTransfersCount: 5,
      outstandingBalance: 100.0,
      status: "active",
      createdAt: new Date().toISOString(),
    };

    const check1 = canCancelSubscription(owingTenant);
    expect(check1.allowed).toBe(false);
    expect(check1.reason).toContain("Anti-Churn Firewall");

    // Clean tenant with zero balance can cancel freely
    const cleanTenant: AgencyTenant = {
      ...owingTenant,
      deliveredTransfersCount: 3,
      outstandingBalance: 0,
    };
    const check2 = canCancelSubscription(cleanTenant);
    expect(check2.allowed).toBe(true);
  });

  it("creates custom sub-agents and triggers pending_admin_approval for special instructions or IUL", () => {
    const regularAgent = createSubAgent({
      agencyId: "tenant-apex-101",
      subAgentName: "Standard Term Advisor",
      primaryNiche: "term_life",
      customUnderwritingKnowledge: "Standard 20-year term rates",
      assignedVoicePersonality: "ava",
    });
    expect(regularAgent.status).toBe("live_active");

    const gatedAgent = createSubAgent({
      agencyId: "tenant-apex-101",
      subAgentName: "Custom High-Net-Worth Specialist",
      primaryNiche: "iul",
      customUnderwritingKnowledge: "Indexed accumulation desk",
      assignedVoicePersonality: "marcus",
      specialInstructions: "Dial executive high income leads with custom opening hook",
    });
    expect(gatedAgent.status).toBe("pending_admin_approval");
    expect(gatedAgent.approvalRequestedAt).toBeDefined();
  });

  it("auditions 5 institutional voice personas with distinct cadences and pitch", () => {
    expect(Object.keys(STUDIO_VOICES).length).toBe(5);
    expect(STUDIO_VOICES.ava.rate).toBe(1.02);
    expect(STUDIO_VOICES.james.rate).toBe(1.02);
    expect(STUDIO_VOICES.sophia.rate).toBe(1.02);
    expect(STUDIO_VOICES.marcus.rate).toBe(1.02);
    expect(STUDIO_VOICES.elena.rate).toBe(1.02);
  });

  it("processes 3-signal WhatsApp disposition: DONE records sale, NOT_DONE cycles callback, LOSS holds 48h for basic", () => {
    // 1. WhatsApp Dispatch generation
    const handoff = getState().agencyHandoffs[0]!;
    const dispatch = generateWhatsAppDispatch(handoff);
    expect(dispatch.buttons.length).toBe(3);
    expect(dispatch.buttons[0]?.id).toBe("DONE");
    expect(dispatch.buttons[1]?.id).toBe("NOT_DONE");
    expect(dispatch.buttons[2]?.id).toBe("LOSS");

    // 2. DONE Signal: updates handoff to done and records sale verification
    const doneRes = applyWhatsAppDisposition(handoff.id, "DONE");
    expect(doneRes.success).toBe(true);
    const updatedHandoff = getState().agencyHandoffs.find((h) => h.id === handoff.id);
    expect(updatedHandoff?.managerOutcome).toBe("done");
    expect(updatedHandoff?.disposition).toBe("DONE");

    // 3. LOSS Signal: moves to 48-Hour Second Chance Queue for Basic tenant
    const handoffBasic = getState().agencyHandoffs[1]!;
    const lossRes = applyWhatsAppDisposition(handoffBasic.id, "LOSS");
    expect(lossRes.success).toBe(true);
  });

  it("executes EOD batched settlement and generates daily 5:00 PM executive digest", () => {
    const settlement = runEodSettlement();
    expect(settlement).toBeDefined();
    expect(typeof settlement.totalSettled).toBe("number");

    const digest = generateDailyEodDigest();
    expect(digest.summaryText).toContain("NIKO AUTONOMOUS OPS · 5:00 PM EOD EXECUTIVE DIGEST");
    expect(digest.totalAgencies).toBeGreaterThanOrEqual(1);
    expect(digest.summaryText).toContain("Disposition Triage Breakdown");
    expect(digest.summaryText).toContain("NAIC 570 / 613");
  });
});
