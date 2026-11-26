import { describe, expect, it } from "vitest";
import {
  buildAcquisitionCycle,
  getDemoFollowUpDueAt,
} from "../../niko-brain/autopilot/acquisition";
import {
  buildOnboardingRetentionSequence,
  buildTransferMilestoneActions,
  getNextDailyOptimization,
} from "../../niko-brain/autopilot/retention";

describe("acquisition autopilot planning", () => {
  it("plans the default aggressive target and blocks calls on Sunday without disabling outreach channels", () => {
    const cycle = buildAcquisitionCycle({
      operationMode: "aggressive_scale",
      tier: "free",
      dayOfWeek: 0,
      demoBaseUrl: "https://niko-insurance.ai/demo",
    });

    expect(cycle.targetProspects).toBe(50);
    expect(cycle.outboundCallsAllowed).toBe(false);
    expect(cycle.channels).toEqual(["email", "linkedin", "social", "discovery"]);
    expect(cycle.demoUrl).toBe("https://niko-insurance.ai/demo?invite=NIKO2026");
    expect(cycle.requiresContactPermission).toBe(true);
  });

  it("targets 100 prospects on paid tier and schedules demo follow-up 15 minutes after completion", () => {
    const cycle = buildAcquisitionCycle({
      operationMode: "aggressive_scale",
      tier: "paid",
      dayOfWeek: 2,
      demoBaseUrl: "https://niko-insurance.ai/?invite=OLD",
    });
    const finishedAt = new Date("2026-11-22T12:00:00.000Z");

    expect(cycle.targetProspects).toBe(100);
    expect(cycle.outboundCallsAllowed).toBe(true);
    expect(new URL(cycle.demoUrl).searchParams.get("invite")).toBe("NIKO2026");
    expect(getDemoFollowUpDueAt(finishedAt).toISOString()).toBe("2026-11-22T12:15:00.000Z");
  });

  it("rejects invalid weekdays and dates", () => {
    expect(() =>
      buildAcquisitionCycle({
        operationMode: "comfort",
        tier: "free",
        dayOfWeek: 7,
        demoBaseUrl: "https://niko-insurance.ai/",
      }),
    ).toThrow(RangeError);
    expect(() => getDemoFollowUpDueAt(new Date("invalid"))).toThrow(RangeError);
  });
});

describe("retention sequence scheduling", () => {
  it("queues hour-zero welcome and 24-hour optimization after settlement", () => {
    const settledAt = new Date("2026-11-22T12:00:00.000Z");
    const actions = buildOnboardingRetentionSequence("agency-1", settledAt);

    expect(actions.map(({ kind, dueAt }) => [kind, dueAt])).toEqual([
      ["welcome_concierge", "2026-11-22T12:00:00.000Z"],
      ["daily_script_optimization", "2026-11-23T12:00:00.000Z"],
    ]);
    expect(
      actions.every((action) => action.requiresConsent && action.requiresConfiguredDelivery),
    ).toBe(true);
  });

  it("queues the Transfer #10 approved-offer milestone and 48-hour check-in", () => {
    const transferAt = new Date("2026-11-22T12:00:00.000Z");
    const actions = buildTransferMilestoneActions("agency-1", 10, transferAt, 8.3);

    expect(actions.map((action) => action.kind)).toEqual([
      "transfer_10_upgrade",
      "carrier_advance_checkin",
    ]);
    expect(actions[0]?.requiresOfferApproval).toBe(true);
    expect(actions[0]?.conversionRatePercent).toBe(8.3);
    expect(actions[1]?.dueAt).toBe("2026-11-24T12:00:00.000Z");
    expect(buildTransferMilestoneActions("agency-1", 9, transferAt)).toHaveLength(1);
  });

  it("schedules ongoing optimization at 24-hour intervals", () => {
    const first = buildOnboardingRetentionSequence(
      "agency-1",
      new Date("2026-11-22T12:00:00.000Z"),
    )[1]!;

    expect(getNextDailyOptimization(first, new Date(first.dueAt)).dueAt).toBe(
      "2026-11-24T12:00:00.000Z",
    );
    expect(() =>
      getNextDailyOptimization(
        buildTransferMilestoneActions("agency-1", 10, new Date())[0]!,
        new Date(),
      ),
    ).toThrow();
  });
});
