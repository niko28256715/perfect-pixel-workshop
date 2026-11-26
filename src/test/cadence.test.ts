import { describe, expect, it } from "vitest";
import {
  calculateStaggeredDispatchBatch,
  isWithinCallWindow,
  nextAllowedTime,
  planNextStep,
} from "@/lib/cadence";
import type { Lead } from "@/lib/store";

// 2026-10-21 is a Wednesday
const wed10 = new Date(2026, 9, 21, 10, 0);

describe("call window", () => {
  it("never calls on Sunday", () => {
    expect(isWithinCallWindow(new Date(2026, 9, 25, 12, 0))).toBe(false);
  });
  it("allows 19:59 but blocks 20:00 and 07:59 (8 AM–8 PM local)", () => {
    expect(isWithinCallWindow(new Date(2026, 9, 21, 19, 59))).toBe(true);
    expect(isWithinCallWindow(new Date(2026, 9, 21, 20, 0))).toBe(false);
    expect(isWithinCallWindow(new Date(2026, 9, 21, 20, 59))).toBe(false);
    expect(isWithinCallWindow(new Date(2026, 9, 21, 7, 59))).toBe(false);
    expect(isWithinCallWindow(new Date(2026, 9, 21, 8, 0))).toBe(true);
  });
  it("Saturday 20:00 moves to Monday 08:00", () => {
    const n = nextAllowedTime(new Date(2026, 9, 24, 20, 0));
    expect([n.getDay(), n.getHours()]).toEqual([1, 8]);
  });
});

describe("cadence", () => {
  it("no answer retries in 24h with the same voice", () => {
    const s = planNextStep("no_answer", "james", wed10);
    expect(s.voice).toBe("james");
    expect(s.nextCallAt?.getDate()).toBe(22);
  });

  describe("national staggered dispatch", () => {
    const lead = (phone: string): Lead => ({
      id: phone,
      name: "Test lead",
      phone,
      email: "",
      group: "",
      notes: "",
      voice: "ava",
      attempts: 0,
      status: "queued",
      nextCallAt: null,
      createdAt: "2026-10-21T00:00:00.000Z",
    });

    it("uses each recipient's local window and rotates through the three caller voices", () => {
      const leads = [
        lead("+12125550101"),
        lead("+13125550101"),
        lead("+13035550101"),
        lead("+14155550101"),
      ];
      const plan = calculateStaggeredDispatchBatch(leads, 2, 0, new Date("2026-10-21T15:00:00Z"));

      expect(plan.eligibleCount).toBe(4);
      expect(plan.dispatches.map((item) => item.timezone)).toEqual(["ET", "CT", "MT", "PT"]);
      expect(plan.dispatches.map((item) => item.voiceId)).toEqual([
        "james",
        "sophia",
        "ava",
        "james",
      ]);
    });

    it("blocks Sunday and recipients before 8 AM local time", () => {
      const leads = [lead("+12125550101"), lead("+13125550101")];
      expect(
        calculateStaggeredDispatchBatch(leads, 5, 0, new Date("2026-10-25T15:00:00Z")).dispatches,
      ).toHaveLength(0);
      const morning = calculateStaggeredDispatchBatch(
        leads,
        5,
        0,
        new Date("2026-10-21T12:00:00Z"),
      );
      expect(morning.dispatches.map((item) => item.timezone)).toEqual(["ET"]);
      expect(morning.skippedOutsideWindow).toBe(1);
    });

    it("subtracts prior hourly calls from line capacity", () => {
      const plan = calculateStaggeredDispatchBatch(
        Array.from({ length: 10 }, (_, index) =>
          lead(`+121255501${String(index).padStart(2, "0")}`),
        ),
        2,
        3,
        new Date("2026-10-21T15:00:00Z"),
      );
      expect(plan.hourlyCapacity).toBe(6);
      expect(plan.dispatches).toHaveLength(6);
    });
  });
  it("a no retries after 7 days with the female voice", () => {
    const s = planNextStep("rejected", "james", wed10);
    expect(s.voice).toBe("sophia");
    expect(s.nextCallAt?.getDate()).toBe(28);
  });
  it("interested closes and sends the link", () => {
    const s = planNextStep("interested", "sophia", wed10);
    expect(s.closed && s.sendLink).toBe(true);
  });
});
