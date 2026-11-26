import { describe, expect, it } from "vitest";
import { BRAIN_VOICE, getAgencyWinbackOpener, getRandomOpener, STUDIO_VOICES } from "../lib/voices";
import { getDynamicPersonaReflex, SALES_PERSONA_RULES } from "../lib/brain.functions";
import { triggerExecutiveBriefingSms, DEFAULT_EXECUTIVE_COMMS } from "../lib/harness";

describe("Wall Street Agent Hierarchy & Executive Voice", () => {
  it("configures the master agent executive voice with 3 openers", () => {
    expect(BRAIN_VOICE.gender).toBe("male");
    expect(BRAIN_VOICE.name).toMatch(/Niko|Hermes/);
    expect(BRAIN_VOICE.openers).toHaveLength(3);
    expect(BRAIN_VOICE.openers[0]).toMatch(/Niko online|Hermes online/);
  });

  it("prioritizes accurate, permission-based sales reasoning and active playbooks", () => {
    expect(SALES_PERSONA_RULES).toContain("all supplied active agency playbooks");
    expect(SALES_PERSONA_RULES).toContain("offer a comparison only with permission");
    expect(SALES_PERSONA_RULES).toContain("Never claim an unverified rate change");
    expect(SALES_PERSONA_RULES).toContain("verbal opt-out immediately ends the conversation");
    expect(SALES_PERSONA_RULES).not.toContain("$49 a month instead");
    expect(SALES_PERSONA_RULES).not.toContain("cut $35 off your current bill");
  });

  it("formats Wall Street Executive Briefing SMS accurately", () => {
    const defaultBrief = triggerExecutiveBriefingSms();
    expect(defaultBrief.message).toBe(
      "NIKO BRIEFING: Eastern wave 1 completed. 182 dials, 6 qualified transfers, $1,420 premium pipeline",
    );
    expect(defaultBrief.recipient).toBe(DEFAULT_EXECUTIVE_COMMS.adminPhone);
    expect(defaultBrief.senderNumber).toBe(DEFAULT_EXECUTIVE_COMMS.agentPrivateNumber);
    expect(defaultBrief.delivered).toBe(true);

    const customBrief = triggerExecutiveBriefingSms(
      "Western wave 2 initiated with 95% certainty loop",
    );
    expect(customBrief.message).toBe(
      "NIKO BRIEFING: Western wave 2 initiated with 95% certainty loop",
    );
  });

  it("returns distinct per-persona dynamic reflexes and handles price/benefit/cancel triggers", () => {
    const optOutText = getDynamicPersonaReflex([], "This is too expensive; do not call me again.", {
      role: "system",
      content: "Persona: Ava",
    });
    expect(optOutText).toContain("end this conversation now");

    // 1. Price objection
    const priceText = getDynamicPersonaReflex(
      [],
      "Insurance is too expensive right now, high cost.",
      { role: "system", content: "Persona: Ava" },
    );
    expect(priceText).toContain("won't assume a lower rate is available");

    expect(getDynamicPersonaReflex([], "I already switched to another carrier.")).toContain(
      "won't suggest replacing active coverage",
    );
    expect(getDynamicPersonaReflex([], "I don't need it.")).toContain(
      "I won't push coverage you don't need",
    );

    // 2. Coverage objection
    const benefitText = getDynamicPersonaReflex(
      [],
      "I need more coverage, that is not enough coverage.",
      { role: "system", content: "Persona: James" },
    );
    expect(benefitText).toContain("verified price side by side");

    // 3. Cancellation objection
    const cancelText = getDynamicPersonaReflex(
      [],
      "Please cancel and stop my policy, I want to drop it.",
      { role: "system", content: "Persona: Sophia" },
    );
    expect(cancelText).toContain("review your options before you make a change");

    // 4. Per-persona openers
    const avaText = getDynamicPersonaReflex([], "", {
      role: "system",
      content: "Persona: Ava",
    });
    expect(avaText).toContain("Hi [First Name], this is Ava on a recorded line");

    const jamesText = getDynamicPersonaReflex([], "", {
      role: "system",
      content: "Persona: James",
    });
    expect(jamesText).toContain("this is James on a recorded line");

    const sophiaText = getDynamicPersonaReflex([], "", {
      role: "system",
      content: "Persona: Sophia",
    });
    expect(sophiaText).toContain("this is Sophia on a recorded line");

    const nikoText = getDynamicPersonaReflex([], "", {
      role: "system",
      content: "Persona: Niko",
    });
    expect(nikoText).toContain("Good morning, Niko at Niko Insurance");
  });

  it("uses the lapsed-policy script for all five outbound voices", () => {
    for (const voice of ["ava", "james", "sophia", "elena", "marcus"] as const) {
      const opener = getRandomOpener(voice, undefined, {
        prospectName: "Taylor",
        agencyName: "Northstar Agency",
        policyType: "term life",
      });

      expect(opener).toContain("Hi Taylor, this is");
      expect(opener).toContain("on a recorded line with Northstar Agency");
      expect(opener).toContain("previous term life policy with us that lapsed recently");
      expect(opener).toContain("two minutes to confirm your active beneficiary?");
      expect(STUDIO_VOICES[voice].openers[0]).toContain("policy with us that lapsed recently");
    }

    expect(
      getAgencyWinbackOpener({
        prospectName: "Taylor",
        agentName: "Elena",
        agencyName: "Northstar Agency",
        policyType: "term life",
      }),
    ).toContain("updated rate lock for your profile");
  });
});
