import { describe, expect, it } from "vitest";
import { normalizeUsPhoneE164, parseWinbackLeadCsv } from "@/lib/lead-intake";

describe("winback lead CSV parsing", () => {
  it("maps rich intake columns and preserves commas inside quoted values", () => {
    expect(
      parseWinbackLeadCsv(
        'Full Name,Phone Number,Previous Insurance Carrier/Plan,Reason for Unsubscribing,State\r\n"Jordan Lee",+12145550199,"Acme Mutual, Term 20","Premium increased",TX',
      ),
    ).toEqual([
      {
        name: "Jordan Lee",
        phone: "+12145550199",
        previousPlan: "Acme Mutual, Term 20",
        unsubscribeReason: "Premium increased",
        state: "TX",
      },
    ]);
  });

  it("requires name and phone columns and rejects malformed rows", () => {
    expect(() => parseWinbackLeadCsv("Carrier,Phone\nAcme,+12145550199")).toThrow(
      "Full Name and Phone Number",
    );
    expect(() => parseWinbackLeadCsv("Full Name,Phone Number\nJordan,")).toThrow(
      "row 2 is missing a name or phone",
    );
    expect(() => parseWinbackLeadCsv('Full Name,Phone Number\nJordan,"+12145550199')).toThrow(
      "unclosed quoted field",
    );
  });

  it("normalizes valid U.S. phone formats to E.164 and rejects invalid numbers", () => {
    expect(normalizeUsPhoneE164("(214) 555-0199")).toBe("+12145550199");
    expect(normalizeUsPhoneE164("1-214-555-0199")).toBe("+12145550199");
    expect(() => normalizeUsPhoneE164("123-555-0199")).toThrow("valid 10-digit U.S. phone");
    expect(() => normalizeUsPhoneE164("+44 20 7946 0958")).toThrow("valid 10-digit U.S. phone");
    expect(() => normalizeUsPhoneE164("214-555-0199 ext 2")).toThrow("valid U.S. phone number");
  });

  it("reports invalid U.S. phone numbers with their CSV row", () => {
    expect(() => parseWinbackLeadCsv("Full Name,Phone Number\nJordan,123-555-0199")).toThrow(
      "CSV row 2: Enter a valid 10-digit U.S. phone number.",
    );
  });
});
