import { describe, expect, it } from "vitest";
import {
  calculateFlywheelScore,
  DEFAULT_SKILLS,
  extractMemoryFactsFromTranscript,
  getInitialHarness,
  triggerExecutiveBriefingSms,
} from "../lib/harness";

describe("Agent Harness, Flywheel & Memory Fact Extractor", () => {
  it("initializes default skills with locked TCPA firewall and winback re-subscribe tool", () => {
    const harness = getInitialHarness();
    expect(harness.skills.length).toBeGreaterThanOrEqual(6);

    const tcpaSkill = harness.skills.find((s) => s.id === "tcpa_optout_firewall");
    expect(tcpaSkill).toBeDefined();
    expect(tcpaSkill?.isLocked).toBe(true);
    expect(tcpaSkill?.enabled).toBe(true);

    const winbackSkill = harness.skills.find((s) => s.id === "winback_resubscribe_lock");
    expect(winbackSkill).toBeDefined();
    expect(winbackSkill?.enabled).toBe(true);

    const multicarSkill = harness.skills.find((s) => s.id === "driveway_multicar_stacker");
    expect(multicarSkill).toBeDefined();

    // Verify 5 high-impact caller skills
    expect(harness.skills.find((s) => s.id === "discount_bundler")).toBeDefined();
    expect(harness.skills.find((s) => s.id === "callback_scheduler")).toBeDefined();
    expect(harness.skills.find((s) => s.id === "deductible_analyzer")).toBeDefined();
    expect(harness.skills.find((s) => s.id === "competitor_rate_benchmark")).toBeDefined();
    expect(harness.skills.find((s) => s.id === "policy_lapse_grace_calculator")).toBeDefined();
    expect(harness.skills.length).toBe(12);
  });

  it("calculates real-time flywheel velocity score correctly", () => {
    const result = calculateFlywheelScore({
      totalCalls: 40,
      conversionRate: 9,
      targetConversionRate: 8,
      approvedPlaybooks: 6,
      memoryFactsCount: 12,
      activeSkillsCount: 6,
      dncViolations: 0,
    });

    expect(result.score).toBeGreaterThan(60);
    expect(result.components.length).toBe(5);
    expect(["Accelerating", "Optimal", "Compounding"]).toContain(result.velocityLabel);
  });

  it("extracts Honcho-style memory facts from realistic call transcripts", () => {
    const transcript = `
Agent: Hi Marcus, James with Niko. How much coverage does your family need?
Customer: I'm 42 years old, I want $500k, I have State Farm and I pay $240 a month.
Agent: Got it. Do you commute far?
Customer: No, maybe 15 miles round-trip.
Agent: Would you like a side-by-side comparison sent to your mobile?
Customer: Sure, text it over.
    `;

    const facts = extractMemoryFactsFromTranscript("Marcus Vance", transcript, "lead-test-1");
    expect(facts.length).toBeGreaterThanOrEqual(3);

    const carrierFact = facts.find((f) => f.category === "carrier");
    expect(carrierFact).toBeDefined();
    expect(carrierFact?.fact).toContain("State Farm");

    const vehicleFact = facts.find((f) => f.category === "vehicle");
    expect(vehicleFact).toBeDefined();
    expect(vehicleFact?.fact).toContain("500");

    const financialFact = facts.find((f) => f.category === "financial");
    expect(financialFact).toBeDefined();
    expect(financialFact?.fact).toContain("240");
  });

  it("configures Executive VIP line with Niko voice and formats Wall Street briefing SMS", () => {
    const harness = getInitialHarness();
    expect(harness.executiveComms).toBeDefined();
    expect(harness.executiveComms?.voicePersona).toBe("niko");
    expect(harness.executiveComms?.adminPhone).toBe("+1 (555) 019-2834");
    expect(harness.executiveComms?.agentPrivateNumber).toBe("+1 (800) 980-NIKO");

    const sms = triggerExecutiveBriefingSms(
      "Eastern wave 1 completed. 182 dials, 6 qualified transfers, $1,420 premium pipeline",
    );
    expect(sms.recipient).toBe("+1 (555) 019-2834");
    expect(sms.senderNumber).toBe("+1 (800) 980-NIKO");
    expect(sms.message).toBe(
      "NIKO BRIEFING: Eastern wave 1 completed. 182 dials, 6 qualified transfers, $1,420 premium pipeline",
    );
    expect(sms.delivered).toBe(true);
  });
});
