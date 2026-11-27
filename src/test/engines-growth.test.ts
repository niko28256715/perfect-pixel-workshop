import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildAutonomousSocialPlan,
  processSocialInboundEvent,
} from "../../niko-brain/autopilot/social";
import {
  assertPublicHttpsProspectUrl,
  buildOutreachSchedule,
  evaluateBehavioralRetargeting,
  normalizeExternalCampaignWebhook,
  parseJinaEnrichedProspect,
  rotateUnlimitedSendingPool,
} from "../../niko-brain/autopilot/outreach";
import {
  buildAdminApprovalUrl,
  getNikoDedicatedPhone,
  getSuperAdminWhatsAppTarget,
  sendSuperAdminApprovalAlert,
} from "@/lib/whatsapp";
import type { OutreachAccountRecord } from "@/lib/niko-platform.types";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
    },
    rpc: vi.fn(),
    from: vi.fn(),
  },
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("separate Niko and Super-Admin WhatsApp destinations", () => {
  it("does not route Super-Admin alerts to Niko's dedicated SIM", () => {
    vi.stubEnv("SUPER_ADMIN_WHATSAPP", "");
    vi.stubEnv("NIKO_ADMIN_WHATSAPP", "");
    vi.stubEnv("NIKO_DEDICATED_PHONE", "+94759700966");

    expect(getSuperAdminWhatsAppTarget()).toBe("+94741520966");
    expect(getNikoDedicatedPhone()).toBe("+94759700966");
  });
});

const SAMPLE_ACCOUNTS: OutreachAccountRecord[] = [
  {
    id: "g-1",
    channel: "gmail",
    identifier: "founders1@niko-outreach.com",
    status: "active",
    daily_limit: 500,
    sent_today: 120,
    bounce_rate: 1.1,
    updated_at: "2026-11-20T00:00:00Z",
  },
  {
    id: "g-2",
    channel: "gmail",
    identifier: "founders2@niko-outreach.com",
    status: "active",
    daily_limit: 500,
    sent_today: 40,
    bounce_rate: 0.8,
    updated_at: "2026-11-20T00:00:00Z",
  },
  {
    id: "g-3",
    channel: "gmail",
    identifier: "paused@niko-outreach.com",
    status: "active",
    daily_limit: 500,
    sent_today: 10,
    bounce_rate: 4.5, // exceeds 3% cap
    updated_at: "2026-11-20T00:00:00Z",
  },
  {
    id: "li-1",
    channel: "linkedin",
    identifier: "@niko-founders",
    status: "active",
    daily_limit: 200,
    sent_today: 30,
    bounce_rate: 0,
    updated_at: "2026-11-20T00:00:00Z",
  },
  {
    id: "ig-1",
    channel: "instagram",
    identifier: "@niko.ai",
    status: "active",
    daily_limit: 150,
    sent_today: 20,
    bounce_rate: 0,
    updated_at: "2026-11-20T00:00:00Z",
  },
  {
    id: "fb-1",
    channel: "facebook",
    identifier: "Niko Insurance Partners",
    status: "active",
    daily_limit: 150,
    sent_today: 10,
    bounce_rate: 0,
    updated_at: "2026-11-20T00:00:00Z",
  },
  {
    id: "tt-1",
    channel: "tiktok",
    identifier: "@nikowinback",
    status: "active",
    daily_limit: 150,
    sent_today: 5,
    bounce_rate: 0,
    updated_at: "2026-11-20T00:00:00Z",
  },
];

describe("Engine A: Unlimited Pool, Social Autopilot & Retargeting", () => {
  it("rotates across unlimited active Gmail inboxes skipping high-bounce inboxes", () => {
    const selected = rotateUnlimitedSendingPool(SAMPLE_ACCOUNTS);
    expect(selected?.identifier).toBe("founders2@niko-outreach.com");
  });

  it("enforces Sunday calling blackout while scaling multi-channel Smartlead/Instantly touches >= 2,500/day", () => {
    const report = buildOutreachSchedule({
      dayOfWeek: 0, // Sunday
      operationMode: "aggressive_scale",
      accounts: SAMPLE_ACCOUNTS,
      externalPools: [
        { provider: "smartlead", accountCount: 40, dailyLimitPerAccount: 60 },
        { provider: "instantly", accountCount: 25, dailyLimitPerAccount: 60 },
      ],
    });

    expect(report.sundayPhoneBlackoutActive).toBe(true);
    expect(report.phoneCallsAllowed).toBe(false);
    expect(report.emailAndSocialBlitzAllowed).toBe(true);
    expect(report.activeEmailInboxes).toBe(2);
    expect(report.activeSocialWorkers).toBe(4);
    expect(report.combinedDailyTouchCapacity).toBe(1650 + 2400 + 1500);
    expect(report.meetsAggressiveScaleTarget).toBe(true);
  });

  it("builds autonomous daily social proof posts in aggressive_scale and keeps standby in comfort", () => {
    const activePlan = buildAutonomousSocialPlan({
      operationMode: "aggressive_scale",
      accounts: SAMPLE_ACCOUNTS,
      baseUrl: "https://niko-insurance.ai",
      dayOfWeek: 0,
    });
    expect(activePlan.enabled).toBe(true);
    expect(activePlan.dailyDmsAllowed).toBe(true);
    expect(activePlan.dailyPosts.map((p) => p.platform)).toEqual([
      "linkedin",
      "instagram",
      "facebook",
      "tiktok",
    ]);
    expect(activePlan.dailyPosts[0]?.ctaUrl).toBe("https://niko-insurance.ai/?invite=NIKO2026");

    const standby = buildAutonomousSocialPlan({
      operationMode: "comfort",
      accounts: SAMPLE_ACCOUNTS,
      baseUrl: "https://niko-insurance.ai",
      dayOfWeek: 2,
    });
    expect(standby.enabled).toBe(false);
    expect(standby.dailyPosts).toHaveLength(0);
  });

  it("routes social triggers DEMO/NIKO/LINES/PRICE, budget objections -> price_waitlist, and ready buyers -> /plans", () => {
    const demoRes = processSocialInboundEvent({
      platform: "instagram",
      senderHandle: "apex_imo",
      messageText: "DEMO",
    });
    expect(demoRes.action).toBe("invite_demo_call");
    expect(demoRes.matchedKeyword).toBe("DEMO");
    expect(demoRes.targetUrl).toContain("invite=NIKO2026");

    const waitlistRes = processSocialInboundEvent({
      platform: "linkedin",
      senderHandle: "small_shop",
      messageText: "Too expensive for us right now, maybe after day 31",
    });
    expect(waitlistRes.action).toBe("price_waitlist_day31");
    expect(waitlistRes.tagPriceWaitlist).toBe(true);

    const readyRes = processSocialInboundEvent({
      platform: "tiktok",
      senderHandle: "scale_fmo",
      messageText: "Ready to start, send checkout link",
    });
    expect(readyRes.action).toBe("route_plans_checkout");
    expect(readyRes.targetUrl).toBe("https://niko-insurance.ai/plans");
  });

  it("queues behavioral retargeting email + LinkedIn after 2 hours without starting the live closer call", () => {
    const now = new Date("2026-11-23T14:00:00.000Z");
    const actions = evaluateBehavioralRetargeting(
      [
        {
          prospectId: "p-stale",
          contactName: "Marcus Vance",
          agencyName: "Vance IMO Group",
          email: "marcus@vanceimo.com",
          linkedinHandle: "in/marcus-vance",
          visitedInviteAt: "2026-11-23T11:30:00.000Z", // 2.5h ago
          demoCallStarted: false,
        },
        {
          prospectId: "p-fresh",
          contactName: "Elena Cruz",
          agencyName: "Cruz Life",
          email: "elena@cruzlife.com",
          openedEmailAt: "2026-11-23T13:15:00.000Z", // 45m ago
          demoCallStarted: false,
        },
        {
          prospectId: "p-started",
          contactName: "Samir Patel",
          agencyName: "Patel Agency",
          email: "samir@patel.com",
          visitedInviteAt: "2026-11-23T10:00:00.000Z",
          demoCallStarted: true,
        },
      ],
      now,
      "https://niko-insurance.ai",
    );

    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({
      prospectId: "p-stale",
      triggerReason: "invite_visit_no_call_2h",
      channels: ["email", "linkedin"],
    });
    expect(actions[0]?.emailBody).toContain("?invite=NIKO2026");
  });

  it("blocks SSRF private/loopback URLs and parses r.jina.ai agency markdown into prospect drafts", () => {
    expect(() => assertPublicHttpsProspectUrl("http://example.com")).toThrow();
    expect(() => assertPublicHttpsProspectUrl("https://127.0.0.1/admin")).toThrow();
    expect(() => assertPublicHttpsProspectUrl("https://169.254.169.254/latest")).toThrow();
    expect(() => assertPublicHttpsProspectUrl("https://localhost:3000")).toThrow();

    const draft = parseJinaEnrichedProspect(
      `# Horizon National IMO | Indexed Universal Life Distributors
Founder: Jordan Blake
Contact: jordan@horizonimo.com · +1 (305) 555-0192
Licensed across FL, TX, GA, and NC focusing on IUL & Final Expense win-back.`,
      "https://horizonimo.com/about",
    );

    expect(draft).toMatchObject({
      agencyName: "Horizon National IMO",
      principalName: "Jordan Blake",
      organizationType: "IMO",
      niche: "Final Expense",
      email: "jordan@horizonimo.com",
      tag: "warm",
    });
    expect(draft.states).toEqual(["FL", "TX", "GA", "NC"]);

    const webhookNorm = normalizeExternalCampaignWebhook({
      provider: "smartlead",
      eventType: "email_opened",
      leadEmail: "CEO@ApexLife.com",
      replyText: "Too expensive right now, budget is tight",
    });
    expect(webhookNorm.leadEmail).toBe("ceo@apexlife.com");
    expect(webhookNorm.routeToPriceWaitlist).toBe(true);
    expect(webhookNorm.retargetingCandidate).toBe(true);
  });
});

describe("Engine C & D: Lemon Squeezy URLs, Super-Admin WhatsApp & PII Masking", () => {
  it("builds Lemon Squeezy checkout URLs with pre-filled tenant metadata", async () => {
    const { buildLemonSqueezyCheckoutUrl } = await import("@/routes/plans");
    const checkout = buildLemonSqueezyCheckoutUrl({
      checkoutBaseUrl: "https://niko.lemonsqueezy.com/buy/abc123",
      tenantId: "tenant-uuid-99",
      email: "founder@apeximo.com",
      agencyName: "Apex IMO",
      ownerName: "David Kim",
      paymentType: "setup",
      successUrl: "https://niko.example/plans?payment=received",
    });

    expect(checkout).not.toBeNull();
    const parsed = new URL(checkout!);
    expect(parsed.searchParams.get("checkout[email]")).toBe("founder@apeximo.com");
    expect(parsed.searchParams.get("checkout[custom][tenant_id]")).toBe("tenant-uuid-99");
    expect(parsed.searchParams.get("checkout[custom][agency_name]")).toBe("Apex IMO");
    expect(parsed.searchParams.get("checkout[custom][payment_type]")).toBe("setup");
    expect(parsed.searchParams.get("checkout[success_url]")).toBe(
      "https://niko.example/plans?payment=received",
    );
    expect(
      buildLemonSqueezyCheckoutUrl({
        checkoutBaseUrl: "http://insecure.example.com/buy",
        tenantId: "t1",
      }),
    ).toBeNull();
  });

  it("prefers SUPER_ADMIN_WHATSAPP and dispatches 1-click /admin?tab=approvals alerts", async () => {
    vi.stubEnv("SUPER_ADMIN_WHATSAPP", "+94771234567");
    vi.stubEnv("NIKO_ADMIN_WHATSAPP", "+14155550199");
    vi.stubEnv("TWILIO_ACCOUNT_SID", "AC_TEST");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "TOK_TEST");
    vi.stubEnv("TWILIO_WHATSAPP_NUMBER", "+14155550100");
    vi.stubEnv("PUBLIC_SITE_URL", "https://niko-insurance.ai");

    expect(getSuperAdminWhatsAppTarget()).toBe("+94771234567");
    expect(buildAdminApprovalUrl()).toBe("https://niko-insurance.ai/admin?tab=approvals");

    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    const res = await sendSuperAdminApprovalAlert({
      agencyName: "Apex IMO",
      amountUsd: 22_000,
      paymentReference: "LS-ORD-8821",
      railLabel: "Lemon Squeezy ($22k Daily Block)",
    });

    expect(res.success).toBe(true);
    expect(res.alertPreview).toContain("Apex IMO");
    expect(res.alertPreview).toContain("$22,000 USD");
    expect(res.alertPreview).toContain("LS-ORD-8821");
    expect(res.alertPreview).toContain("https://niko-insurance.ai/admin?tab=approvals");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("masks locked buyer names cleanly as J*** D*** prior to prepaid settlement", async () => {
    const { maskPersonName } = await import("@/components/agency/AgencyWorkspace");
    expect(maskPersonName("John Doe")).toBe("J*** D***");
    expect(maskPersonName("sarah connor smith")).toBe("S*** C***");
    expect(maskPersonName("Madonna")).toBe("M***");
    expect(maskPersonName("")).toBe("J*** D***");
  });
});
