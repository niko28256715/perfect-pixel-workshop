import { describe, expect, it } from "vitest";
import {
  evaluateReplacementTrigger,
  NAIC_570_BANNED_TERMS,
  sanitizeLifeInsurancePitch,
  verifyInsurableInterest,
} from "@/lib/compliance";
import { runHermesSystemScan } from "@/lib/brain.functions";
import { LiveDesk, SUB_AGENTS } from "@/components/admin/live-desk";

describe("NAIC Life Insurance Statutory Compliance", () => {
  it("NAIC Model Regulation 570: strips banned buzzwords and replaces with compliant terms", () => {
    const deceptivePitch =
      "This high-yield investment features a guaranteed return and functions as a wealth accumulation account.";
    const result = sanitizeLifeInsurancePitch(deceptivePitch);

    expect(result.compliant).toBe(false);
    expect(result.violations).toContain("investment");
    expect(result.violations).toContain("guaranteed return");
    expect(result.violations).toContain("wealth accumulation account");

    // Replacements verified
    expect(result.sanitizedText).toContain("life insurance protection");
    expect(result.sanitizedText).toContain("guaranteed death benefit");
    expect(result.sanitizedText).not.toContain("wealth accumulation account");
    expect(result.sanitizedText).not.toContain("guaranteed return");
  });

  it("NAIC Model Law #613: detects life carrier replacement trigger and prompts mandatory branch", () => {
    const transcript =
      "Agent: Hi, are you reviewing your coverage?\nCustomer: I currently have a policy with Mutual of Omaha and want to replace it.";
    const trigger = evaluateReplacementTrigger(transcript);

    expect(trigger.isReplacement).toBe(true);
    expect(trigger.replacementFlagRequired).toBe(true);
    expect(trigger.existingCarrier).toBe("Mutual of Omaha");
    expect(trigger.mandatoryBranchQuestion).toBe(
      "Are you looking to supplement your existing coverage, or replace it entirely?",
    );
  });

  it("Insurable Interest: verifies valid familial and financial interests and blocks unrelated parties", () => {
    // Valid familial relationships
    expect(verifyInsurableInterest("spouse").valid).toBe(true);
    expect(verifyInsurableInterest("child").valid).toBe(true);
    expect(verifyInsurableInterest("daughter").valid).toBe(true);
    expect(verifyInsurableInterest("parent").valid).toBe(true);
    expect(verifyInsurableInterest("key person").valid).toBe(true);
    expect(verifyInsurableInterest("self").valid).toBe(true);

    // Moral hazard / unrelated third-party block
    const neighbor = verifyInsurableInterest("neighbor");
    expect(neighbor.valid).toBe(false);
    expect(neighbor.reason).toContain("Insurable interest absent");
    expect(neighbor.reason).toContain("Warm transfer blocked");

    const roommate = verifyInsurableInterest("roommate");
    expect(roommate.valid).toBe(false);
  });
});

describe("Niko Autonomous Subsystem Diagnostic Scanner", () => {
  it("verifies all 5 subsystems are evaluated with nominal/healed statuses", async () => {
    const scan = await runHermesSystemScan({ autoHeal: true });

    expect(scan.subsystems.length).toBe(5);
    const subCategories = scan.subsystems.map((s) => s.category);
    expect(subCategories).toContain("ai_engine");
    expect(subCategories).toContain("speech_tts");
    expect(subCategories).toContain("tcpa_firewall");
    expect(subCategories).toContain("storage_sync");
    expect(subCategories).toContain("sip_trunk");

    expect(scan.overallStatus).not.toBe("critical");
  });
});

describe("LiveDesk Component & Sub-Agents", () => {
  it("exports LiveDesk component and configures omni-capable sub-agents", () => {
    expect(LiveDesk).toBeDefined();
    expect(SUB_AGENTS.length).toBe(3);
    const names = SUB_AGENTS.map((a) => a.id);
    expect(names).toEqual(["ava", "james", "sophia"]);
  });
});
