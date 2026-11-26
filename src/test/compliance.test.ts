import { describe, expect, it } from "vitest";
import { detectOptOut, exceedsDailyCallLimit, isBlacklisted } from "@/lib/compliance";

describe("verbal DNC detection", () => {
  it("flags a customer saying 'stop calling me'", () => {
    expect(detectOptOut("Agent: Hi\nCustomer: Please stop calling me.")).toBe("stop calling");
  });
  it("ignores opt-out words spoken by the agent", () => {
    expect(
      detectOptOut("Agent: You can say do not call anytime.\nCustomer: Sure, go on."),
    ).toBeNull();
  });
  it("blacklists the same number in another format across leads", () => {
    expect(isBlacklisted("305-555-0101", [{ phone: "+1 (305) 555-0101", status: "dnc" }])).toBe(
      true,
    );
    expect(isBlacklisted("305-555-0101", [{ phone: "+1 (305) 555-0101", status: "queued" }])).toBe(
      false,
    );
  });

  it("blocks a fourth call within 24 hours but allows earlier or expired calls", () => {
    const now = Date.now();
    const recentCall = (hoursAgo: number) => ({
      leadPhone: "+1 (305) 555-0101",
      timestamp: new Date(now - hoursAgo * 60 * 60 * 1000).toISOString(),
    });

    expect(
      exceedsDailyCallLimit("3055550101", [recentCall(1), recentCall(8), recentCall(23)]),
    ).toBe(true);
    expect(exceedsDailyCallLimit("3055550101", [recentCall(1), recentCall(8)])).toBe(false);
    expect(
      exceedsDailyCallLimit("3055550101", [recentCall(1), recentCall(8), recentCall(25)]),
    ).toBe(false);
  });
});
