import { describe, expect, it } from "vitest";
import { CLIENT_VOICE_IDS, clientVoiceId, isClientVoice } from "@/lib/client-voices";
import {
  ASSISTANT_NEURAL_VOICE,
  CLIENT_NEURAL_VOICES,
  MASTER_NEURAL_VOICE,
} from "@/lib/client-voice-tts";
import {
  arbitrateCallTelemetry,
  performReadOnlyMarketResearch,
  stripPiiForResearch,
} from "@/lib/hermes-arbitration";
import { inspectWinbackLeadCsv } from "@/lib/lead-intake";
import { getSeededAgencyProfiles } from "@/lib/niko-platform.server";
import {
  ANTI_CHURN_FREE_TRANSFER_LIMIT,
  calculateSettlementOutcome,
  canCancelAgencyAccount,
  evaluateCallOutcomeBillingAndCompliance,
  GMAIL_DAILY_SEND_LIMIT,
  LINKEDIN_DAILY_DM_LIMIT,
  OUTREACH_DAILY_SIGNUP_TARGET,
  type WalletRecord,
} from "@/lib/niko-platform.types";
import { CALLER_VOICES } from "@/lib/plans";

const BASE_WALLET: WalletRecord = {
  id: "wallet-1",
  agency_id: "agency-1",
  cleared_balance: 0,
  pending_balance: 500,
  free_transfers_total: 10,
  free_transfers_used: 10,
  is_locked: true,
  updated_at: "2026-11-21T16:00:00.000Z",
};

// Wednesday 2026-11-18 at 18:00 UTC -> 1:00 PM EST / 12:00 PM CST / 10:00 AM PST (All open)
const OPEN_WEEKDAY_UTC = new Date("2026-11-18T18:00:00.000Z");
// Sunday 2026-11-22 at 18:00 UTC (Strictly blocked)
const SUNDAY_UTC = new Date("2026-11-22T18:00:00.000Z");

describe("Pillar 2 wallet settlement & Transfer #11 unlock engine", () => {
  it("credits cleared balance, unlocks Math.floor(amount / 50) oldest leads, and clears lockout", () => {
    const out = calculateSettlementOutcome(BASE_WALLET, 500, 8);
    expect(out.newClearedBalance).toBe(500);
    expect(out.newPendingBalance).toBe(0);
    expect(out.unlockedCount).toBe(8);
    expect(out.isLocked).toBe(false);
  });

  it("caps unlocked leads at available locked queue length", () => {
    const out = calculateSettlementOutcome(BASE_WALLET, 1000, 3);
    expect(out.unlockedCount).toBe(3);
    expect(out.isLocked).toBe(false);
  });
});

describe("Pillar 2 call outcome compliance & >20s billing invariant", () => {
  it("blocks Sunday calls strictly under TCPA", () => {
    const res = evaluateCallOutcomeBillingAndCompliance({
      state: "TX",
      transcript: "Hello, yes I would like to review my term life policy.",
      talkTimeWithCloserSeconds: 45,
      wallet: { ...BASE_WALLET, free_transfers_used: 2, is_locked: false },
      now: SUNDAY_UTC,
    });
    expect(res.allowedByTcpaWindow).toBe(false);
    expect(res.isSunday).toBe(true);
    expect(res.qualifiedTransfer).toBe(false);
    expect(res.billedAmount).toBe(0);
  });

  it("detects verbal opt-out DNC phrases and skips transfer qualification", () => {
    const res = evaluateCallOutcomeBillingAndCompliance({
      state: "FL",
      transcript: "Customer: Please stop calling me and remove me from your list.",
      talkTimeWithCloserSeconds: 30,
      wallet: { ...BASE_WALLET, free_transfers_used: 4, is_locked: false },
      now: OPEN_WEEKDAY_UTC,
    });
    expect(res.verbalOptOutPhrase).toBeTruthy();
    expect(res.qualifiedTransfer).toBe(false);
  });

  it("sanitizes banned NAIC 570 terminology", () => {
    const res = evaluateCallOutcomeBillingAndCompliance({
      state: "TX",
      transcript: "This is an investment retirement savings plan with guaranteed returns.",
      talkTimeWithCloserSeconds: 15,
      wallet: { ...BASE_WALLET, free_transfers_used: 1, is_locked: false },
      now: OPEN_WEEKDAY_UTC,
    });
    expect(res.naicViolations.length).toBeGreaterThan(0);
    expect(res.sanitizedTranscript.toLowerCase()).not.toContain("investment");
    expect(res.qualifiedTransfer).toBe(false); // <= 20s not billed
  });

  it("triggers Transfer #11 lockout on completion of 10th free transfer when wallet is empty", () => {
    const res = evaluateCallOutcomeBillingAndCompliance({
      state: "TX",
      transcript: "Yes, transfer me to your licensed specialist for term life coverage.",
      talkTimeWithCloserSeconds: 34,
      wallet: { ...BASE_WALLET, free_transfers_used: 9, cleared_balance: 0, is_locked: false },
      now: OPEN_WEEKDAY_UTC,
    });
    expect(res.qualifiedTransfer).toBe(true);
    expect(res.usedFreeTransfer).toBe(true);
    expect(res.nextWallet.free_transfers_used).toBe(10);
    expect(res.triggeredLockout).toBe(true);
    expect(res.nextWallet.is_locked).toBe(true);
  });

  it("deducts $50 on qualified transfers (>20s) after free quota when cleared funds exist", () => {
    const res = evaluateCallOutcomeBillingAndCompliance({
      state: "CA",
      transcript: "Sure, let me talk to the closer about final expense.",
      talkTimeWithCloserSeconds: 21,
      wallet: { ...BASE_WALLET, free_transfers_used: 10, cleared_balance: 150, is_locked: false },
      now: OPEN_WEEKDAY_UTC,
    });
    expect(res.qualifiedTransfer).toBe(true);
    expect(res.usedFreeTransfer).toBe(false);
    expect(res.billedAmount).toBe(50);
    expect(res.nextWallet.cleared_balance).toBe(100);
    expect(res.nextWallet.is_locked).toBe(false);
  });
});

describe("Pillar 3 CSV auto-column detection", () => {
  it("auto-maps First Name + Last Name, Phone, State, and Policy Type", () => {
    const { drafts, mapping } = inspectWinbackLeadCsv(
      "First Name,Last Name,Phone,State,Policy Type\nSarah,Jenkins,+15125550101,tx,Term Life",
    );
    expect(mapping.nameMode).toBe("first_last");
    expect(mapping.hasState).toBe(true);
    expect(mapping.hasPolicyType).toBe(true);
    expect(drafts).toEqual([
      {
        name: "Sarah Jenkins",
        phone: "+15125550101",
        previousPlan: "",
        unsubscribeReason: "",
        state: "TX",
        policyType: "Term Life",
      },
    ]);
  });
});

describe("Voice boundary: Client Studio never exposes Master Personas", () => {
  it("limits client voices strictly to Ava, James, Sophia, Marcus, and Elena", () => {
    expect([...CALLER_VOICES]).toEqual(["Ava", "James", "Sophia", "Marcus", "Elena"]);
    expect([...CLIENT_VOICE_IDS]).toEqual(["ava", "james", "sophia", "marcus", "elena"]);
    const keys = Object.keys(CLIENT_NEURAL_VOICES);
    expect(keys).toEqual(["ava", "james", "sophia", "marcus", "elena"]);
    expect(keys).not.toContain("niko");
    expect(keys).not.toContain("hermes");
    expect(keys).not.toContain("jarvis");
    expect(keys).not.toContain("athena");
    expect(Object.values(CLIENT_NEURAL_VOICES)).not.toContain(MASTER_NEURAL_VOICE);
    expect(Object.values(CLIENT_NEURAL_VOICES)).not.toContain(ASSISTANT_NEURAL_VOICE);
    expect(ASSISTANT_NEURAL_VOICE).not.toBe(MASTER_NEURAL_VOICE);
    for (const forbidden of ["niko", "hermes", "jarvis", "athena"]) {
      expect(isClientVoice(forbidden)).toBe(false);
      expect(clientVoiceId(forbidden)).toBe("ava");
    }
  });
});

describe("Block 2 & 3 platform limits: Gmail 6x20 pool & Whop deposit tiers", () => {
  it("enforces 20 emails/day/inbox (120/day across 6 inboxes), 25 LinkedIn DMs/day, and 50 signups/day target", () => {
    expect(GMAIL_DAILY_SEND_LIMIT).toBe(20);
    expect(GMAIL_DAILY_SEND_LIMIT * 6).toBe(120);
    expect(LINKEDIN_DAILY_DM_LIMIT).toBe(25);
    expect(OUTREACH_DAILY_SIGNUP_TARGET).toBe(50);
  });

  it("maps Whop quick-deposit presets ($500/$1,000/$2,500) to 10/20/50 unlocked transfers", () => {
    expect(calculateSettlementOutcome(BASE_WALLET, 500, 100).unlockedCount).toBe(10);
    expect(calculateSettlementOutcome(BASE_WALLET, 1000, 100).unlockedCount).toBe(20);
    expect(calculateSettlementOutcome(BASE_WALLET, 2500, 100).unlockedCount).toBe(50);
  });
});

describe("Pillar 2 Hermes Arbitration AI & DLP Guardrails", () => {
  it("strips phones, emails, SSNs, and known agency identifiers before external research", async () => {
    const raw =
      "Agency: Apex Life Partners call prospect Sarah Jenkins at +1 (512) 555-0199 or sarah@example.com SSN 123-45-6789.";
    const stripped = stripPiiForResearch(raw, ["Apex Life Partners", "Sarah Jenkins"]);
    expect(stripped).not.toContain("512");
    expect(stripped).not.toContain("sarah@example.com");
    expect(stripped).not.toContain("123-45-6789");
    expect(stripped).not.toContain("Apex Life Partners");

    const research = await performReadOnlyMarketResearch(raw, "Term Life", [
      "Apex Life Partners",
      "Sarah Jenkins",
    ]);
    expect(research.piiStripped).toBe(true);
    expect(research.sanitizedQuery).not.toContain("512");
    expect(research.insights).toContain("NAIC 570/613");
  });

  it("flags NAIC 613 replacement, stages >=85 confidence script proposal, and raises +94 WhatsApp escalation", async () => {
    const result = await arbitrateCallTelemetry({
      agencyId: "ag-1",
      agencyName: "Apex Life Partners",
      niche: "Term Life",
      state: "TX",
      talkTimeSeconds: 16,
      transcript:
        "I am thinking about switching from State Farm because the rate is too high and this sounds like an investment plan.",
      objectionStats: [
        { trigger: "Already renewed with existing carrier", attempts: 20, failed: 9 },
      ],
      didReputationScores: [64, 92],
      recentDncCount24h: 3,
      now: OPEN_WEEKDAY_UTC,
    });

    expect(result.compliance.tcpaWindowOpen).toBe(true);
    expect(result.compliance.naic613ReplacementDetected).toBe(true);
    expect(result.compliance.naic570Violations.length).toBeGreaterThan(0);
    expect(result.compliance.sanitizedTranscript.toLowerCase()).not.toContain("investment");

    expect(result.stagedProposal).not.toBeNull();
    expect(result.stagedProposal?.confidence_score).toBeGreaterThanOrEqual(85);
    expect(result.stagedProposal?.status).toBe("pending");

    expect(result.escalationAlert?.triggered).toBe(true);
    expect(result.escalationAlert?.whatsappTarget).toBe("+94");
    expect(result.escalationAlert?.severity).toBe("critical");
  });
});

describe("Pillar 4 Anti-Churn Lock cancellation rule & Seeded Fleet", () => {
  it("blocks closure once >3 free qualified transfers are delivered without onboarding settlement or $50+ wallet", () => {
    expect(ANTI_CHURN_FREE_TRANSFER_LIMIT).toBe(3);

    const blocked = canCancelAgencyAccount({ free_transfers_used: 4, cleared_balance: 0 }, false);
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toContain("Anti-Churn Lock");

    const allowedWithinGrace = canCancelAgencyAccount(
      { free_transfers_used: 3, cleared_balance: 0 },
      false,
    );
    expect(allowedWithinGrace.allowed).toBe(true);

    const allowedPaid = canCancelAgencyAccount(
      { free_transfers_used: 6, cleared_balance: 0 },
      true,
    );
    expect(allowedPaid.allowed).toBe(true);
  });

  it("provides 4 realistic seeded agency mission profiles when database is empty", () => {
    const seeded = getSeededAgencyProfiles();
    expect(seeded.length).toBe(4);
    expect(seeded.map((s) => s.agency_name)).toEqual([
      "Apex Mutual Brokers",
      "Vanguard Senior Life",
      "LoneStar Medicare Solutions",
      "Beacon Term Group",
    ]);
  });
});
