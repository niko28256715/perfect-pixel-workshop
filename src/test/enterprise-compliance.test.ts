import { describe, expect, it } from "vitest";
import { getActiveBlackout, hasCellularConsent, isLineHealthy } from "@/lib/compliance";

describe("STIR/SHAKEN line health", () => {
  it("quarantines lines below 70 reputation", () => {
    expect(isLineHealthy({ attestation: "A", reputation: 69 })).toBe(false);
    expect(isLineHealthy({ attestation: "A", reputation: 70 })).toBe(true);
  });
  it("quarantines C-attested and spam-flagged lines", () => {
    expect(isLineHealthy({ attestation: "C", reputation: 95 })).toBe(false);
    expect(isLineHealthy({ attestation: "A", spamFlagged: true })).toBe(false);
  });
});

describe("state blackouts", () => {
  const storm = [
    {
      state: "FL",
      reason: "Hurricane",
      from: "2026-09-01T00:00:00Z",
      until: "2026-09-05T00:00:00Z",
    },
  ];
  it("blocks a state inside an emergency window", () => {
    expect(getActiveBlackout("fl", new Date("2026-09-03T15:00:00Z"), storm)).toBe("Hurricane");
  });
  it("allows other states and dates", () => {
    expect(getActiveBlackout("TX", new Date("2026-09-03T15:00:00Z"), storm)).toBeNull();
    expect(getActiveBlackout("FL", new Date("2026-09-06T15:00:00Z"), storm)).toBeNull();
  });
  it("freezes on July 4th", () => {
    expect(getActiveBlackout("CA", new Date("2026-07-04T18:00:00Z"))).not.toBeNull();
  });
});

describe("PEWC cellular consent", () => {
  it("blocks mobiles without consent and allows landlines", () => {
    expect(hasCellularConsent({ lineType: "mobile" })).toBe(false);
    expect(hasCellularConsent({ lineType: "mobile", consentToken: "PEWC-123456" })).toBe(true);
    expect(hasCellularConsent({ lineType: "landline" })).toBe(true);
  });
});
