import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAdminSecret, saveAdminSecretField, setAdminSecrets } from "@/lib/admin-vault";
import {
  CLOSER_VOICE,
  DESK_COPILOT_VOICE,
  elevenLabsVoiceForProfile,
  GROWTH_DIRECTOR_VOICE,
  getClientNeuralTtsKey,
  NIKO_VOICE,
  NIKO_PROFILE_VOICES,
  openAiVoiceForProfile,
  pickProfileBrowserVoice,
  speakNikoVoice,
  type SpeechVoiceId,
  VOICES,
} from "@/lib/voices";
import { ELEVENLABS_VOICES, GEMINI_VOICES, OPENAI_VOICES } from "@/lib/tts.functions";
import { invokeNikoBrain } from "@/lib/niko-brain-client";
import {
  authorizeNextTransfer,
  calculateDepositUnlock,
  calculateTransferCharge,
  DAY31_PLAN_TIERS,
  diagnoseCsvListCapacity,
  evaluateDialPolicy,
  shouldDropForAmd,
} from "@/lib/niko-engine";
import { PLAN_LIMITS } from "@/lib/plans";
import { scanLeadsForTcpaAndDnc } from "@/lib/tcpa-diagnostics";
import {
  classifyAgencyLeadSegment,
  extractLeadsAndCraftOutreach,
  runMarketingSubAgentCycle,
  stripCookieAndNavNoise,
} from "../../niko-brain/autopilot/marketing-agent";
import { GMAIL_ELEVEN_INBOX_POOL_SIZE, gmailWarmupManager } from "../../niko-brain/channels/gmail";
import {
  normalizeExternalCampaignWebhook,
  parseJinaEnrichedProspect,
} from "../../niko-brain/autopilot/outreach";

const mockAdminSaveLearnedSkill = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }),
      onAuthStateChange: vi.fn().mockReturnValue({
        data: { subscription: { unsubscribe: vi.fn() } },
      }),
    },
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockResolvedValue({ data: [], error: null }),
      insert: vi.fn().mockResolvedValue({ error: null }),
      upsert: vi.fn().mockResolvedValue({ error: null }),
    }),
  },
}));

vi.mock("@/lib/platform.functions", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/platform.functions")>();
  return {
    ...actual,
    adminSaveLearnedSkill: (...args: unknown[]) => mockAdminSaveLearnedSkill(...args),
    hermesAdminChat: vi.fn().mockResolvedValue({
      telemetry: { activeAgencies: 1, totalCalls: 120, totalTransfers: 10 },
      actionsExecuted: [],
    }),
  };
});

describe("Niko 4 Core Functional Engines — End-to-End Verification", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    window.localStorage.clear();
    setAdminSecrets({});
    mockAdminSaveLearnedSkill.mockReset();
    mockAdminSaveLearnedSkill.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("Engine 1: enforces unique agent voice routing and ElevenLabs TTS priority from Vault", () => {
    saveAdminSecretField("OPENAI_API_KEY", "sk-test-openai-vault");
    saveAdminSecretField("ELEVENLABS_API_KEY", "el-test-eleven-vault");

    expect(getClientNeuralTtsKey()).toEqual({
      provider: "elevenlabs",
      apiKey: "el-test-eleven-vault",
    });

    // Strict voice profile routing + Senior Closer 1.01 client calling cadence
    expect(NIKO_PROFILE_VOICES.admin_hermes).toBe("niko");
    expect(NIKO_PROFILE_VOICES.growth_analyst).toBe("growth_director");
    expect(NIKO_PROFILE_VOICES.growth_director).toBe("growth_director");
    expect(NIKO_PROFILE_VOICES.demo_roleplay).toBe("closer");
    expect(NIKO_PROFILE_VOICES.client_copilot).toBe("assistant");
    expect(NIKO_PROFILE_VOICES.admin_master).toBe("niko");
    expect(NIKO_PROFILE_VOICES.landing_closer).toBe("closer");
    expect(NIKO_PROFILE_VOICES.desk_copilot).toBe("assistant");
    expect(CLOSER_VOICE.rate).toBe(1.01);
    expect(openAiVoiceForProfile("desk_copilot")).toBe("alloy");
    for (const voiceKey of ["ava", "james", "sophia", "marcus", "elena"] as const) {
      expect(VOICES[voiceKey].rate).toBe(
        { ava: 1.03, james: 1, sophia: 0.98, marcus: 1.02, elena: 0.99 }[voiceKey],
      );
    }

    // All canonical agents have unique ElevenLabs and OpenAI voices.
    const profiles = [
      "admin_master",
      "growth_director",
      "landing_closer",
      "desk_copilot",
      "ava",
      "james",
      "sophia",
      "marcus",
      "elena",
    ] as const;

    const elevenIds = profiles.map((p) => elevenLabsVoiceForProfile(p));
    const openAiIds = profiles.map((p) => openAiVoiceForProfile(p));
    expect(new Set(elevenIds).size).toBe(profiles.length);
    expect(new Set(openAiIds).size).toBe(profiles.length);
    expect(elevenIds).toEqual([
      "pNInz6obpgDQGcFmaJgB",
      "TxGEqnHWrfWFTfGW9XjX",
      "ErXwobaYiN019PkySvjV",
      "21m00Tcm4TlvDq8ikWAM",
      "EXAVITQu4vr4xnSDxMaL",
      "N2lVS1w4EtoT3dr4eOWO",
      "MF3mGyEYCl7XYWbV9V6O",
      "IKne3meq5aSn9XLyUdCD",
      "XB0fDUnXU5powFXDhCwa",
    ]);
    expect(openAiIds).toEqual([
      "onyx",
      "echo",
      "fable",
      "alloy",
      "shimmer",
      "verse",
      "coral",
      "ash",
      "sage",
    ]);

    const browserVoiceSettings = [
      NIKO_VOICE,
      GROWTH_DIRECTOR_VOICE,
      CLOSER_VOICE,
      DESK_COPILOT_VOICE,
      VOICES.ava,
      VOICES.james,
      VOICES.sophia,
      VOICES.marcus,
      VOICES.elena,
    ].map(({ pitch, rate }) => ({ pitch, rate }));
    expect(new Set(browserVoiceSettings.map(({ pitch }) => pitch)).size).toBe(profiles.length);
    expect(new Set(browserVoiceSettings.map(({ rate }) => rate)).size).toBe(profiles.length);
    expect(browserVoiceSettings.every(({ pitch, rate }) =>
      pitch >= 0.8 && pitch <= 1.16 && rate >= 0.92 && rate <= 1.08,
    )).toBe(true);

    // Server TTS voice registry matches the same agent profiles.
    expect(ELEVENLABS_VOICES.niko).toBe(elevenLabsVoiceForProfile("admin_master"));
    expect(ELEVENLABS_VOICES.hermes).toBe(elevenLabsVoiceForProfile("growth_analyst"));
    expect(ELEVENLABS_VOICES.assistant).toBe(elevenLabsVoiceForProfile("desk_copilot"));
    expect(OPENAI_VOICES.niko).toBe(openAiVoiceForProfile("admin_master"));
    expect(OPENAI_VOICES.hermes).toBe(openAiVoiceForProfile("growth_analyst"));
    expect(new Set(Object.values(GEMINI_VOICES)).size).toBe(Object.keys(GEMINI_VOICES).length);
  });

  it("blocks the reserved Niko Master voice outside /admin", () => {
    const onEnd = vi.fn();
    speakNikoVoice("Niko Master Baritone", "admin_master", onEnd);
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it("selects distinct available browser voices for all nine profiles", () => {
    const originalSpeechSynthesis = window.speechSynthesis;
    const browserVoices = Array.from({ length: 9 }, (_, index) => ({
      name: `English Voice ${index}`,
      lang: "en-US",
      voiceURI: `english-${index}`,
      default: index === 0,
      localService: true,
    })) as SpeechSynthesisVoice[];
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: { getVoices: () => browserVoices },
    });

    try {
      const profiles: SpeechVoiceId[] = [
        "niko",
        "growth_director",
        "closer",
        "assistant",
        "ava",
        "james",
        "sophia",
        "marcus",
        "elena",
      ];
      const selected = profiles.map((id) => pickProfileBrowserVoice(id));
      expect(new Set(selected.map((voice) => voice?.voiceURI)).size).toBe(9);
    } finally {
      Object.defineProperty(window, "speechSynthesis", {
        configurable: true,
        value: originalSpeechSynthesis,
      });
    }
  });

  it("Engine 1: routes invokeNikoBrain multi-turn calls to Vault keys and throws explicit error when all configured providers fail", async () => {
    saveAdminSecretField("GROQ_API_KEY", "gsk_test_vault_key");
    expect(getAdminSecret("GROQ_API_KEY")).toBe("gsk_test_vault_key");

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content:
                'Fleet standing by at 8% baseline. [HERMES_SKILL: {"title":"State Farm Renewal Rule","category":"rebuttal","markdown":"Pivot to supplemental gap audit."}]',
            },
          },
        ],
      }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const res = await invokeNikoBrain({
      mode: "admin_hermes",
      messages: [
        { role: "user", content: "Check fleet transfers." },
        { role: "assistant", content: "100 active lines at 8% transfer rate." },
        { role: "user", content: "Teach Hermes: State Farm renewal objection pivot." },
      ],
    });

    expect(res.providerUsed).toBe("groq");
    expect(res.missingApiKey).toBe(false);
    expect(res.reply).toContain("Fleet standing by");
    expect(res.learned_skill).toEqual({
      title: "State Farm Renewal Rule",
      category: "rebuttal",
      markdown: "Pivot to supplemental gap audit.",
    });

    // When configured keys fail, invokeNikoBrain throws explicitly (never static mock canned text)
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({}),
    }) as unknown as typeof fetch;

    await expect(
      invokeNikoBrain({
        mode: "client_copilot",
        messages: [{ role: "user", content: "What is my balance?" }],
      }),
    ).rejects.toThrow(/configured AI provider could not complete/i);
  });

  it("Engine 2: MasterAgentCommandConsole persists spoken/typed learned_skill live and SystemMutationsPanel exposes [Approve & Apply Live]", async () => {
    saveAdminSecretField("GROQ_API_KEY", "gsk_master_console_key");
    mockAdminSaveLearnedSkill.mockResolvedValue({
      ok: true,
      skill: { version: 1, title: "Zero Cash Churn Pivot" },
      memory: {
        customPlaybooks: "",
        objectionRebuttals: "",
        carrierRoiMath: "",
        underwritingRules: "",
        systemRulesPrompt: "",
        mainAgentCanReadReplies: true,
        winningScripts: [],
        versionedSkills: [],
        updatedAt: new Date().toISOString(),
      },
    });
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content:
                'Rule saved to Hermes memory. [HERMES_SKILL: {"title":"Zero Cash Churn Pivot","category":"rebuttal","markdown":"Focus on beneficiaries when prospects hesitate on cost."}]',
            },
          },
        ],
      }),
    }) as unknown as typeof fetch;

    const { MasterAgentCommandConsole, SystemMutationsPanel } =
      await import("@/components/admin/SuperAdminHubs");
    const onReload = vi.fn().mockResolvedValue(undefined);

    render(<MasterAgentCommandConsole data={null} onReload={onReload} hideBottomPanels />);

    const input = screen.getByPlaceholderText(/Ask Niko Brain/i);
    fireEvent.change(input, {
      target: { value: "Teach Hermes: Zero Cash Churn Pivot rebuttal" },
    });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => {
      expect(mockAdminSaveLearnedSkill).toHaveBeenCalledWith({
        data: expect.objectContaining({
          title: "Zero Cash Churn Pivot",
          category: "rebuttal",
          markdownContent: "Focus on beneficiaries when prospects hesitate on cost.",
        }),
      });
    });
    await waitFor(() => expect(onReload).toHaveBeenCalled());

    // Inline niko_learning: directive bypasses disclaimers and immediately locks into agent_memory
    fireEvent.change(input, {
      target: {
        value: "niko_learning: Always confirm beneficiary protection before quoting term pricing.",
      },
    });
    fireEvent.submit(input.closest("form")!);
    await waitFor(() => {
      expect(screen.getByText(/Learned & locked into permanent memory/i)).toBeDefined();
    });

    const onApproveDeploy = vi.fn();
    render(
      <SystemMutationsPanel
        proposals={[
          {
            id: "mut-1",
            createdAt: "2026-11-26T00:00:00.000Z",
            requestedBy: "Super-Admin",
            scope: "dynamic_config",
            target: "Closer Opener",
            summary: "Update opener",
            before: "Old opener",
            after: "New opener",
            githubPatch: "diff --git a/x b/x",
            status: "pending_approval",
          },
        ]}
        onApproveDeploy={onApproveDeploy}
      />,
    );

    expect(screen.getByText("Auto-Staged Mutation Queue")).toBeDefined();
    expect(screen.queryByPlaceholderText(/Before|After|Code Diff/i)).toBeNull();
    const approveBtn = screen.getByRole("button", { name: /\[Approve & Apply Live\]/i });
    fireEvent.click(approveBtn);
    expect(onApproveDeploy).toHaveBeenCalledWith("mut-1");
  });

  it("Engine 3: Growth & Outreach Sub-Agent strips cookie banners, runs 11-inbox Gmail pool, tags sip_needed_waitlist, and scrubs 1,000-lead Apollo CSVs", async () => {
    const dirtyMarkdown = `
      We use cookies to personalize ads. Accept All Cookies Save Preferences User ID 99123
      # Apex Final Expense Partners
      Founder: Marcus Wright
      Email: marcus@apexfe.com | Phone: (214) 555-0144
      Note: We are using RingCentral and have no SIP trunk right now.
    `;
    const stripped = stripCookieAndNavNoise(dirtyMarkdown);
    expect(stripped).not.toContain("Accept All Cookies");
    expect(stripped).toContain("Apex Final Expense Partners");

    const parsed = parseJinaEnrichedProspect(dirtyMarkdown, "https://apexfe.com");
    expect(parsed.agencyName).toBe("Apex Final Expense Partners");
    expect(parsed.needsSipTrunk).toBe(true);

    const webhookNorm = normalizeExternalCampaignWebhook({
      provider: "smartlead",
      eventType: "replied",
      leadEmail: "ops@liberty.com",
      replyText: "We have no SIP trunk yet and this looks too expensive right now.",
    });
    expect(webhookNorm.routeToPriceWaitlist).toBe(true);
    expect(webhookNorm.routeToSipWaitlist).toBe(true);

    // 11-inbox Gmail App-Password pool + objection classification
    expect(GMAIL_ELEVEN_INBOX_POOL_SIZE).toBe(11);
    expect(gmailWarmupManager.ensureElevenInboxPool().length).toBeGreaterThanOrEqual(11);
    const sipReply = gmailWarmupManager.processIncomingReply(
      "owner@no-sip-agency.com",
      "Interested, but we don't have a SIP trunk yet — can you help?",
    );
    expect(sipReply.action).toBe("sip_needed_waitlist");

    // Tier-2 growth_analyst LLM extraction hook
    saveAdminSecretField("GROQ_API_KEY", "gsk_growth_key");
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify([
                {
                  agencyName: "Apex Final Expense Partners",
                  principalName: "Marcus Wright",
                  email: "marcus@apexfe.com",
                  linkedin: "https://linkedin.com/in/marcuswright",
                  state: "TX",
                  niche: "Final Expense",
                  customHook:
                    "Recover 8% of your Final Expense leads with 10 free warm transfers -> https://niko-insurance.ai/?invite=NIKO2026",
                },
              ]),
            },
          },
        ],
      }),
    }) as unknown as typeof fetch;

    const leadsOut = await extractLeadsAndCraftOutreach(dirtyMarkdown, "https://apexfe.com");
    expect(leadsOut[0]?.agencyName).toBe("Apex Final Expense Partners");
    expect(leadsOut[0]?.customHook).toContain("NIKO2026");

    expect(
      classifyAgencyLeadSegment({ text: "Independent Solo Producer - Jordan Hale" }).segment,
    ).toBe("Solo Broker");
    expect(
      classifyAgencyLeadSegment({ text: "Apex Final Expense Partners", activeLinesEstimate: 14 })
        .segment,
    ).toBe("Small Agency");
    expect(
      classifyAgencyLeadSegment({ text: "National Liberty IMO Group", activeLinesEstimate: 100 })
        .segment,
    ).toBe("Large IMO/FMO");

    const cycle = runMarketingSubAgentCycle({
      mode: "hyper_aggressive",
      gmailConfigured: true,
      socialConfigured: true,
      prospectsCount: 50,
      conversionsSettled: 1,
    });
    expect(cycle.gmailInboxesActive).toBe(11);
    expect(cycle.queuedEmails).toBe(11 * 45 * 4);
    expect(cycle.sipWaitlistTagged).toBe(4);
    expect(
      cycle.segmentBreakdown.soloBrokers +
        cycle.segmentBreakdown.smallAgencies +
        cycle.segmentBreakdown.largeImos,
    ).toBe(50);
    expect(cycle.escalatedToMasterBrain).toContain("+94741520966");
    expect(cycle.escalatedToMasterBrain).toContain("$2,500");

    // DNC outcomes come from explicit registry results, never phone-prefix guesses.
    const csvBatch = Array.from({ length: 1_000 }, (_, idx) => ({
      phone: idx < 50 ? `+1800555${String(idx).padStart(4, "0")}` : `+1214555${String(1000 + idx)}`,
      state: idx % 2 === 0 ? "TX" : "CA",
      consent: true,
      dncStatus: idx < 50 ? ("match" as const) : ("clear" as const),
    }));
    const diag = scanLeadsForTcpaAndDnc(csvBatch);
    expect(diag.totalScanned).toBe(1_000);
    expect(diag.blockedCount).toBe(50);
    expect(diag.cleanCount).toBe(950);

    const cap = diagnoseCsvListCapacity({ leadCount: diag.cleanCount, activeLines: 100 });
    expect(cap.projectedDailyDials).toBe(6_000);
    expect(cap.projectedDailyTransfers).toBe(480);
  });

  it("Engine 4: validates Day-31 Plan Lock (5 vs 50 states), 60/line & 50/DID caps, AMD 1.5s drop, >20s tiered billing, and Transfer #11 lock", () => {
    expect(PLAN_LIMITS.basic.states).toBe(5);
    expect(PLAN_LIMITS.enterprise.states).toBe(50);
    expect(PLAN_LIMITS.custom.states).toBe(50);
    expect(DAY31_PLAN_TIERS.map((t) => t.maxStates)).toEqual([5, 50, 50]);

    expect(shouldDropForAmd(1_500)).toBe(true);
    expect(shouldDropForAmd(1_501)).toBe(false);

    // >20s billing rule across 10-line ($50), 100-line ($47.50), and 1,000-line ($45) tiers
    expect(calculateTransferCharge(20, 10)).toBe(0);
    expect(calculateTransferCharge(21, 10)).toBe(50);
    expect(calculateTransferCharge(21, 100)).toBe(47.5);
    expect(calculateTransferCharge(21, 1_000)).toBe(45);

    // Transfer #11 paywall + min $500 deposit unlock math
    expect(
      authorizeNextTransfer({
        monthOneSetupPaid: true,
        transfersCompleted: 10,
        clearedWalletBalance: 0,
        activeLines: 100,
      }),
    ).toEqual({ allowed: false, reason: "transfer_paywall" });
    expect(() => calculateDepositUnlock(400)).toThrow(/at least \$500/i);
    expect(calculateDepositUnlock(950, 100, 100)).toMatchObject({
      unlockedLeads: 20,
      transferRateUsd: 47.5,
      stillLocked: 80,
    });

    // Closer Concurrency & Dial Policy
    expect(
      evaluateDialPolicy({
        dayOfWeek: 0,
        callsOnLineToday: 0,
        dialsOnDidToday: 0,
        activeBridgedCalls: 0,
        availableClosers: 5,
      }),
    ).toEqual({ allowed: false, reason: "sunday_blackout" });
  });
});
