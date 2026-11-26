import { describe, expect, it } from "vitest";
import {
  buildAutonomousSocialPlan,
  processSocialInboundEvent,
} from "../../niko-brain/autopilot/social";

const SOCIAL_ACCOUNTS = [
  {
    id: "linkedin-1",
    channel: "linkedin" as const,
    identifier: "@niko-linkedin",
    status: "active" as const,
    daily_limit: 25,
    sent_today: 0,
    bounce_rate: 0,
    updated_at: "2026-11-22T00:00:00.000Z",
  },
  {
    id: "instagram-1",
    channel: "instagram" as const,
    identifier: "@niko-instagram",
    status: "active" as const,
    daily_limit: 30,
    sent_today: 0,
    bounce_rate: 0,
    updated_at: "2026-11-22T00:00:00.000Z",
  },
  {
    id: "tiktok-1",
    channel: "tiktok" as const,
    identifier: "@niko-tiktok",
    status: "active" as const,
    daily_limit: 30,
    sent_today: 0,
    bounce_rate: 0,
    updated_at: "2026-11-22T00:00:00.000Z",
  },
  {
    id: "facebook-1",
    channel: "facebook" as const,
    identifier: "@niko-facebook",
    status: "active" as const,
    daily_limit: 30,
    sent_today: 0,
    bounce_rate: 0,
    updated_at: "2026-11-22T00:00:00.000Z",
  },
];

describe("social autopilot planning", () => {
  it("plans invite-linked posts for connected platforms only in aggressive mode", () => {
    const activePlan = buildAutonomousSocialPlan({
      operationMode: "aggressive_scale",
      accounts: SOCIAL_ACCOUNTS,
      baseUrl: "https://niko-insurance.ai",
      dayOfWeek: 0,
    });

    expect(activePlan.dailyPosts.map((post) => post.platform)).toEqual([
      "linkedin",
      "instagram",
      "tiktok",
      "facebook",
    ]);
    expect(activePlan.dailyPosts.every((post) => post.ctaUrl.includes("invite=NIKO2026"))).toBe(
      true,
    );
    expect(
      activePlan.dailyPosts.every((post) => post.caption.includes(post.ctaUrl)),
    ).toBe(true);

    const standby = buildAutonomousSocialPlan({
      operationMode: "comfort",
      accounts: SOCIAL_ACCOUNTS,
      baseUrl: "https://niko-insurance.ai",
      dayOfWeek: 0,
    });
    expect(standby.enabled).toBe(false);
    expect(standby.dailyPosts).toEqual([]);
  });

  it("suppresses social opt-outs and routes pricing and checkout replies", () => {
    const base = {
      platform: "instagram" as const,
      senderHandle: "@agency",
      baseUrl: "https://niko-insurance.ai",
    };

    expect(
      processSocialInboundEvent({ ...base, messageText: "STOP" }),
    ).toMatchObject({
      action: "opt_out_suppressed",
      autoReply: "",
      targetUrl: "",
    });

    const priceReply = processSocialInboundEvent({
      ...base,
      messageText: "Too expensive for us right now",
    });
    expect(priceReply).toMatchObject({
      action: "price_waitlist_day31",
      tagPriceWaitlist: true,
    });

    const readyReply = processSocialInboundEvent({
      ...base,
      messageText: "Ready to start, send checkout link",
    });
    expect(readyReply.action).toBe("route_plans_checkout");
    expect(readyReply.targetUrl).toBe("https://niko-insurance.ai/plans");
  });
});
