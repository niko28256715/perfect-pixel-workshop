import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildSevenDayRetryPlan,
  computeFleetEngineSnapshot,
  evaluateSecondChanceRecovery,
  generateCloserWhisperBrief,
} from "@/lib/niko-engine";
import { SUPER_ADMIN_EMAILS } from "@/lib/admin-identity";
import { assertTenantOwnership, canAccessTenantRow, RLS_POLICY_MANIFEST } from "@/lib/tenant-rls";
import { syncNightlyFlywheelScripts } from "../../niko-brain/cron/flywheel-sync";
import { buildAcquisitionCycle } from "../../niko-brain/autopilot/acquisition";
import {
  buildOutreachSchedule,
  evaluateBehavioralRetargeting,
} from "../../niko-brain/autopilot/outreach";
import { buildAutonomousSocialPlan } from "../../niko-brain/autopilot/social";
import { buildSecondChanceRecoveryAction } from "../../niko-brain/autopilot/retention";
import type { OutreachAccountRecord } from "@/lib/niko-platform.types";

const mockInvoke = vi.fn();
const mockAdminUpdateAutopilotSettings = vi.fn();
const mockAdminRunNightlyFlywheelSync = vi.fn();
const mockDemoRoleplayTurn = vi.fn();

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({
      to,
      children,
      ...rest
    }: {
      to: string;
      children: unknown;
      [key: string]: unknown;
    }) => (
      <a href={to} {...rest}>
        {children as never}
      </a>
    ),
  };
});

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
    },
    functions: {
      invoke: (...args: unknown[]) => mockInvoke(...args),
    },
    rpc: vi.fn(),
    from: vi.fn(),
  },
}));

vi.mock("@/lib/learning.functions", () => ({
  adminTablePreview: vi.fn().mockResolvedValue({ rows: [], count: 0 }),
  demoHotDeal: vi.fn().mockResolvedValue({
    prospectSummary: "Term Life 100-line agency",
    winBackAngle: "Aged CSV recovery",
    suggestedPlan: "$2,500 Month-1",
    estimatedMonthlyTransfers: 480,
    estimatedCommissionLiftUsd: 45000,
    recommendedNextStep: "Checkout $2,500",
  }),
  demoRoleplayTurn: (...args: unknown[]) => mockDemoRoleplayTurn(...args),
  saveDemoCall: vi.fn().mockResolvedValue({ callId: "demo-123" }),
}));

vi.mock("@/lib/platform.functions", () => ({
  adminEmergencyStopAllTrunks: vi.fn(),
  adminFetchJinaResearch: vi.fn(),
  adminFleetAction: vi.fn(),
  adminIngestWinningScript: vi.fn(),
  adminOutreachAction: vi.fn(),
  adminResumeAllTrunks: vi.fn(),
  adminReviewScriptProposal: vi.fn(),
  adminRunNightlyFlywheelSync: (...args: unknown[]) => mockAdminRunNightlyFlywheelSync(...args),
  adminSaveLearnedSkill: vi.fn(),
  adminSaveTrainingMemory: vi.fn(),
  adminToggleDidStatus: vi.fn(),
  adminUpdateAutopilotSettings: (...args: unknown[]) => mockAdminUpdateAutopilotSettings(...args),
  hermesAdminChat: vi.fn(),
  notifySetupPaymentSubmitted: vi.fn().mockResolvedValue({ ok: true }),
  processFundsSettlement: vi.fn(),
  speakMasterNikoVoice: vi.fn(),
}));

beforeEach(() => {
  mockInvoke.mockReset();
  mockAdminUpdateAutopilotSettings.mockReset();
  mockAdminRunNightlyFlywheelSync.mockReset();
  mockDemoRoleplayTurn.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("1. Lemon Squeezy Webhook & Mid-Call Checkout Integration", () => {
  it("wires /api/public/lemonsqueezy-webhook POST handler and aligns Sentinel/Ava provisioning", () => {
    const routeSrc = readFileSync(
      resolve(process.cwd(), "src/routes/api/public/lemonsqueezy-webhook.ts"),
      "utf-8",
    );
    expect(routeSrc).toContain('createFileRoute("/api/public/lemonsqueezy-webhook")');
    expect(routeSrc).toContain("POST:");
    expect(routeSrc).toContain("LEMONSQUEEZY_WEBHOOK_SECRET");
    expect(routeSrc).toContain("LEMONSQUEEZY_STORE_ID");
    expect(routeSrc).toContain("LEMONSQUEEZY_SETUP_VARIANT_ID");
    expect(routeSrc).toContain("LEMONSQUEEZY_WALLET_VARIANT_ID");
    expect(routeSrc).toContain("isValidElevateSignature");
    expect(routeSrc).toContain("validatePaidOrder");
    expect(routeSrc).toContain("apply_verified_payment");

    const migrationSql = readFileSync(
      resolve(
        process.cwd(),
        "drizzle/migrations/0001_launch_identity_quota_and_payment_guards.sql",
      ),
      "utf-8",
    );
    expect(migrationSql).toContain("niko_wallets_v1");
    expect(migrationSql).toContain("avatar='sentinel'");
    expect(migrationSql).toContain("agent_voice='Ava'");
    expect(migrationSql).toContain("caller_voices=ARRAY['ava']");
    expect(migrationSql).toContain("free_quota=10");
  });

  it("parses action='OPEN_CHECKOUT' from invokeNikoBrain direct Gemini response", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: "Let's activate your 100-line Enterprise launch now. Opening your checkout portal. OPEN_CHECKOUT",
                },
              ],
            },
          },
        ],
      }),
    } as any);
    vi.stubGlobal("fetch", fetchMock);

    const { invokeNikoBrain } = await import("@/lib/niko-brain-client");
    const res = await invokeNikoBrain({
      persona: "demo",
      mode: "demo_roleplay",
      geminiApiKey: "test-gemini-key",
      context: "100 lines -> 480 daily transfers",
      messages: [{ role: "user", content: "That math makes sense, let's get started." }],
    });

    expect(res.action).toBe("OPEN_CHECKOUT");
    expect(res.trigger_checkout).toBe(true);
  });

  it("auto-opens the $2,500 Lemon Squeezy Checkout Modal mid-call when invokeNikoBrain returns action=OPEN_CHECKOUT", async () => {
    const mockInvokeNikoBrain = vi
      .fn()
      .mockResolvedValueOnce({
        reply: "Welcome! Let's run your agency transfer math.",
        action: null,
        trigger_checkout: false,
      })
      .mockResolvedValueOnce({
        reply: "Opening your $2,500 Month-1 checkout now with 10 free qualified transfers.",
        action: "OPEN_CHECKOUT",
        trigger_checkout: true,
      });
    vi.doMock("@/lib/niko-brain-client", () => ({
      invokeNikoBrain: (...args: unknown[]) => mockInvokeNikoBrain(...args),
      speakNikoVoice: (_text: string, _mode: string, cb?: () => void) => cb?.(),
    }));

    const { DemoCallCard } = await import("@/components/landing/DemoCallCard");
    render(<DemoCallCard />);

    fireEvent.change(screen.getByLabelText(/Your Name/i), {
      target: { value: "David Kim" },
    });
    fireEvent.change(screen.getByLabelText(/Agency Name/i), {
      target: { value: "Summit Life Group" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Start 3–5 Min Closer Call with Niko/i }));

    const input = await screen.findByLabelText(/Type prospect response/i);
    await screen.findByText(/Welcome! Let's run your agency transfer math/i);
    await waitFor(() => expect((input as HTMLInputElement).disabled).toBe(false));
    fireEvent.change(input, {
      target: { value: "Yes I agree, let's move forward with the $2,500 launch" },
    });
    fireEvent.keyDown(input, { key: "Enter", code: "Enter" });

    expect(await screen.findByText(/\$2,500 Enterprise Launch · Instant Checkout/i)).toBeDefined();
  });

  it("updates the modeled commission recovery as lead volume changes", async () => {
    const { DemoCallCard } = await import("@/components/landing/DemoCallCard");
    render(<DemoCallCard />);

    expect(screen.getByText("$16,800 / month")).toBeDefined();
    fireEvent.change(screen.getByLabelText(/Monthly Aged Lead Volume/i), {
      target: { value: "2,000" },
    });
    expect(screen.getByText("$33,600 / month")).toBeDefined();
  });
});

describe("2. Strict Tenant RLS & Ownership Isolation", () => {
  it("isolates tenant rows strictly by ownerId while allowing verified Super-Admin only", () => {
    expect(
      canAccessTenantRow({
        ownerId: "tenant-a",
        actorUserId: "tenant-a",
        actorEmail: "owner@agencya.com",
        hasAdminRole: false,
      }),
    ).toBe(true);

    expect(
      canAccessTenantRow({
        ownerId: "tenant-a",
        actorUserId: "tenant-b",
        actorEmail: "attacker@agencyb.com",
        hasAdminRole: false,
      }),
    ).toBe(false);

    // Spoofing either admin email without DB has_role fails closed
    for (const adminEmail of SUPER_ADMIN_EMAILS) {
      expect(
        canAccessTenantRow({
          ownerId: "tenant-a",
          actorUserId: "spoof-id",
          actorEmail: adminEmail,
          hasAdminRole: false,
        }),
      ).toBe(false);

      // Verified Super-Admin has cross-tenant read/write access
      expect(
        canAccessTenantRow({
          ownerId: "tenant-a",
          actorUserId: "b66d6f49-339d-47b4-b111-7d5ac019c62b",
          actorEmail: adminEmail,
          hasAdminRole: true,
        }),
      ).toBe(true);
    }

    expect(() =>
      assertTenantOwnership({
        ownerId: "tenant-a",
        actorUserId: "tenant-b",
        actorEmail: "other@agency.com",
        hasAdminRole: false,
        resourceName: "hot_transfers",
      }),
    ).toThrow(/403 Tenant Isolation Violation/i);

    expect(RLS_POLICY_MANIFEST.map((r) => r.table)).toEqual(
      expect.arrayContaining([
        "agency_profiles",
        "agency_leads",
        "hot_transfers",
        "agency_feedback",
        "founder_waitlist",
        "sip_needed_waitlist",
        "app_settings",
      ]),
    );
  });
});

describe("3. Client Result Maximization Engine", () => {
  it("generates a <=3s Closer Whisper Brief with Name, State, Product, Objection & >20s bridge gate", () => {
    const whisper = generateCloserWhisperBrief({
      prospectName: "Martha Reynolds",
      state: "tx",
      ageOrProduct: "Age 62 Final Expense",
      primaryObjectionOvercome: "already have existing savings plan",
      closerTalkSeconds: 26,
    });

    expect(whisper.estimatedSeconds).toBeLessThanOrEqual(3);
    expect(whisper.wordCount).toBeLessThanOrEqual(14);
    expect(whisper.readyForBridge).toBe(true);
    expect(whisper.text).toContain("Martha Reynolds");
    expect(whisper.text).toContain("TX");
    expect(whisper.text).toContain("Final Expense");
    expect(whisper.text).toContain("Age 62");
    expect(whisper.text).toContain("overcame");
    // NAIC 570 sanitizes 'savings plan' automatically
    expect(whisper.text.toLowerCase()).not.toContain("savings plan");
  });

  it("schedules 5 staggered retry waves across 7 days with 50/day DID cap and zero Sunday calls", () => {
    const startFriday = new Date("2026-11-20T14:00:00.000Z"); // Friday; +2d would hit Sunday
    const plan = buildSevenDayRetryPlan({
      leadId: "lead-901",
      state: "TX",
      startDate: startFriday,
      localDids: [
        { id: "d1", did_number: "+12145550101", state: "TX", calls_today: 49, status: "healthy" },
        { id: "d2", did_number: "+15125550102", state: "TX", calls_today: 12, status: "healthy" },
        { id: "d3", did_number: "+13055550103", state: "FL", calls_today: 50, status: "healthy" },
        {
          id: "d4",
          did_number: "+13055550104",
          state: "FL",
          calls_today: 10,
          status: "quarantined",
        },
      ],
    });

    expect(plan.suppressedByOptOut).toBe(false);
    expect(plan.sundayBlackoutEnforced).toBe(true);
    expect(plan.waves).toHaveLength(5);
    for (const wave of plan.waves) {
      const localTime = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Chicago",
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(new Date(wave.scheduledForIso));
      const [weekday, time = ""] = localTime.split(" ");
      const [hour, minute] = time.split(":").map(Number);
      expect(weekday).not.toBe("Sun");
      expect(hour).toBeGreaterThanOrEqual(8);
      expect(hour).toBeLessThan(20);
      expect(minute).toBe(15);
      expect(wave.didNumber).not.toBe("+13055550103"); // 50/day capped DID skipped
      expect(wave.didNumber).not.toBe("+13055550104"); // Quarantined DID skipped
    }
  });

  it("keeps every retry wave inside its exact local-hour target across daylight saving time", () => {
    const plan = buildSevenDayRetryPlan({
      leadId: "lead-dst",
      state: "TX",
      startDate: new Date("2026-03-06T15:00:00.000Z"),
      localDids: [
        {
          id: "dst-did",
          did_number: "+12145550101",
          state: "TX",
          calls_today: 0,
          status: "healthy",
        },
      ],
    });
    const scheduledHours = plan.waves.map((wave) =>
      Number(
        new Intl.DateTimeFormat("en-US", {
          timeZone: "America/Chicago",
          hour: "2-digit",
          hourCycle: "h23",
        })
          .format(new Date(wave.scheduledForIso))
          .replace(/\D/g, ""),
      ),
    );
    expect(scheduledHours).toEqual([9, 13, 17, 10, 18]);
  });

  it("handles 48h Second-Chance Recovery SMS/WhatsApp & classifies 3 signals (Hot Re-Engage / Nurture / DNC)", () => {
    const before48 = evaluateSecondChanceRecovery({
      transferId: "tx-1",
      prospectName: "John Carter",
      prospectPhone: "+15125550190",
      hoursSinceMissedCallback: 24,
    });
    expect(before48.eligibleAt48Hours).toBe(false);

    const hot = evaluateSecondChanceRecovery({
      transferId: "tx-1",
      prospectName: "John Carter",
      prospectPhone: "+15125550190",
      hoursSinceMissedCallback: 48,
      inboundReply: "Yes please call me today around 2pm",
    });
    expect(hot.eligibleAt48Hours).toBe(true);
    expect(hot.signal).toBe("Hot Re-Engage");
    expect(hot.nextAction).toBe("requeue_closer_bridge");

    const nurture = evaluateSecondChanceRecovery({
      transferId: "tx-2",
      prospectName: "Lisa Gomez",
      prospectPhone: "+15125550191",
      hoursSinceMissedCallback: 52,
      inboundReply: "Busy this week, check back next month",
    });
    expect(nurture.signal).toBe("Nurture");
    expect(nurture.nextAction).toBe("schedule_nurture_drip");

    const dnc = evaluateSecondChanceRecovery({
      transferId: "tx-3",
      prospectName: "Mark Lee",
      prospectPhone: "+15125550192",
      hoursSinceMissedCallback: 49,
      inboundReply: "Stop calling and remove me immediately",
    });
    expect(dnc.signal).toBe("DNC");
    expect(dnc.nextAction).toBe("permanent_dnc_suppress");
    expect(dnc.smsBody).toBe("");
    expect(dnc.whatsappBody).toBe("");

    const retentionItem = buildSecondChanceRecoveryAction({
      agencyId: "agency-1",
      missedAt: new Date("2026-11-20T12:00:00.000Z"),
      recoverySignal: hot.signal,
    });
    expect(retentionItem.kind).toBe("second_chance_recovery_48h");
    expect(retentionItem.dueAt).toBe("2026-11-22T12:00:00.000Z");
  });

  it("syncs Nightly Flywheel anonymized objection handlers across active client sub-agents excluding Niko", () => {
    const report = syncNightlyFlywheelScripts({
      winningScripts: [
        {
          id: "ws-1",
          niche: "Final Expense",
          anonymizedTranscript:
            "Mr. Robert Miller (robert@test.com, 512-555-0199) liked guaranteed savings plan comparison.",
          createdAt: "2026-11-22T20:00:00.000Z",
        },
      ],
      objectionRebuttals:
        'When prospect says "already covered", pitch a 90-second beneficiary gap audit.',
      versionedSkills: [
        {
          id: "sk-1",
          version: 2,
          title: "Carrier Overlap Check",
          category: "rebuttal",
          markdownContent: "Verify existing carrier and confirm secondary mortgage gap.",
          createdAt: "2026-11-22T18:00:00.000Z",
        },
      ],
    });

    expect(report.excludedVoices).toContain("niko");
    expect(report.agentUpdates.map((u) => u.voiceId)).toEqual([
      "ava",
      "james",
      "sophia",
      "marcus",
      "elena",
    ]);
    expect(report.totalHandlersExtracted).toBeGreaterThanOrEqual(3);
    const joined = report.agentUpdates[0]!.objectionHandlers.join("\n");
    expect(joined).not.toContain("robert@test.com");
    expect(joined).not.toContain("512-555-0199");
    expect(joined).toContain("guaranteed death benefit"); // NAIC 570 scrubbed
  });
});

describe("4. HYPER-AGGRESSIVE Acquisition Mode", () => {
  const ACCOUNTS: OutreachAccountRecord[] = [
    {
      id: "g-1",
      channel: "gmail",
      identifier: "exec1@niko.ai",
      sent_today: 50,
      daily_limit: 1000,
      bounce_rate: 0.5,
      status: "active",
      updated_at: "2026-11-23T00:00:00Z",
    },
    {
      id: "li-1",
      channel: "linkedin",
      identifier: "@niko-li",
      sent_today: 10,
      daily_limit: 500,
      bounce_rate: 0,
      status: "active",
      updated_at: "2026-11-23T00:00:00Z",
    },
    {
      id: "ig-1",
      channel: "instagram",
      identifier: "@niko.ig",
      sent_today: 10,
      daily_limit: 500,
      bounce_rate: 0,
      status: "active",
      updated_at: "2026-11-23T00:00:00Z",
    },
  ];

  it("activates 30-min multi-touch Email -> LinkedIn DM -> Social DM retargeting while enforcing Sunday blackout", () => {
    const cycle = buildAcquisitionCycle({
      operationMode: "hyper_aggressive",
      tier: "paid",
      dayOfWeek: 0, // Sunday
      demoBaseUrl: "https://niko-insurance.ai",
    });
    expect(cycle.targetProspects).toBe(250);
    expect(cycle.retargetingWindowMinutes).toBe(30);
    expect(cycle.outboundCallsAllowed).toBe(false);

    const schedule = buildOutreachSchedule({
      dayOfWeek: 0,
      operationMode: "hyper_aggressive",
      accounts: ACCOUNTS,
      externalPools: [{ provider: "smartlead", accountCount: 40, dailyLimitPerAccount: 60 }],
    });
    expect(schedule.concurrencyMultiplier).toBe(2.5);
    expect(schedule.callingHoursLocal).toBe("08:00-20:00");
    expect(schedule.phoneCallsAllowed).toBe(false);
    expect(schedule.sundayPhoneBlackoutActive).toBe(true);
    expect(schedule.retargetingDelayMinutes).toBe(30);

    const socialPlan = buildAutonomousSocialPlan({
      operationMode: "hyper_aggressive",
      accounts: ACCOUNTS,
      baseUrl: "https://niko-insurance.ai",
      dayOfWeek: 0,
    });
    expect(socialPlan.enabled).toBe(true);
    expect(socialPlan.dailyDmsAllowed).toBe(true);

    const now = new Date("2026-11-23T14:00:00.000Z");
    const retargets = evaluateBehavioralRetargeting(
      [
        {
          prospectId: "p-35m",
          contactName: "Claire Adams",
          agencyName: "Adams IMO",
          email: "claire@adamsimo.com",
          linkedinHandle: "in/claire-adams",
          socialHandle: "@claire.insurance",
          visitedInviteAt: "2026-11-23T13:25:00.000Z", // 35 minutes ago -> fires in HYPER-AGGRESSIVE
          demoCallStarted: false,
        },
        {
          prospectId: "p-10m",
          contactName: "Too Fresh",
          agencyName: "Fresh Agency",
          email: "fresh@agency.com",
          openedEmailAt: "2026-11-23T13:50:00.000Z", // 10 minutes ago -> not yet 30m
          demoCallStarted: false,
        },
      ],
      now,
      "https://niko-insurance.ai",
      { operationMode: "hyper_aggressive" },
    );

    expect(retargets).toHaveLength(1);
    expect(retargets[0]).toMatchObject({
      prospectId: "p-35m",
      triggerReason: "invite_visit_no_call_30m",
      channels: ["email", "linkedin", "social_dm"],
    });
    expect(retargets[0]?.sequenceSteps).toEqual([
      "Email (0m)",
      "LinkedIn DM (+10m)",
      "Social Comment/DM (+20m)",
    ]);
  });

  it("renders HYPER-AGGRESSIVE toggle in OutreachEngineHub and updates engine snapshot cleanly", async () => {
    const snap = computeFleetEngineSnapshot({
      fleet: [
        {
          activeLines: 100,
          auto_calling: true,
          dialerStatus: "active",
          transfers: 5,
          paid: true,
          wallet: { cleared_balance: 5000, is_locked: false, free_transfers_used: 5 },
        },
      ],
      outreach: ACCOUNTS,
      operationMode: "hyper_aggressive",
    });
    expect(snap.scaleModeLabel).toContain("HYPER-AGGRESSIVE");
    expect(snap.outreachDailyCapacity).toBe(5000);

    const { OutreachEngineHub } = await import("@/components/admin/SuperAdminHubs");
    const onPatch = vi.fn();
    mockAdminUpdateAutopilotSettings.mockResolvedValue({
      operationMode: "hyper_aggressive",
    });

    const mockData = {
      fleet: [],
      proposals: [],
      settlements: [],
      outreach: ACCOUNTS,
      channelReplies: [],
      prospects: [],
      priceWaitlist: [],
      complianceLogs: [],
      dids: [],
      hourlyReports: [],
      autopilotSettings: {
        operationMode: "aggressive_scale" as const,
        paymentRail: "elevate_ach" as const,
        entityReadiness: {
          stripeAtlasDelawareLlc: false,
          simpleBooksSlTin: false,
          mercuryUsBank: false,
          slUsdBfca: false,
        },
      },
      acquisitionCycle: buildAcquisitionCycle({
        operationMode: "aggressive_scale",
        tier: "paid",
        dayOfWeek: 1,
        demoBaseUrl: "https://niko-insurance.ai",
      }),
      autonomousSocialPlan: buildAutonomousSocialPlan({
        operationMode: "aggressive_scale",
        accounts: ACCOUNTS,
        baseUrl: "https://niko-insurance.ai",
        dayOfWeek: 1,
      }),
      outreachSchedule: buildOutreachSchedule({
        dayOfWeek: 1,
        operationMode: "aggressive_scale",
        accounts: ACCOUNTS,
      }),
      retentionActions: [],
      trainingMemory: {
        customPlaybooks: "Playbook",
        objectionRebuttals: "Rebuttals",
        carrierRoiMath: "ROI",
        underwritingRules: "NAIC 570",
        systemRulesPrompt: "Rules",
        mainAgentCanReadReplies: true,
        winningScripts: [],
        updatedAt: "2026-11-23T00:00:00Z",
      },
      outreachTargetSignupsPerDay: 50,
      elevateInstructions: {
        bankName: "Elevate",
        routingNumber: "123",
        accountNumber: "456",
        accountTitle: "Niko",
      },
      nationalWindow: {
        anyOpen: true,
        isSunday: false,
        activeStates: ["TX"],
        closedStates: [],
        zoneStatuses: [],
        summaryText: "Open",
      },
      limits: {
        gmailDailyLimit: 20,
        linkedinDailyLimit: 25,
        instagramDailyLimit: 30,
        facebookDailyLimit: 30,
        tiktokDailyLimit: 30,
        minDidReputation: 70,
        callsPerDidDaily: 50,
      },
    };

    render(
      <OutreachEngineHub
        data={mockData as never}
        onReload={vi.fn().mockResolvedValue(undefined)}
        onOptimisticDeckPatch={onPatch}
      />,
    );

    const hyperBtn = screen.getByRole("button", { name: /HYPER-AGGRESSIVE/i });
    fireEvent.click(hyperBtn);

    await waitFor(() => {
      expect(mockAdminUpdateAutopilotSettings).toHaveBeenCalledWith({
        data: { kind: "set_mode", operationMode: "hyper_aggressive" },
      });
    });
  });
});
