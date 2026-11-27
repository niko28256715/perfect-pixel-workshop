import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import {
  AgentTrainingStudioHub,
  FleetOperationsHub,
  MasterAgentCommandConsole,
  OutreachEngineHub,
  inferMutationProposalFromText,
  type CommandDeckDataset,
} from "@/components/admin/SuperAdminHubs";
import { AgencyWorkspace } from "@/components/agency/AgencyWorkspace";
import { computeFleetEngineSnapshot } from "@/lib/niko-engine";

const mockGetUser = vi.fn();
const mockRpc = vi.fn();
const mockFrom = vi.fn();

describe("explicit mutation command trigger", () => {
  it("only stages chat proposals when a directive starts with mutation: or code_edit:", () => {
    expect(inferMutationProposalFromText("Please update the homepage copy")).toBeNull();
    expect(inferMutationProposalFromText("mutation: change the pricing tier label")?.after).toBe(
      "change the pricing tier label",
    );
    expect(inferMutationProposalFromText("code_edit: update the dashboard component")?.scope).toBe(
      "structural_code",
    );
    expect(inferMutationProposalFromText("Please run mutation: update pricing")).toBeNull();
  });
});

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

vi.mock("@tanstack/react-router", async (importActual) => {
  const actual = await importActual<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({
      children,
      to,
      ...rest
    }: {
      children: React.ReactNode;
      to: string;
      [key: string]: unknown;
    }) => (
      <a href={to} {...rest}>
        {children}
      </a>
    ),
  };
});

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: (...args: unknown[]) => mockGetUser(...args),
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
    },
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: (...args: unknown[]) => mockFrom(...args),
  },
}));

const mockInvokeNikoBrain = vi.fn();
const mockSpeakNikoVoice = vi.fn((text: string, mode: string, cb?: () => void) => {
  if (typeof window !== "undefined" && window.speechSynthesis && mode === "admin_hermes") {
    const U = (globalThis as any).SpeechSynthesisUtterance;
    if (typeof U === "function") {
      const u = new U(text);
      u.pitch = 0.82;
      u.rate = 0.94;
      window.speechSynthesis.speak(u);
      if (typeof cb === "function") cb();
      return;
    }
  }
  if (typeof cb === "function") cb();
});
vi.mock("@/lib/niko-brain-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/niko-brain-client")>();
  return {
    ...actual,
    invokeNikoBrain: (...args: unknown[]) => mockInvokeNikoBrain(...args),
    speakNikoVoice: (text: string, mode: string, cb?: () => void) =>
      mockSpeakNikoVoice(text, mode, cb),
  };
});

vi.mock("@/lib/learning.functions", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/learning.functions")>();
  return {
    ...actual,
    adminTablePreview: vi.fn().mockResolvedValue({
      table: "agency_profiles",
      rows: [],
      count: 0,
    }),
    getAgencyExtendedSettings: vi.fn().mockResolvedValue({
      legalEntityName: "Vanguard Risk Group",
      einOrLicense: "TX-12345",
      contactEmail: "ops@vanguard.test",
      contactPhone: "+15551234567",
      outboundLines: [],
      alertChannel: "whatsapp",
      alertChannels: ["whatsapp"],
      alertTarget: "",
      autoPayLines: 10,
      autoPayDailyBudget: 250,
      timezoneState: "TX",
      activeLines: 10,
      customLinesRequested: false,
      day31Plan: "basic",
    }),
    listInboundDemoQueue: vi.fn().mockResolvedValue({
      waitlist: [],
      demoCalls: [],
      transcripts: [],
    }),
  };
});

const mockAdminSaveLearnedSkill = vi.fn();
const mockAdminFleetAction = vi.fn();
const mockAdminUpdateAutopilotSettings = vi.fn();

vi.mock("@/lib/platform.functions", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/platform.functions")>();
  return {
    ...actual,
    getAgencyDeckData: vi.fn().mockResolvedValue({
      wallet: {
        id: "w-1",
        agency_id: "ag-unpaid",
        cleared_balance: 0,
        pending_balance: 0,
        free_transfers_total: 10,
        free_transfers_used: 2,
        is_locked: false,
        updated_at: "2026-11-23T12:00:00.000Z",
      },
      lockedQueue: [],
      leads: [],
      transfers: [],
      cleanUploadedLeadsCount: 0,
      complianceLogs: [],
      settlements: [],
      winningScripts: [],
      retentionActions: [],
    }),
    hermesAdminChat: vi.fn().mockResolvedValue({
      actionsExecuted: [],
      telemetry: { activeAgencies: 1 },
    }),
    speakMasterNikoVoice: vi.fn().mockResolvedValue({ audio: null }),
    adminSaveLearnedSkill: (...args: unknown[]) => mockAdminSaveLearnedSkill(...args),
    adminFleetAction: (...args: unknown[]) => mockAdminFleetAction(...args),
    adminUpdateAutopilotSettings: (...args: unknown[]) => mockAdminUpdateAutopilotSettings(...args),
  };
});

function createSampleDeckData(): CommandDeckDataset {
  return {
    fleet: [
      {
        user_id: "ag-1",
        agency_name: "Apex Life Partners",
        plan: "enterprise",
        paid: true,
        auto_pay: true,
        calls_made: 600,
        transfers: 18,
        free_quota: 10,
        auto_calling: true,
        agent_voice: "ava",
        niche: "Term Life",
        states: ["TX", "FL"],
        sip_trunk: "sip.telnyx.com",
        updated_at: "2026-11-23T12:00:00.000Z",
        activeLines: 100,
        dailyCap: 6000,
        wallet: {
          id: "w-1",
          agency_id: "ag-1",
          cleared_balance: 4750,
          pending_balance: 0,
          free_transfers_total: 10,
          free_transfers_used: 10,
          is_locked: false,
          subscription_renews_at: "2026-12-23T12:00:00.000Z",
          updated_at: "2026-11-23T12:00:00.000Z",
        },
        lockedLeadsCount: 0,
        archived: false,
        dialerStatus: "active",
      },
      {
        user_id: "ag-2",
        agency_name: "Vanguard Risk Group",
        plan: "founder",
        paid: false,
        auto_pay: false,
        calls_made: 120,
        transfers: 10,
        free_quota: 10,
        auto_calling: false,
        agent_voice: "james",
        niche: "Final Expense",
        states: ["GA"],
        sip_trunk: null,
        updated_at: "2026-11-23T12:00:00.000Z",
        activeLines: 10,
        dailyCap: 600,
        wallet: {
          id: "w-2",
          agency_id: "ag-2",
          cleared_balance: 0,
          pending_balance: 0,
          free_transfers_total: 10,
          free_transfers_used: 10,
          is_locked: true,
          updated_at: "2026-11-23T12:00:00.000Z",
        },
        lockedLeadsCount: 3,
        archived: false,
        dialerStatus: "locked",
      },
    ],
    proposals: [],
    settlements: [],
    outreach: [
      {
        id: "out-1",
        channel: "gmail",
        identifier: "ops1@niko.ai",
        sent_today: 10,
        daily_limit: 20,
        bounce_rate: 0.2,
        status: "active",
        updated_at: "2026-11-23T12:00:00.000Z",
      },
      {
        id: "out-li-1",
        channel: "linkedin",
        identifier: "Niko Executive Seat",
        sent_today: 15,
        daily_limit: 25,
        bounce_rate: 0,
        status: "active",
        updated_at: "2026-11-23T12:00:00.000Z",
      },
    ],
    channelReplies: [],
    prospects: [],
    priceWaitlist: [],
    complianceLogs: [],
    dids: [],
    nationalWindow: {
      anyOpen: true,
      isSunday: false,
      activeStates: ["TX", "FL"],
      closedStates: [],
      zoneStatuses: [],
      summaryText: "Calling Active",
    },
    hourlyReports: [],
    autopilotSettings: {
      operationMode: "aggressive_scale",
      paymentRail: "elevate_ach",
      entityReadiness: {
        stripeAtlasDelawareLlc: false,
        simpleBooksSlTin: false,
        mercuryUsBank: false,
        slUsdBfca: false,
      },
    },
    acquisitionCycle: {
      operationMode: "aggressive_scale",
      targetProspects: 50,
      dayOfWeek: 1,
      outboundCallsAllowed: true,
      channels: ["email", "linkedin"],
      demoUrl: "https://niko-insurance.ai/?invite=NIKO2026",
      requiresContactPermission: true,
      requiresConnectedChannel: true,
    },
    retentionActions: [],
    trainingMemory: {
      customPlaybooks: "90-second gap audit",
      objectionRebuttals: "Standard rebuttal",
      carrierRoiMath: "$1,200 AP",
      underwritingRules: "NAIC 570 strict",
      systemRulesPrompt: "Enforce Transfer #11 lock.",
      mainAgentCanReadReplies: true,
      winningScripts: [],
      versionedSkills: [],
      updatedAt: "2026-11-23T12:00:00.000Z",
    },
    outreachTargetSignupsPerDay: 50,
    elevateInstructions: {
      accountName: "Niko AI Escrow Trust",
      routingNumber: "021000021",
      accountNumber: "9982341100",
      bankName: "Chase",
      swiftCode: "CHASUS33",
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
  } as unknown as CommandDeckDataset;
}

describe("Super-Admin Impersonation Bypass, Baritone Voice, Hermes Teaching & Engine Sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks unpaid non-admin even if impersonateTenantId is passed, but unlocks full Closer Deck for verified Super-Admin", async () => {
    // Case 1: Non-admin unpaid user attempting URL param bypass
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-unpaid", email: "client@unpaid.com" } },
      error: null,
    });
    mockFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: vi.fn().mockResolvedValue({
            data: {
              id: "prof-1",
              user_id: "user-unpaid",
              agency_name: "Unpaid Agency",
              paid: false,
              auto_pay: false,
              calls_made: 0,
              transfers: 0,
              free_quota: 10,
              auto_calling: false,
              agent_voice: "ava",
              niche: "Term Life",
              states: ["TX"],
              sip_trunk: null,
              avatar: "sentinel",
              created_at: "2026-11-23T00:00:00.000Z",
              updated_at: "2026-11-23T00:00:00.000Z",
            },
            error: null,
          }),
        }),
      }),
    });

    const { unmount } = render(<AgencyWorkspace impersonateTenantId="ag-unpaid" />);
    await waitFor(() => {
      expect(screen.queryByText(/Super-Admin Scoped Session: Viewing Closer Deck/i)).toBeNull();
    });
    unmount();

    // Case 2: Verified Super-Admin impersonating an unpaid / seeded tenant
    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1", email: "nkawindu0729@gmail.com" } },
      error: null,
    });
    mockRpc.mockResolvedValue({ data: true, error: null });
    mockFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: vi.fn().mockResolvedValue({
            data: null,
            error: null,
          }),
        }),
      }),
    });

    render(
      <AgencyWorkspace
        agencyUserId="ag-2"
        impersonateTenantId="ag-2"
        previewAgencyMeta={{ agency_name: "Vanguard Risk Group", paid: false }}
      />,
    );

    expect(
      await screen.findByText(/Super-Admin Scoped Session: Viewing Closer Deck/i),
    ).toBeDefined();
  });

  it("wires Click to Talk through SpeechRecognition -> admin_hermes -> baritone speechSynthesis (0.82/0.94) and handles mic denial", async () => {
    const speakSpy = vi.fn((utter: { onend?: () => void }) => {
      utter.onend?.();
    });
    const origSynth = window.speechSynthesis;
    const origUtterance = globalThis.SpeechSynthesisUtterance;
    const origRec = (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition;

    const recHolder: {
      current: {
        onresult?: ((e: { results: ArrayLike<{ 0?: { transcript?: string } }> }) => void) | null;
        onerror?: ((e: { error?: string }) => void) | null;
        start: ReturnType<typeof vi.fn>;
      } | null;
    } = { current: null };

    class MockSpeechRecognition {
      lang = "en-US";
      interimResults = false;
      onresult: ((e: { results: ArrayLike<{ 0?: { transcript?: string } }> }) => void) | null =
        null;
      onerror: ((e: { error?: string }) => void) | null = null;
      onend: (() => void) | null = null;
      start = vi.fn(() => {
        recHolder.current = this;
      });
    }

    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        speaking: false,
        pending: false,
        paused: false,
        getVoices: () => [{ name: "Google US English", lang: "en-US" }],
        speak: speakSpy,
        cancel: vi.fn(),
        resume: vi.fn(),
        onvoiceschanged: null,
      },
    });
    const createdUtterances: Array<{ text: string; pitch: number; rate: number }> = [];
    globalThis.SpeechSynthesisUtterance = function MockUtterance(
      this: { text: string; pitch: number; rate: number },
      t: string,
    ) {
      this.text = t;
      this.pitch = 1;
      this.rate = 1;
      createdUtterances.push(this);
    } as unknown as typeof SpeechSynthesisUtterance;
    Object.defineProperty(window, "SpeechRecognition", {
      configurable: true,
      value: MockSpeechRecognition,
    });

    const toastErrorSpy = vi.spyOn(toast, "error");
    mockInvokeNikoBrain.mockResolvedValue({
      reply: "All 100 outbound lines are nominal at $47.50 per transfer.",
      trigger_checkout: false,
    });

    try {
      const deckData = createSampleDeckData();
      render(
        <MasterAgentCommandConsole
          data={deckData}
          onReload={vi.fn().mockResolvedValue(undefined)}
        />,
      );

      expect(screen.getByTestId("master-voice-state").textContent).toBe("IDLE");

      // Click to Talk -> LISTENING
      fireEvent.click(screen.getByRole("button", { name: /Click to Talk/i }));
      expect(screen.getByTestId("master-voice-state").textContent).toBe("LISTENING");
      expect(recHolder.current?.start).toHaveBeenCalled();

      // Simulate speech recognition result -> THINKING -> SPEAKING -> IDLE
      act(() => {
        recHolder.current!.onresult!({
          results: [{ 0: { transcript: "Report active fleet line pricing" } }],
        });
      });

      await waitFor(() => {
        expect(mockInvokeNikoBrain).toHaveBeenCalledWith(
          expect.objectContaining({
            persona: "admin",
            mode: "admin_hermes",
          }),
        );
        expect(speakSpy).toHaveBeenCalled();
      });

      expect(createdUtterances[0]?.pitch).toBeCloseTo(0.82, 2);
      expect(createdUtterances[0]?.rate).toBeCloseTo(0.94, 2);
      await waitFor(() => {
        expect(screen.getByTestId("master-voice-state").textContent).toBe("IDLE");
      });

      // Simulate mic permission denial
      fireEvent.click(screen.getByRole("button", { name: /Click to Talk/i }));
      act(() => {
        recHolder.current!.onerror!({ error: "not-allowed" });
      });
      expect(toastErrorSpy).toHaveBeenCalledWith(
        expect.stringMatching(/Microphone permission denied/i),
      );
      await waitFor(() => {
        expect(screen.getByTestId("master-voice-state").textContent).toBe("IDLE");
      });
    } finally {
      Object.defineProperty(window, "speechSynthesis", { configurable: true, value: origSynth });
      globalThis.SpeechSynthesisUtterance = origUtterance;
      Object.defineProperty(window, "SpeechRecognition", { configurable: true, value: origRec });
    }
  });

  it("commits conversational Hermes-taught rules as versioned SKILL.md entries in AgentTrainingStudioHub", async () => {
    mockInvokeNikoBrain.mockResolvedValueOnce({
      reply: "Understood. I will apply the State Farm rate-lock bridge across all outbound agents.",
      trigger_checkout: false,
      learned_skill: {
        title: "State Farm Renewal Bridge",
        category: "rebuttal",
        markdown: "Acknowledge current coverage and offer a 90-second 2026 rate-lock audit.",
      },
    });
    const baseData = createSampleDeckData();
    mockAdminSaveLearnedSkill.mockResolvedValueOnce({
      ok: true,
      skill: {
        id: "sk-1",
        version: 1,
        title: "State Farm Renewal Bridge",
        category: "rebuttal",
        markdownContent: "Acknowledge current coverage and offer a 90-second 2026 rate-lock audit.",
        createdAt: "2026-11-23T12:05:00.000Z",
      },
      memory: {
        ...baseData.trainingMemory!,
        versionedSkills: [
          {
            id: "sk-1",
            version: 1,
            title: "State Farm Renewal Bridge",
            category: "rebuttal",
            markdownContent:
              "Acknowledge current coverage and offer a 90-second 2026 rate-lock audit.",
            createdAt: "2026-11-23T12:05:00.000Z",
          },
        ],
      },
    });

    render(
      <AgentTrainingStudioHub data={baseData} onReload={vi.fn().mockResolvedValue(undefined)} />,
    );

    const input = screen.getByPlaceholderText(
      /Teach Hermes a new objection rebuttal, pricing override, or compliance rule/i,
    );
    fireEvent.change(input, {
      target: {
        value:
          "When prospect says they already renewed with State Farm, pitch the 90-second 2026 rate-lock audit.",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Teach Hermes$/i }));

    expect(
      await screen.findByText(/Proposed Versioned SKILL\.md v1 [·|] Confirm to Save/i),
    ).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: /Commit Skill v1 to agent_memory/i }));
    await waitFor(() => {
      expect(mockAdminSaveLearnedSkill).toHaveBeenCalledWith({
        data: expect.objectContaining({
          title: "State Farm Renewal Bridge",
          category: "rebuttal",
        }),
      });
    });
  });

  it("syncs FleetOperationsHub & OutreachEngineHub live counters directly from niko-engine.ts", () => {
    const deckData = createSampleDeckData();
    const snap = computeFleetEngineSnapshot({
      fleet: deckData.fleet,
      outreach: deckData.outreach,
      operationMode: "aggressive_scale",
    });
    expect(snap.liveDialingLines).toBe(100);
    expect(snap.totalProjectedDailyDials).toBe(6000);
    expect(snap.transfer11LockedCount).toBe(1);
    expect(snap.weightedUnitRateUsd).toBe(47.5);
    expect(snap.outreachDailyCapacity).toBe(90);

    const comfortSnap = computeFleetEngineSnapshot({
      fleet: deckData.fleet,
      outreach: deckData.outreach,
      operationMode: "comfort",
    });
    expect(comfortSnap.outreachDailyCapacity).toBe(45);

    const onPatch = vi.fn();
    mockAdminFleetAction.mockResolvedValue({ ok: true });
    mockAdminUpdateAutopilotSettings.mockResolvedValue({ ok: true });

    const { unmount } = render(
      <FleetOperationsHub
        data={deckData}
        onReload={vi.fn().mockResolvedValue(undefined)}
        onOptimisticDeckPatch={onPatch}
      />,
    );

    expect(screen.getByText(/Live Algorithm Engine Sync/i)).toBeDefined();
    expect(screen.getByText(/6,000 calls\/day/i)).toBeDefined();
    expect(screen.getByText(/1 Locked/i)).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: /Pause Dialer/i }));
    expect(onPatch).toHaveBeenCalled();
    unmount();

    render(
      <OutreachEngineHub
        data={deckData}
        onReload={vi.fn().mockResolvedValue(undefined)}
        onOptimisticDeckPatch={onPatch}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Basic Mode/i }));
    expect(onPatch).toHaveBeenCalledTimes(2);
  });

  it("shows clickable Vault key prompt when missing, supports analytical Hermes chat, and syncs winning scripts to Client Sub-Agent", async () => {
    localStorage.clear();
    const deckData = createSampleDeckData();
    deckData.trainingMemory!.winningScripts = [
      {
        id: "ws-sync-1",
        niche: "Term Life",
        anonymizedTranscript: "Verify 2026 rate lock discount on aged policy in 90 seconds.",
        createdAt: "2026-11-25T11:00:00.000Z",
      },
    ];
    const onOpenVault = vi.fn();

    const { unmount } = render(
      <MasterAgentCommandConsole
        data={deckData}
        onReload={vi.fn().mockResolvedValue(undefined)}
        onOpenVault={onOpenVault}
      />,
    );

    const vaultPromptBtn = screen.getByRole("button", {
      name: /Connect Groq \/ OpenAI \/ Gemini Key in Vault to Unlock Live AI Reasoning/i,
    });
    fireEvent.click(vaultPromptBtn);
    expect(onOpenVault).toHaveBeenCalledTimes(1);
    unmount();

    // Once a key is stored, the prompt badge disappears
    localStorage.setItem(
      "niko_admin_secrets_v1",
      JSON.stringify({ GROQ_API_KEY: "gsk_live_test" }),
    );
    const { unmount: unmountWithKey } = render(
      <MasterAgentCommandConsole
        data={deckData}
        onReload={vi.fn().mockResolvedValue(undefined)}
        onOpenVault={onOpenVault}
      />,
    );
    expect(
      screen.queryByRole("button", {
        name: /Connect Groq \/ OpenAI \/ Gemini Key in Vault to Unlock Live AI Reasoning/i,
      }),
    ).toBeNull();
    unmountWithKey();

    // Analytical Hermes conversation does not force a SKILL.md confirmation popup
    mockInvokeNikoBrain.mockResolvedValueOnce({
      reply:
        "Term Life velocity is 3.0% while Final Expense leads; prioritize rate-lock audit hook.",
      trigger_checkout: false,
    });
    const { unmount: unmountStudio } = render(
      <AgentTrainingStudioHub data={deckData} onReload={vi.fn().mockResolvedValue(undefined)} />,
    );

    fireEvent.click(screen.getByRole("button", { name: /\+ Analyze Bottlenecks & Scripts/i }));
    await waitFor(() => {
      expect(screen.getByText(/prioritize rate-lock audit hook/i)).toBeDefined();
    });
    expect(screen.queryByText(/Proposed Versioned SKILL\.md/i)).toBeNull();

    // Run Autonomous Strategy Cycle -> syncs to AgencyWorkspace Client Sub-Agent Co-Pilot
    fireEvent.click(screen.getByRole("button", { name: /Run Autonomous Strategy Cycle/i }));
    unmountStudio();

    mockGetUser.mockResolvedValue({
      data: { user: { id: "admin-1", email: "nkawindu0729@gmail.com" } },
      error: null,
    });
    mockRpc.mockResolvedValue({ data: true, error: null });

    render(
      <AgencyWorkspace
        agencyUserId="ag-1"
        impersonateTenantId="ag-1"
        previewAgencyMeta={{ agency_name: "Apex Life Partners", paid: true, agent_name: "Ava" }}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: /3\. Launch Live Transfers/i }));
    expect(await screen.findByText(/Hermes Strategy Synced/i)).toBeDefined();
    expect(screen.getByText(/Verify 2026 rate lock discount/i)).toBeDefined();
  });
});
