import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgencyWorkspace } from "@/components/agency/AgencyWorkspace";
import { invokeNikoBrain } from "@/lib/niko-brain-client";
import { safeDecode } from "@/lib/utf8-sanitize";
import { runAutonomousHunterCycle } from "../../niko-brain/autopilot/hunter";

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user: { id: "admin-1", email: "nkawindu0729@gmail.com" } },
        error: null,
      }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
    },
    rpc: vi.fn().mockResolvedValue({ data: true, error: null }),
    from: vi.fn(() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
          order: () => ({
            limit: vi.fn().mockResolvedValue({ data: [], error: null }),
          }),
        }),
      }),
      update: () => ({
        eq: vi.fn().mockResolvedValue({ error: null }),
      }),
    })),
  },
}));

vi.mock("@/lib/platform.functions", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/platform.functions")>();
  return {
    ...actual,
    getAgencyDeckData: vi.fn().mockResolvedValue({
      wallet: {
        id: "w-1",
        agency_id: "demo-agency",
        cleared_balance: 500,
        pending_balance: 0,
        free_transfers_total: 10,
        free_transfers_used: 0,
        is_locked: false,
        updated_at: "2026-11-24T00:00:00.000Z",
      },
      lockedQueue: [],
      settlements: [],
      complianceLogs: [],
    }),
  };
});

vi.mock("@/lib/learning.functions", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/learning.functions")>();
  return {
    ...actual,
    getAgencyExtendedSettings: vi.fn().mockResolvedValue({
      legalEntityName: "Apex Life Group LLC",
      einOrLicense: "TX-12345",
      contactEmail: "ops@apexlife.example",
      contactPhone: "+15125550199",
      outboundLines: ["+15125550140"],
      alertChannel: "whatsapp",
      alertChannels: ["whatsapp"],
      alertTarget: "+15125550199",
      autoPayLines: 10,
      autoPayDailyBudget: 500,
      timezoneState: "TX",
      activeLines: 10,
    }),
    saveAgencyExtendedSettings: vi.fn().mockResolvedValue(true),
    summarizeAgencyCalls: vi.fn().mockResolvedValue({
      totalCalls: 0,
      totalTransfers: 0,
      weeklySeries: [],
      objectionClusters: [],
    }),
  };
});

describe("Three Bug Fixes Regression Suite", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("limits live Niko replies to three plain spoken executive sentences", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: "**First sentence.** Second sentence. Third sentence." }],
              },
            },
          ],
        }),
      }),
    );

    const result = await invokeNikoBrain({
      persona: "admin",
      mode: "admin_hermes",
      geminiApiKey: "test-gemini-key",
      messages: [{ role: "user", content: "Give me a short update." }],
    });

    expect(result.reply).toBe("First sentence. Second sentence. Third sentence.");
    expect(result.reply).not.toContain("**");
  });

  it("provides specific non-repeating operational answers, strips leading assistant greeting for Gemini, and supports Hermes teaching", async () => {
    const context =
      'Live Super-Admin telemetry: {"activeAgencies":2,"totalAgencies":3,"clearedFloatUsd":12500,"unreadReplies":4,"pendingSettlements":1,"outreachAccountsCount":6,"prospectsCount":18,"waitlistCount":3,"operationMode":"hyper_aggressive"}';

    const statusRes = await invokeNikoBrain({
      persona: "admin",
      mode: "admin_hermes",
      context,
      messages: [{ role: "user", content: "Summarize fleet performance and revenue float" }],
    });
    expect(statusRes.reply).toContain("2 of 3");
    expect(statusRes.reply).toContain("$12,500");

    const whyRes = await invokeNikoBrain({
      persona: "admin",
      mode: "admin_hermes",
      context,
      messages: [{ role: "user", content: "Why are phone dialers paused right now?" }],
    });
    expect(whyRes.reply).toMatch(/Diagnostic Cause Breakdown/i);
    expect(whyRes.reply).not.toBe(statusRes.reply);

    const outreachRes = await invokeNikoBrain({
      persona: "admin",
      mode: "admin_hermes",
      context,
      messages: [{ role: "user", content: "How is our autonomous outreach hunter performing?" }],
    });
    expect(outreachRes.reply).toContain("18 discovered agency prospect(s)");
    expect(outreachRes.reply).toContain("3 budget-stalled lead(s)");

    // Repeated identical prompt should not emit the exact same string twice
    const repeatWhyRes = await invokeNikoBrain({
      persona: "admin",
      mode: "admin_hermes",
      context,
      messages: [
        { role: "user", content: "Why are phone dialers paused right now?" },
        { role: "assistant", content: whyRes.reply },
        { role: "user", content: "Why are phone dialers paused right now?" },
      ],
    });
    expect(repeatWhyRes.reply).not.toBe(whyRes.reply);

    // When GEMINI_API_KEY is supplied, leading assistant greeting must be stripped so Gemini receives role="user" first
    const sentBodies: Array<{
      contents?: Array<{ role: string; parts: Array<{ text: string }> }>;
    }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
        sentBodies.push(safeDecode(String(init?.body ?? "{}"), { op: "json", fallback: {} }));
        return {
          ok: true,
          json: async () => ({
            candidates: [
              { content: { parts: [{ text: "Live Gemini answer on fleet throttle." }] } },
            ],
          }),
        };
      }),
    );

    const geminiRes = await invokeNikoBrain({
      persona: "admin",
      mode: "admin_hermes",
      geminiApiKey: "test-gemini-key",
      context,
      messages: [
        { role: "assistant", content: "Niko Master Brain online." },
        { role: "user", content: "What is our current line throttle policy?" },
      ],
    });
    expect(geminiRes.reply).toBe("Live Gemini answer on fleet throttle.");
    expect(sentBodies[0]?.contents?.[0]?.role).toBe("user");
    expect(sentBodies[0]?.contents).toHaveLength(1);

    vi.unstubAllGlobals();

    const teachRes = await invokeNikoBrain({
      persona: "admin",
      mode: "admin_hermes",
      context: "Interactive Hermes Teaching Studio",
      messages: [
        {
          role: "user",
          content:
            "When prospect says already renewed with State Farm, pitch the 90-second gap audit.",
        },
      ],
    });
    expect(teachRes.learned_skill).toBeTruthy();
    expect(typeof teachRes.learned_skill).toBe("object");

    const checkoutRes = await invokeNikoBrain({
      persona: "demo",
      mode: "demo_roleplay",
      context: "100 lines demo",
      messages: [{ role: "user", content: "Yes let's activate right now" }],
    });
    expect(checkoutRes.action).toBe("OPEN_CHECKOUT");
    expect(checkoutRes.trigger_checkout).toBe(true);
  });

  it("runs hunter 24/7 digital discovery + Email/Social DM queuing on Sunday while pausing phone calls only", async () => {
    const comfortRes = await runAutonomousHunterCycle({ mode: "comfort" });
    expect(comfortRes.skippedReason).toBe("comfort_mode");
    expect(comfortRes.events).toHaveLength(0);

    const events: string[] = [];
    const noKeyRes = await runAutonomousHunterCycle({
      mode: "hyper_aggressive",
      geminiApiKey: "",
      onFeedEvent: (e) => {
        events.push(e.type);
      },
    });
    expect(noKeyRes.skippedReason).toBe("missing_gemini_key");
    expect(events).toEqual(["window_hold"]);

    // Simulate Sunday to verify digital outreach (Email + LinkedIn/IG/TikTok DMs) runs 24/7 while outbound phone calls pause
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-22T17:00:00.000Z")); // Sunday noon CST

    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify([
                    {
                      agency_name: "Lone Star Life Group",
                      owner_name: "Jordan Hale",
                      email: "jordan@lonestarlife.example",
                      linkedin_url: "",
                      state: "TX",
                      niche: "Term Life",
                      source_url: "",
                    },
                  ]),
                },
              ],
            },
          },
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const sundayRes = await runAutonomousHunterCycle({
      mode: "hyper_aggressive",
      geminiApiKey: "fake-key",
    });
    expect(sundayRes.discovered).toBe(1);
    expect(sundayRes.contacted).toBe(1);
    expect(
      sundayRes.events.some(
        (e) => e.type === "contacted" && Array.isArray(e.channels) && e.channels.includes("gmail"),
      ),
    ).toBe(true);
    expect(
      sundayRes.events.some(
        (e) =>
          e.type === "window_hold" &&
          /Sunday Blackout/i.test(e.message) &&
          /0 phone calls/i.test(e.message),
      ),
    ).toBe(true);
  });

  it("renders Client Closer Deck with streamlined 3-step flow, 5 Client Outbound Voices w/ Preview (excluding Niko Master), and Niko Desk Co-Pilot", async () => {
    render(
      <AgencyWorkspace
        isAdminPreview
        agencyUserId="demo-agency"
        previewAgencyMeta={{
          agency_name: "Apex Life Group",
          agent_name: "Ava",
          agent_voice: "Ava",
          avatar: "sentinel",
          paid: true,
        }}
      />,
    );

    // Step 1: CSV Upload + Auto DNC/TCPA Diagnostic & Niko Desk Co-Pilot neutral voice
    expect(await screen.findByText(/Zero-Touch Intake Pipeline/i)).toBeDefined();
    expect(screen.getByRole("region", { name: /Active Agency Sub-Agent Team/i })).toBeDefined();
    expect(screen.getByRole("heading", { name: /Niko Desk Co-Pilot \(Manager Assistant\)/i })).toBeDefined();
    expect(screen.getByText(/Neutral assistant voice/i)).toBeDefined();
    expect(screen.queryByText(/5 Client Outbound Voices · Primary/i)).toBeNull();
    expect(screen.queryByText(/Carrier SIP Trunk URI/i)).toBeNull();

    // Switch to Step 2: Select 10-1,000 Lines, BYO-SIP, and outbound voices.
    fireEvent.click(screen.getByRole("button", { name: /2\. Select 10–1,000 Lines & Voices/i }));
    expect(screen.queryByText(/Zero-Touch Intake Pipeline/i)).toBeNull();
    expect(screen.queryByText(/Sentinel|Apollo|Aero/i)).toBeNull();
    expect(screen.getByText(/Lines & Capacity/i)).toBeDefined();
    expect(screen.getByText(/Whop Wallet & Volume Tiers/i)).toBeDefined();
    expect(screen.getByText(/5 Client Outbound Voices · Primary/i)).toBeDefined();
    expect(screen.getByText(/Custom Objection & Underwriting Knowledge/i)).toBeDefined();
    expect(screen.getByText(/Carrier SIP Trunk URI/i)).toBeDefined();
    // 5 compliant client voices w/ preview buttons (never Niko Master Baritone)
    for (const voice of ["Ava", "James", "Sophia", "Marcus", "Elena"]) {
      expect(
        screen.getAllByRole("button", { name: `Preview Closer Voice: ${voice}` }).length,
      ).toBeGreaterThanOrEqual(2);
    }
    expect(screen.queryByText(/Niko Master Baritone/i)).toBeNull();

    // Switch to Step 3: Launch Live Transfers
    fireEvent.click(screen.getByRole("button", { name: /3\. Launch Live Transfers/i }));
    expect(screen.queryByText(/Zero-Touch Intake Pipeline/i)).toBeNull();
    expect(screen.queryByText(/5 Client Outbound Voices · Primary/i)).toBeNull();
    expect(screen.getByText(/Autopilot & Compliance Shield/i)).toBeDefined();
    expect(screen.getByText(/Hyper Autopilot Launch/i)).toBeDefined();
    expect(screen.getAllByText(/Live Transfer Feed/i).length).toBeGreaterThan(0);
  });
});
