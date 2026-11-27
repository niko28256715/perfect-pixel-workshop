import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ApiSecretsVault } from "@/components/admin/ApiSecretsVault";
import { PushToTalk } from "@/components/agency/PushToTalk";
import {
  analyzeHermesStrategyCycle,
  buildHermesSubAgentPromptBlock,
  readHermesStrategyFromBridge,
  syncHermesStrategyToBridge,
} from "@/lib/hermes/strategy-engine";
import { invokeNikoBrain } from "@/lib/niko-brain-client";
import {
  buildCloserDossier,
  buildTransfer10ScalePitch,
  diagnoseCsvListCapacity,
  evaluateCloserConcurrency,
} from "@/lib/niko-engine";
import { safeDecode } from "@/lib/utf8-sanitize";
import type { CommandDeckDataset } from "@/components/admin/SuperAdminHubs";
import { runAutonomousHunterCycle } from "../../niko-brain/autopilot/hunter";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }),
      onAuthStateChange: vi.fn().mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockResolvedValue({ data: [], error: null }),
      upsert: vi.fn().mockResolvedValue({ error: null }),
    }),
  },
}));

const sampleDataset = {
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
      agent_voice: "Ava",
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
  ],
  proposals: [
    {
      id: "prop-1",
      agency_id: "ag-1",
      agency_name: "Apex Life Partners",
      niche: "Term Life",
      objection_trigger: "Already covered",
      current_response: "Old pitch",
      suggested_response: "Verified review pitch",
      confidence_score: 0.92,
      transcript_snippet: "Agent: Confirmed active beneficiary and warm-transferred to licensed closer.",
      rationale: "Improves hold",
      status: "approved",
      created_at: "2026-11-23T10:00:00.000Z",
    },
  ],
  settlements: [],
  outreach: [],
  channelReplies: [],
  prospects: [
    {
      id: "pr-demo-1",
      visitor_name: "Sarah Connor",
      agency_name: "Horizon FMO",
      niche: "Mortgage Protection",
      stated_volume: "100",
      source: "landing_demo",
      tag: "hot",
      outcome_summary: "Requested $2,500 Enterprise checkout after 480/day transfer ROI math.",
      duration_seconds: 210,
      created_at: "2026-11-23T14:00:00.000Z",
    },
  ],
  priceWaitlist: [],
  complianceLogs: [
    {
      id: "clog-1",
      agency_id: "ag-1",
      agency_name: "Apex Life Partners",
      call_sid: "CA-DNC-1",
      event_type: "DNC_VERBAL_OPTOUT",
      state: "TX",
      details: "Prospect 5125550199 said remove my number",
      created_at: "2026-11-23T11:00:00.000Z",
    },
  ],
  dids: [],
  hourlyReports: [
    {
      id: "hr-1",
      agency_id: "ag-1",
      agent_name: "Ava",
      hour_timestamp: "2026-11-23T15:00:00.000Z",
      dials_made: 120,
      transfers_connected: 9,
      active_objections: [],
      summary_text: "9 warm transfers connected on Term Life win-back queue.",
      status_flag: "nominal",
    },
  ],
  autopilotSettings: {
    operationMode: "aggressive_scale",
    paymentRail: "elevate_ach",
    stripeAtlasDelawareLlc: true,
    simpleBooksSlTin: true,
    mercuryUsBank: true,
    slUsdBfca: true,
  },
  acquisitionCycle: {} as CommandDeckDataset["acquisitionCycle"],
  autonomousSocialPlan: {} as CommandDeckDataset["autonomousSocialPlan"],
  outreachSchedule: {} as CommandDeckDataset["outreachSchedule"],
  retentionActions: [],
  trainingMemory: {
    customPlaybooks: "",
    objectionRebuttals: "",
    carrierRoiMath: "",
    underwritingRules: "",
    systemRulesPrompt: "",
    mainAgentCanReadReplies: true,
    winningScripts: [],
    versionedSkills: [],
    updatedAt: "2026-11-23T12:00:00.000Z",
  },
  emergencyHalted: false,
  outreachTargetSignupsPerDay: 50,
  elevateInstructions: {
    accountName: "Niko AI Escrow Trust",
    bankName: "JPMorgan Chase",
    routingNumber: "021000021",
    accountNumber: "9982341100",
    swiftCode: "CHASUS33",
    memoPrefix: "NIKO-",
  },
  nationalWindow: { anyOpen: true, openStates: ["TX"], closedStates: [], summary: "Open" },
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

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Version 1.0 Production Guarantees", () => {
  it("falls back from gemini-3-flash-preview 404 to gemini-3.1-flash-lite-preview cleanly in invokeNikoBrain", async () => {
    const calledUrls: string[] = [];
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      calledUrls.push(url);
      if (url.includes("gemini-3-flash-preview")) {
        return Promise.resolve({
          ok: false,
          status: 404,
          text: async () => "Model not found",
        });
      }
      const parsedBody = safeDecode(String(init?.body ?? "{}"), { op: "json", fallback: {} }) as {
        generationConfig?: { thinkingConfig?: unknown };
      };
      expect(parsedBody.generationConfig?.thinkingConfig).toBeUndefined();
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: "Live Gemini 3.1 Flash Lite operational answer: 100 lines ready." }],
              },
            },
          ],
        }),
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await invokeNikoBrain({
      mode: "admin_hermes",
      persona: "admin",
      geminiApiKey: "AIzaTestKey123",
      userMessage: "Check line capacity",
    });

    expect(calledUrls.some((u) => u.includes("gemini-3-flash-preview"))).toBe(true);
    expect(calledUrls.some((u) => u.includes("gemini-3.1-flash-lite-preview"))).toBe(true);
    expect(res.reply).toContain("Live Gemini 3.1 Flash Lite operational answer");
  });

  it("displays Connected (200 OK · gemini-3-flash-preview) emerald badge and supports fallback chain in ApiSecretsVault", async () => {
    localStorage.setItem("niko_admin_secrets_v1", JSON.stringify({ GEMINI_API_KEY: "AIzaVaultKey" }));
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      expect(url).toContain("gemini-3-flash-preview");
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: "OK" }] } }],
        }),
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<ApiSecretsVault />);
    const testButtons = screen.getAllByRole("button", { name: /Test Connection/i });
    fireEvent.click(testButtons[0]!);

    await waitFor(() => {
      expect(screen.getByText("Connected (200 OK · gemini-3-flash-preview)")).toBeDefined();
    });
  });

  it("supports AQ.... Google API keys via ?key= and retries without googleSearch tools on 400/404", async () => {
    const calls: Array<{ url: string; hasTools: boolean }> = [];
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      const body = safeDecode(String(init?.body ?? "{}"), { op: "json", fallback: {} }) as { tools?: unknown };
      const hasTools = Boolean(body.tools);
      calls.push({ url, hasTools });
      if (hasTools) {
        return Promise.resolve({
          ok: false,
          status: 400,
          text: async () => "googleSearch tool unsupported for this key",
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: "Live AQ key response on gemini-3-flash-preview without tools." }],
              },
            },
          ],
        }),
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await invokeNikoBrain({
      mode: "admin_hermes",
      persona: "admin",
      geminiApiKey: "AQ.Ab8RN6TestFreeTierKey",
      userMessage: "Check current fleet volume",
    });

    expect(calls).toHaveLength(2);
    expect(calls[0]?.url).toContain("gemini-3-flash-preview:generateContent?key=AQ.Ab8RN6TestFreeTierKey");
    expect(calls[0]?.hasTools).toBe(true);
    expect(calls[1]?.url).toContain("gemini-3-flash-preview:generateContent?key=AQ.Ab8RN6TestFreeTierKey");
    expect(calls[1]?.hasTools).toBe(false);
    expect(res.reply).toBe("Live AQ key response on gemini-3-flash-preview without tools.");
  });

  it("responds dynamically and non-repetitively to greetings/status without static boilerplate or echoing 'Regarding'", async () => {
    const heyRes = await invokeNikoBrain({
      mode: "admin_hermes",
      persona: "admin",
      userMessage: "hey",
    });
    expect(heyRes.reply).not.toContain("Online and standing by, Dilshan");
    expect(heyRes.reply).not.toMatch(/Regarding\s+"/i);
    expect(heyRes.reply).toContain("Connect Groq / OpenAI / Gemini Key in Vault");

    const statusRes = await invokeNikoBrain({
      mode: "admin_hermes",
      persona: "admin",
      userMessage: "status",
      history: [
        { role: "user", content: "hey" },
        { role: "assistant", content: heyRes.reply },
      ],
    });
    expect(statusRes.reply).toContain("Telemetry Check");
    expect(statusRes.reply).not.toBe(heyRes.reply);
    expect(statusRes.reply).not.toContain("Online and standing by, Dilshan");

    const openEndedRes = await invokeNikoBrain({
      mode: "admin_hermes",
      persona: "admin",
      userMessage: "What should we focus on next quarter?",
    });
    expect(openEndedRes.reply).toContain("Hermes Strategy Recommendation");
    expect(openEndedRes.reply).not.toMatch(/Regarding\s+"/i);
    expect(openEndedRes.reply).not.toContain("Online and standing by, Dilshan");
  });

  it("confirms zero direct edge-function calls to niko-brain-chat exist in src/", () => {
    const clientSrc = readFileSync(resolve(process.cwd(), "src/lib/niko-brain-client.ts"), "utf-8");
    const adminSrc = readFileSync(resolve(process.cwd(), "src/routes/admin.tsx"), "utf-8");
    const agencySrc = readFileSync(
      resolve(process.cwd(), "src/components/agency/AgencyWorkspace.tsx"),
      "utf-8",
    );
    expect(clientSrc).not.toContain("niko-brain-chat");
    expect(adminSrc).not.toContain("niko-brain-chat");
    expect(agencySrc).not.toContain("niko-brain-chat");
  });

  it("sends full multi-turn messages across Groq (gsk_) -> OpenAI (sk-) -> Gemini 3 cascade", async () => {
    localStorage.setItem(
      "niko_admin_secrets_v1",
      JSON.stringify({
        GROQ_API_KEY: "gsk_test_groq_key",
        OPENAI_API_KEY: "sk-test-openai-key",
        GEMINI_API_KEY: "AIzaTestGeminiKey",
      }),
    );

    const calledEndpoints: Array<{ url: string; msgCount: number }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        const body = safeDecode(String(init?.body ?? "{}"), { op: "json", fallback: {} }) as {
          messages?: Array<{ role: string; content: string }>;
        };
        calledEndpoints.push({ url, msgCount: body.messages?.length ?? 0 });
        if (url.includes("api.groq.com")) {
          // Simulate transient Groq 503 to verify seamless multi-turn failover to OpenAI
          return Promise.resolve({ ok: false, status: 503, text: async () => "Busy" });
        }
        if (url.includes("api.openai.com")) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({
              choices: [
                {
                  message: {
                    content:
                      "Multi-turn OpenAI answer: Final Expense in FL leads at 9.2% transfer velocity.",
                  },
                },
              ],
            }),
          });
        }
        return Promise.resolve({ ok: false, status: 404, text: async () => "Unused" });
      }),
    );

    const res = await invokeNikoBrain({
      mode: "admin_hermes",
      persona: "admin",
      context: "Live Super-Admin telemetry",
      messages: [
        { role: "user", content: "Which niche is winning?" },
        { role: "assistant", content: "Term Life is at 8.0%, Final Expense FL is rising." },
        { role: "user", content: "Compare FL Final Expense vs TX Term Life now." },
      ],
    });

    expect(calledEndpoints[0]?.url).toContain("api.groq.com/openai/v1/chat/completions");
    expect(calledEndpoints[0]?.msgCount).toBe(4); // system + 3 conversation turns
    expect(calledEndpoints[1]?.url).toContain("api.openai.com/v1/chat/completions");
    expect(calledEndpoints[1]?.msgCount).toBe(4);
    expect(res.providerUsed).toBe("openai");
    expect(res.reply).toContain("Final Expense in FL leads");
  });

  it("executes closed-loop Hermes Strategy -> hunter.ts niche targeting -> Sub-Agent script inheritance", async () => {
    const snap = analyzeHermesStrategyCycle({
      fleet: [
        {
          niche: "Final Expense",
          calls_made: 500,
          transfers: 60,
          dialerStatus: "active",
          activeLines: 100,
        },
        {
          niche: "Term Life",
          calls_made: 500,
          transfers: 25,
          dialerStatus: "active",
          activeLines: 10,
        },
      ],
      proposals: sampleDataset.proposals,
      hourlyReports: sampleDataset.hourlyReports,
      channelReplies: [
        { channel: "linkedin", message: "Final expense FMO 80 agents", status: "unread" },
      ],
      dids: [],
      trainingMemory: {
        customPlaybooks: "Final Expense bridge",
        objectionRebuttals: "Rate lock audit",
        carrierRoiMath: "$47.50/transfer at 100 lines",
        winningScripts: [
          {
            id: "ws-fe-1",
            niche: "Final Expense",
            anonymizedTranscript: "Verify your 2026 final expense burial protection gap in 90 seconds.",
            createdAt: "2026-11-25T10:00:00.000Z",
          },
        ],
        versionedSkills: [],
      },
      currentMode: "hyper_aggressive",
    });

    syncHermesStrategyToBridge(snap);
    const hydrated = readHermesStrategyFromBridge();
    expect(hydrated?.prioritizedNiches[0]).toMatch(/Final Expense/i);
    expect(hydrated?.bottlenecks.length).toBeGreaterThan(0);

    const subPrompt = buildHermesSubAgentPromptBlock();
    expect(subPrompt).toContain("final expense burial protection gap");
    expect(subPrompt).toContain("$47.50/transfer");

    // Verify hunter cycle consumes the Hermes-prioritized niche cleanly
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify([
                  {
                    agency_name: "Sunshine Final Expense IMO",
                    owner_name: "Dana White",
                    email: "dana@sunshinefe.test",
                    state: "FL",
                    niche: "Final Expense",
                  },
                ]),
              },
            },
          ],
        }),
      }),
    );

    const feedEvents: Array<{ message: string }> = [];
    const hunterRes = await runAutonomousHunterCycle({
      mode: "hyper_aggressive",
      geminiApiKey: "gsk_hunter_test",
      nichesPerCycle: 1,
      onFeedEvent: (e) => {
        feedEvents.push({ message: e.message });
      },
    });
    expect(hunterRes.discovered).toBeGreaterThanOrEqual(1);
    expect(feedEvents.some((e) => /Final Expense/i.test(e.message))).toBe(true);

    // Verify Client Co-Pilot engines: CSV diagnosis, Concurrency Governor, Closer Dossier, Transfer #10 Pitch
    const diag = diagnoseCsvListCapacity({ leadCount: 12000, activeLines: 100 });
    expect(diag.projectedDailyDials).toBe(6000);
    expect(diag.projectedDailyTransfers).toBe(480);
    const gov = evaluateCloserConcurrency({
      activeLines: 100,
      availableClosers: 1,
    });
    expect(gov.governorStatus).toBe("saturated");
    const dossier = buildCloserDossier({
      prospectName: "Robert Hill",
      state: "FL",
      ageOrProduct: "Final Expense",
      primaryObjectionOvercome: "already renewed",
      closerTalkSeconds: 32,
    });
    expect(dossier.readyForBridge).toBe(true);
    expect(dossier.billingNote).toContain("20");
    expect(buildTransfer10ScalePitch({ agencyName: "Apex Life" })).toContain("$47.50");
  });

  it("enforces continuous listening with explicit Start Speaking / Stop & Send toggle and full Agent Voice Transcript in PushToTalk", async () => {
    const instances: Array<{
      continuous: boolean;
      interimResults: boolean;
      onresult: ((e: { results: ArrayLike<{ isFinal?: boolean; 0?: { transcript?: string } }> }) => void) | null;
      onend: (() => void) | null;
      start: ReturnType<typeof vi.fn>;
      stop: ReturnType<typeof vi.fn>;
    }> = [];

    class FakeSpeechRec {
      lang = "en-US";
      continuous = false;
      interimResults = false;
      onresult: ((e: { results: ArrayLike<{ isFinal?: boolean; 0?: { transcript?: string } }> }) => void) | null = null;
      onerror: (() => void) | null = null;
      onend: (() => void) | null = null;
      start = vi.fn();
      stop = vi.fn(() => {
        this.onend?.();
      });
      constructor() {
        instances.push(this);
      }
    }

    vi.stubGlobal("SpeechRecognition", FakeSpeechRec);
    const onRespond = vi.fn().mockResolvedValue("Ava copied that lead objection and prepped the bridge.");

    render(
      <PushToTalk
        agentName="Ava"
        agencyName="Apex Life Partners"
        displayName="Niko Desk Co-Pilot"
        inputPlaceholder="Ask Niko Desk Co-Pilot to scrub leads, rotate closer voices, or launch win-back calls..."
        niche="Term Life"
        linesCount={100}
        onRespond={onRespond}
      />,
    );

    expect(
      screen.getByPlaceholderText(
        "Ask Niko Desk Co-Pilot to scrub leads, rotate closer voices, or launch win-back calls...",
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Start Speaking/i }));
    expect(instances).toHaveLength(1);
    expect(instances[0]?.continuous).toBe(true);
    expect(instances[0]?.interimResults).toBe(true);

    const stopBtn = screen.getByRole("button", { name: /Stop & Send to Niko Desk Co-Pilot/i });
    expect(stopBtn).toBeInTheDocument();

    act(() => {
      instances[0]?.onresult?.({
        results: [{ isFinal: true, 0: { transcript: "Audit our Florida aged Term Life leads" } }],
      });
    });
    expect(screen.getByText(/Audit our Florida aged Term Life leads/i)).toBeInTheDocument();

    fireEvent.click(stopBtn);

    await waitFor(() => {
      expect(onRespond).toHaveBeenCalledWith("Audit our Florida aged Term Life leads");
      expect(screen.getByText(/Ava copied that lead objection/i)).toBeInTheDocument();
    });

    vi.unstubAllGlobals();
  });

  it("removes TWILIO_, TELNYX_, and DEMO_SIP_ prompts from .env.example and ApiSecretsVault", () => {
    const envExample = readFileSync(resolve(process.cwd(), ".env.example"), "utf-8");
    expect(envExample).not.toMatch(/TWILIO_|TELNYX_|DEMO_SIP_|DEMO_FROM_NUMBER/);
    expect(envExample).toContain("WHATSAPP_CLOUD_API_TOKEN");

    render(<ApiSecretsVault />);
    expect(screen.queryByText(/TWILIO|TELNYX|DEMO_SIP/i)).not.toBeInTheDocument();
    expect(screen.getAllByText(/WHATSAPP_CLOUD_API_TOKEN/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/In-Browser Web Audio/i)).toBeInTheDocument();
  });
});
