import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { invokeNikoBrain, speakNikoVoice } from "@/lib/niko-brain-client";
import { saveAdminSecretField, setAdminSecrets } from "@/lib/admin-vault";

const mockSendGrowthDirectorEmail = vi.fn();
const mockSubmitWaitlistInquiry = vi.fn();
const mockSignUp = vi.fn();
const mockSignInWithPassword = vi.fn();

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  },
}));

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
    useLocation: () => ({ pathname: "/", search: "", hash: "" }),
    useNavigate: () => vi.fn(),
  };
});

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      onAuthStateChange: vi.fn().mockReturnValue({
        data: { subscription: { unsubscribe: vi.fn() } },
      }),
      signUp: (...args: unknown[]) => mockSignUp(...args),
      signInWithPassword: (...args: unknown[]) => mockSignInWithPassword(...args),
      resetPasswordForEmail: vi.fn().mockResolvedValue({ error: null }),
    },
    rpc: vi.fn().mockResolvedValue({ data: false, error: null }),
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        }),
      }),
    }),
  },
}));

vi.mock("@/integrations/lovable/index", () => ({
  lovable: {
    auth: {
      signInWithOAuth: vi.fn().mockResolvedValue({ error: null }),
    },
  },
}));

vi.mock("@/lib/growth-email.functions", () => ({
  sendGrowthDirectorEmail: (...args: unknown[]) => mockSendGrowthDirectorEmail(...args),
}));

vi.mock("@/lib/learning.functions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/learning.functions")>();
  return {
    ...actual,
    submitWaitlistInquiry: (...args: unknown[]) => mockSubmitWaitlistInquiry(...args),
    demoHotDeal: vi.fn().mockResolvedValue({
      interest: "Hot",
      previousPlan: "Manual dialer",
      objection: "None",
      resolution: "ROI confirmed",
      nextStep: "Checkout $2,500",
      whisper: "Ready to close",
    }),
    saveDemoCall: vi.fn().mockResolvedValue({ callId: "demo-test-1" }),
  };
});

describe("Production Four Fixes & Toast Feedback Verification", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    window.localStorage.clear();
    setAdminSecrets({});
    mockSendGrowthDirectorEmail.mockReset();
    mockSubmitWaitlistInquiry.mockReset();
    mockSubmitWaitlistInquiry.mockResolvedValue({ ok: true });
    mockSignUp.mockReset();
    mockSignInWithPassword.mockReset();
    vi.mocked(toast.success).mockReset();
    vi.mocked(toast.error).mockReset();
    vi.mocked(toast.warning).mockReset();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("1. Triggers toast notification upon email dispatch & WhatsApp escalation alert in GrowthDirectorConsole", async () => {
    mockSendGrowthDirectorEmail.mockResolvedValueOnce({
      ok: true,
      sender: "pool1@gmail.com",
      provider: "resend",
      messageId: "re_123",
      alertDelivered: true,
    });

    const { GrowthDirectorConsole } = await import("@/components/admin/GrowthDirectorConsole");
    render(<GrowthDirectorConsole accountsCount={11} prospectsCount={24} unreadReplies={2} />);

    const input = screen.getByPlaceholderText(/Command Growth Director/i);
    fireEvent.change(input, { target: { value: "Send email to ceo@apexagency.com" } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => {
      expect(mockSendGrowthDirectorEmail).toHaveBeenCalledWith({
        data: { recipient: "ceo@apexagency.com" },
      });
    });

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith(
        "Email dispatched to ceo@apexagency.com & WhatsApp alert sent to Super-Admin.",
      );
    });
  });

  it("2. Keeps all top navbar links on one crisp non-wrapping horizontal line", async () => {
    const { AppShell } = await import("@/components/AppShell");
    const { container } = render(
      <AppShell>
        <div>Body</div>
      </AppShell>,
    );

    const nav = container.querySelector("header nav");
    expect(nav).not.toBeNull();
    expect(nav?.className).toContain("gap-4");
    expect(nav?.className).toContain("text-xs");
    expect(nav?.className).toContain("whitespace-nowrap");

    for (const label of [
      "Home",
      "What We Do",
      "Federal Compliance",
      "Winback Calculator",
      "Plans & Pricing",
      "Contact",
      "Test Live Browser Demo",
      "Apply for Onboarding ($2,500)",
    ]) {
      const items = screen.getAllByText(label);
      expect(items.length).toBeGreaterThan(0);
      expect(items[0]?.className).toContain("whitespace-nowrap");
    }
  });

  it("3a. Opens closer calls with the exact natural greeting and caps closer LLM replies to 2 sentences & max_tokens: 70 without Lemon Squeezy text", async () => {
    const opening = await invokeNikoBrain({
      persona: "demo",
      mode: "demo_roleplay",
      context: "Visitor: David Kim. Agency: Summit Life.",
      messages: [{ role: "user", content: "__DEMO_OPENING_GREETING__" }],
    });

    expect(opening.reply).toBe(
      "Hey David Kim, I'm Niko—how many aged insurance leads are sitting untouched in your CRM right now?",
    );

    saveAdminSecretField("GROQ_API_KEY", "gsk_test_closer_limit_123456");
    const sentPayloads: Array<{ max_tokens?: number }> = [];
    globalThis.fetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      sentPayloads.push(JSON.parse(String(init?.body ?? "{}")) as { max_tokens?: number });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              message: {
                content:
                  "One closed policy pays back the $2,500 setup plus 10 free qualified transfers with a full refund guarantee. You can launch via Lemon Squeezy checkout right now. This third sentence must be trimmed automatically.",
              },
            },
          ],
        }),
      };
    }) as unknown as typeof fetch;

    const reply = await invokeNikoBrain({
      persona: "demo",
      mode: "demo_roleplay",
      context: "Visitor: David Kim. Agency: Summit Life.",
      messages: [
        { role: "assistant", content: opening.reply },
        { role: "user", content: "Is the $2,500 setup worth it?" },
      ],
    });

    expect(sentPayloads[0]?.max_tokens).toBe(70);
    expect(reply.reply).not.toMatch(/lemon\s*squeezy/i);
    expect(reply.reply).toContain("Enterprise Launch");
    expect(reply.reply).not.toContain("third sentence");
    expect(reply.reply.split(/(?<=[.!?])\s+/).length).toBeLessThanOrEqual(2);
  });

  it("3b. Auto-sends DemoCallCard speech recognition transcripts after 1.5s pause and routes landing closer audio through /api/public/landing-tts", async () => {
    vi.useFakeTimers();

    type MockRecInstance = {
      continuous: boolean;
      interimResults: boolean;
      lang: string;
      onresult:
        ((ev: { results: Array<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
      onerror: ((ev?: { error?: string }) => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
    };

    const instances: MockRecInstance[] = [];
    class MockSpeechRecognition implements MockRecInstance {
      continuous = false;
      interimResults = false;
      lang = "en-US";
      onresult: MockRecInstance["onresult"] = null;
      onerror: MockRecInstance["onerror"] = null;
      onend: MockRecInstance["onend"] = null;
      start = vi.fn();
      stop = vi.fn(() => {
        this.onend?.();
      });
      constructor() {
        instances.push(this);
      }
    }

    vi.stubGlobal("SpeechRecognition", MockSpeechRecognition);
    const playSpy = vi.fn().mockResolvedValue(undefined);
    class MockAudio {
      src: string;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      pause = vi.fn();
      currentTime = 0;
      play = playSpy;
      constructor(src = "") {
        this.src = src;
      }
    }
    vi.stubGlobal("Audio", MockAudio);

    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (String(url) === "/api/public/landing-tts") {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            mimeType: "audio/mp3",
            voiceId: "ErXwobaYiN019PkySvjV",
            base64Audio: "SUQz",
          }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    speakNikoVoice("Hey David, how many aged leads do you have?", "demo_roleplay");
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/public/landing-tts",
      expect.objectContaining({ method: "POST" }),
    );
    expect(playSpy).toHaveBeenCalled();

    const { DemoCallCard } = await import("@/components/landing/DemoCallCard");
    render(<DemoCallCard />);

    fireEvent.change(screen.getByLabelText(/Your Name/i), { target: { value: "David" } });
    fireEvent.change(screen.getByLabelText(/Agency Name/i), { target: { value: "Apex Life" } });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Start 3–5 Min Closer Call with Niko/i }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(
      screen.getByText(
        "Hey David, I'm Niko—how many aged insurance leads are sitting untouched in your CRM right now?",
      ),
    ).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: /Start Speaking/i }));
    const rec = instances[0];
    expect(rec).toBeDefined();

    act(() => {
      rec?.onresult?.({
        results: [{ isFinal: true, 0: { transcript: "We have three thousand aged term leads" } }],
      });
    });

    await act(async () => {
      vi.advanceTimersByTime(1550);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(rec?.stop).toHaveBeenCalled();
    expect(screen.getByText("We have three thousand aged term leads")).toBeDefined();

    // Also verify landing-tts server route enforces Antoni ErXwobaYiN019PkySvjV
    const landingTtsSrc = readFileSync(
      resolve(process.cwd(), "src/routes/api/public/landing-tts.ts"),
      "utf-8",
    );
    expect(landingTtsSrc).toContain(
      'const LANDING_CLOSER_ELEVENLABS_VOICE_ID = "ErXwobaYiN019PkySvjV"',
    );
    expect(landingTtsSrc).toContain('createFileRoute("/api/public/landing-tts")');
  });

  it("4. Advances Agency Sign Up to $2,500 Checkout & 24-Hour Approval Confirmation without 'Unable to authenticate.' and rejects wrong password on existing account", async () => {
    const { AppShell } = await import("@/components/AppShell");
    render(
      <AppShell>
        <div>Landing Content</div>
      </AppShell>,
    );

    const applyButtons = screen.getAllByRole("button", {
      name: /Apply for Onboarding \(\$2,500\)/i,
    });
    fireEvent.click(applyButtons[0]!);

    fireEvent.change(screen.getByLabelText(/Work email/i), {
      target: { value: "founder@apexinsurance.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "StrongPass123" },
    });
    fireEvent.click(screen.getByLabelText(/TCPA & Calling Window/i));
    fireEvent.click(screen.getByLabelText(/Transfer Policy/i));
    fireEvent.click(screen.getByLabelText(/Client Indemnification/i));

    // Case A: signUp returns email-confirmation pending state -> seamless intake + $2,500 Checkout Confirmation
    mockSignUp.mockResolvedValueOnce({
      data: { user: { id: "new-user-1", identities: [{ id: "id-1" }] }, session: null },
      error: null,
    });
    mockSignInWithPassword.mockResolvedValueOnce({
      data: { session: null },
      error: { message: "Email not confirmed" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Continue with Work Email/i }));

    expect(
      await screen.findByText(/\$2,500 Checkout & 24-Hour Approval Confirmation/i),
    ).toBeDefined();
    expect(mockSubmitWaitlistInquiry).toHaveBeenCalledWith({
      data: expect.objectContaining({ email: "founder@apexinsurance.com" }),
    });
    expect(toast.error).not.toHaveBeenCalledWith("Unable to authenticate.");

    // Case B: Existing user with wrong password must NOT bypass auth
    fireEvent.click(screen.getByRole("button", { name: /Already verified\? Sign In/i }));
    fireEvent.click(screen.getByRole("button", { name: /Create an account/i }));

    fireEvent.change(screen.getByLabelText(/Work email/i), {
      target: { value: "existing@apexinsurance.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "WrongPass123" },
    });

    mockSignUp.mockResolvedValueOnce({
      data: { user: { id: "existing-1", identities: [] }, session: null },
      error: { message: "User already registered" },
    });
    mockSignInWithPassword.mockResolvedValueOnce({
      data: { session: null },
      error: { message: "Invalid login credentials" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Continue with Work Email/i }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "An account with this email already exists. Switch to Sign In or click Forgot password?",
      );
    });
  });
});
