import { describe, expect, it } from "vitest";
import {
  conciseExecutiveReply,
  extractRequestedResearchUrl,
  NIKO_OPERATIONAL_CONSTITUTION,
  NIKO_PERMANENT_SKILL_MD,
  parseExplicitMutationCommand,
} from "@/lib/executive-replies";

describe("Niko executive reply constitution", () => {
  it("encodes the hierarchy, compliance controls, and volume pricing", () => {
    expect(NIKO_OPERATIONAL_CONSTITUTION).toContain("11-inbox Gmail rotation");
    expect(NIKO_OPERATIONAL_CONSTITUTION).toContain("Prior Express Written Consent");
    expect(NIKO_OPERATIONAL_CONSTITUTION).toContain("$22,000/day");
    expect(NIKO_OPERATIONAL_CONSTITUTION).toMatch(/transfer #11/i);
    expect(NIKO_PERMANENT_SKILL_MD).toContain("ADMIN_APPROVAL_REQUIRED");
    expect(NIKO_PERMANENT_SKILL_MD).toContain("Read-only web research");
    expect(NIKO_PERMANENT_SKILL_MD).toContain("10,000-row imports");
    expect(NIKO_PERMANENT_SKILL_MD).toContain("enterprise_rematch_pool");
  });

  it("extracts a public URL only for an explicit research request", () => {
    expect(
      extractRequestedResearchUrl("Read this carrier guide: https://example.com/guide."),
    ).toBe("https://example.com/guide");
    expect(extractRequestedResearchUrl("Send a campaign to https://example.com")).toBeNull();
    expect(extractRequestedResearchUrl("Anything", "https://example.com/policy")).toBe(
      "https://example.com/policy",
    );
  });

  it("removes generic operational disclaimers and limits plain-text replies to three sentences", () => {
    const reply = conciseExecutiveReply(
      "I can't place calls or alter the system. The authorized worker is ready. The current transfer rate is 8%. Review the next batch before scaling. We have enough capacity.",
    );
    expect(reply).not.toMatch(/can't place calls|alter the system|\*\*/i);
    expect(reply).toContain("The authorized worker is ready.");
    expect(reply).not.toContain("We have enough capacity.");
    expect(reply.split(/[.!?]\s+/).filter(Boolean).length).toBeLessThanOrEqual(3);
  });

  it("supports the Desk Co-Pilot one-to-two sentence reply limit", () => {
    const reply = conciseExecutiveReply(
      "The scrub completed. Three eligible leads remain. The rest are held.",
      2,
    );
    expect(reply).toBe("The scrub completed. Three eligible leads remain.");
  });

  it("preserves specific consent and capability requirements", () => {
    const reply = conciseExecutiveReply(
      "I can't send this email because the recipient is not on an approved consent list. Confirm a verified opt-in before outreach.",
    );
    expect(reply).toContain("recipient is not on an approved consent list");
    expect(reply).toContain("Confirm a verified opt-in");
  });

  it("parses mutation proposals only when the directive starts with an explicit prefix", () => {
    expect(parseExplicitMutationCommand("mutation: update the pricing copy")).toMatchObject({
      kind: "mutation",
      body: "update the pricing copy",
    });
    expect(parseExplicitMutationCommand("code_edit: update the dashboard component")).toBeNull();
    expect(parseExplicitMutationCommand("Please mutation: update the pricing copy")).toBeNull();
  });
});
