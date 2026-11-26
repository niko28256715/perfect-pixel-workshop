import { describe, expect, it } from "vitest";
import { getApprovedCounterPlays, getObjectionHeatMap } from "@/lib/objections";
import { parseBulkLeads } from "@/lib/store";

describe("CRM prospect parsing", () => {
  it("parses named underwriting columns without losing quoted CSV fields", () => {
    const [lead] = parseBulkLeads(
      'name,phone,email,carrier,policy_type,notes,benefit_amount,tobacco,beneficiary,premium,crm_prospect_id,insurable_interest,age\n"Jordan Doe",3055550101,jordan@example.com,Lincoln National,20-yr Term,"Two kids, new mortgage","$1,000,000",no,Spouse,$245/mo,crm-42,spouse,41',
      "Imported",
    );

    expect(lead).toMatchObject({
      name: "Jordan Doe",
      currentCarrier: "Lincoln National",
      notes: "Two kids, new mortgage",
      policyType: "term",
      coverageAmount: 1000000,
      tobaccoStatus: "non-tobacco",
      primaryBeneficiary: "Spouse",
      insurableInterestRelation: "spouse",
      age: 41,
      currentPremiumMonthly: 245,
      crmProspectId: "crm-42",
    });
  });
});

describe("objection heat map", () => {
  it("surfaces the top three tagged objections and matching approved rules", () => {
    const calls = [
      { outcome: "rejected", rejectionReason: "happy_with_carrier" },
      { outcome: "rejected", rejectionReason: "happy_with_carrier" },
      { outcome: "rejected", rejectionReason: "just_send_email" },
      { outcome: "rejected", rejectionReason: "rate_creep" },
    ].map((entry, index) => ({
      id: String(index),
      leadId: String(index),
      name: "Prospect",
      phone: "3055550101",
      fromNumber: "3055550199",
      voice: "james" as const,
      outcome: entry.outcome as "rejected",
      transcript: "",
      summary: "",
      rejectionReason: entry.rejectionReason,
      plan: "",
      at: new Date().toISOString(),
      hash: String(index),
      linkSent: false,
    }));
    const knowledge = [
      "When a prospect is happy with their carrier, acknowledge their choice and offer a comparison.",
      "When the prospect asks for email, respect the request and ask only necessary details.",
      "For verified rate concerns, compare policy options without promising savings.",
    ];

    const top = getObjectionHeatMap(calls, knowledge);
    expect(top).toHaveLength(3);
    expect(top[0]?.key).toBe("happy_with_carrier");
    expect(top[0]?.approvedRule).toContain("happy with their carrier");
    expect(getApprovedCounterPlays(calls, knowledge)).toHaveLength(3);
  });

  it("only marks a semantic cluster eligible when it exceeds five percent", () => {
    const makeCall = (index: number, reason: string) => ({
      id: String(index),
      leadId: String(index),
      name: "Prospect",
      phone: "3055550101",
      fromNumber: "3055550199",
      voice: "james" as const,
      outcome: "rejected" as const,
      transcript: "",
      summary: "",
      rejectionReason: reason,
      plan: "",
      at: new Date().toISOString(),
      hash: String(index),
      linkSent: false,
    });
    const approvedKnowledge = [
      "For verified rate concerns, compare policy options without promising savings.",
    ];
    const exactlyFive = [
      ...Array.from({ length: 5 }, (_, index) => makeCall(index, "annual premium costs too much")),
      ...Array.from({ length: 95 }, (_, index) => makeCall(index + 5, "unclassified objection")),
    ];
    const overFive = [
      ...Array.from({ length: 6 }, (_, index) => makeCall(index, "monthly bill went up")),
      ...Array.from({ length: 94 }, (_, index) => makeCall(index + 6, "unclassified objection")),
    ];

    expect(getObjectionHeatMap(exactlyFive, approvedKnowledge)[0]?.updateEligible).toBe(false);
    expect(getObjectionHeatMap(overFive, approvedKnowledge)[0]?.updateEligible).toBe(true);
  });

  it("classifies price shock, coverage gap, and cancellation intent correctly", () => {
    const makeCall = (index: number, reason: string) => ({
      id: String(index),
      leadId: String(index),
      name: "Prospect",
      phone: "3055550101",
      fromNumber: "3055550199",
      voice: "ava" as const,
      outcome: "rejected" as const,
      transcript: "",
      summary: "",
      rejectionReason: reason,
      plan: "",
      at: new Date().toISOString(),
      hash: String(index),
      linkSent: false,
    });

    const calls = [
      makeCall(1, "That's too expensive, I can't afford that monthly price"),
      makeCall(2, "I need more coverage, that is not enough coverage for my family"),
      makeCall(3, "Please cancel my subscription and drop my plan immediately"),
    ];

    const knowledge = [
      "Downsell Rule: When prospect experiences price shock, offer Essential Shield at $49/mo.",
      "Upsell Rule: When coverage gap is detected, introduce Platinum Umbrella.",
      "Retention Rule: When prospect requests cancellation, restructure deductible to save $35/mo.",
    ];

    const heatmap = getObjectionHeatMap(calls, knowledge);
    const keys = heatmap.map((h) => h.key);
    expect(keys).toContain("price_too_high");
    expect(keys).toContain("benefit_not_enough");
    expect(keys).toContain("cancel_subscription");

    const priceEntry = heatmap.find((h) => h.key === "price_too_high");
    expect(priceEntry?.label).toBe("Price Shock / Too Expensive");
    expect(priceEntry?.approvedRule).toContain("Essential Shield");

    const benefitEntry = heatmap.find((h) => h.key === "benefit_not_enough");
    expect(benefitEntry?.label).toBe("Coverage Gap / Low Benefits");
    expect(benefitEntry?.approvedRule).toContain("Platinum Umbrella");

    const cancelEntry = heatmap.find((h) => h.key === "cancel_subscription");
    expect(cancelEntry?.label).toBe("Cancellation / Unsubscribe Intent");
    expect(cancelEntry?.approvedRule).toContain("cancellation");
  });
});
