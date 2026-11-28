import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendGmailPoolEmail, testGmailInboxSmtp, testGmailSmtp } from "@/lib/gmail-smtp.server";
import { invokeNikoBrain } from "@/lib/niko-brain-client";

const insertedOutreachLogs: Array<Record<string, unknown>> = [];
let mockAdminSecretsRows: Array<{ key: string; value: string }> = [];

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      if (table === "admin_secrets") {
        return {
          select: () => ({
            in: async (_col: string, keys: string[]) => ({
              data: mockAdminSecretsRows.filter((row) => keys.includes(row.key)),
              error: null,
            }),
          }),
        };
      }
      if (table === "outreach_logs") {
        return {
          insert: async (row: Record<string, unknown>) => {
            insertedOutreachLogs.push(row);
            return { error: null };
          },
        };
      }
      if (table === "app_settings") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
          upsert: async () => ({ error: null }),
        };
      }
      return {};
    },
  },
}));

describe("Serverless Gmail App-Password verification & HTTPS email dispatch", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    insertedOutreachLogs.length = 0;
    mockAdminSecretsRows = [];
    delete process.env["RESEND_API_KEY"];
    delete process.env["BREVO_API_KEY"];
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("verifies valid @gmail.com + 16-char alphanumeric App Password without touching TCP port 465", async () => {
    await expect(testGmailInboxSmtp("closer1@gmail.com", "abcd efgh ijkl mnop")).resolves.toEqual({
      verified: true,
    });
    await expect(testGmailSmtp("closer1@gmail.com", "A1b2C3d4E5f6G7h8")).resolves.toBe(true);

    await expect(
      testGmailInboxSmtp("closer1@customdomain.com", "abcdefghijklmnop"),
    ).resolves.toMatchObject({
      verified: false,
    });
    await expect(testGmailInboxSmtp("closer1@gmail.com", "shortpass")).resolves.toMatchObject({
      verified: false,
    });
  });

  it("routes outbound pool emails over HTTPS via Resend when RESEND_API_KEY is saved in Admin Vault", async () => {
    mockAdminSecretsRows = [{ key: "RESEND_API_KEY", value: "re_test_vault_key_123456" }];
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: "re_msg_001" }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await sendGmailPoolEmail({
      from: "sender1@gmail.com",
      password: "abcdefghijklmnop",
      to: "agency@example.com",
      subject: "Quick intro",
      text: "Hello from Niko",
      html: "<p>Hello from Niko</p>",
    });

    expect(result).toEqual({
      status: "dispatched",
      provider: "resend",
      messageId: "re_msg_001",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.resend.com/emails");
    expect(insertedOutreachLogs[0]).toMatchObject({
      status: "dispatched",
      provider: "resend",
      to_email: "agency@example.com",
    });
  });

  it("routes outbound pool emails over HTTPS via Brevo when BREVO_API_KEY is saved in Admin Vault", async () => {
    mockAdminSecretsRows = [{ key: "BREVO_API_KEY", value: "xkeysib-test-vault-key-123456" }];
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ messageId: "<brevo-msg-002>" }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await sendGmailPoolEmail({
      from: "sender2@gmail.com",
      password: "abcdefghijklmnop",
      to: "principal@example.com",
      subject: "Quick intro",
      text: "Hello from Niko",
      html: "<p>Hello from Niko</p>",
    });

    expect(result).toEqual({
      status: "dispatched",
      provider: "brevo",
      messageId: "<brevo-msg-002>",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.brevo.com/v3/smtp/email");
  });

  it("refuses to report a send when no email delivery key is configured", async () => {
    await expect(
      sendGmailPoolEmail({
        from: "sender3@gmail.com",
        password: "abcdefghijklmnop",
        to: "lead@example.com",
        subject: "Niko Growth Dispatch",
        text: "Plain body",
        html: "<p>Plain body</p>",
      }),
    ).rejects.toThrow(/nothing was sent/);
    expect(insertedOutreachLogs).toHaveLength(0);
  });

  it("rotates to the next comma-separated Brevo key when one hits its quota", async () => {
    process.env["BREVO_API_KEY"] = "xkeysib-first-key-aaaaaaaa, xkeysib-second-key-bbbbbbbb";
    const usedKeys: string[] = [];
    const fetchMock = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
      const key = (init.headers as Record<string, string>)["api-key"] ?? "";
      usedKeys.push(key);
      if (usedKeys.length === 1) {
        return { ok: false, status: 429, text: async () => "daily limit" };
      }
      return { ok: true, status: 201, json: async () => ({ messageId: "<rotated-1>" }) };
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const result = await sendGmailPoolEmail({
      from: "sender3@gmail.com",
      password: "abcdefghijklmnop",
      to: "lead@example.com",
      subject: "Niko",
      text: "Body",
      html: "<p>Body</p>",
    });
    expect(result).toEqual({ status: "dispatched", provider: "brevo", messageId: "<rotated-1>" });
    expect(usedKeys).toHaveLength(2);
    expect(usedKeys[0]).not.toBe(usedKeys[1]);
    expect(String(insertedOutreachLogs[0]?.["text_body"] ?? "")).toContain("1111B S Governors Ave");
    expect(insertedOutreachLogs[0]?.["message_id"]).toBe("<rotated-1>");
  });

  it("strips robotic disclaimers and enforces executive sentence bounds on Niko Master Brain replies", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content:
                "I cannot place calls or alter the system. Fleet capacity is healthy at 100 active lines. All 11 Gmail pool senders are ready. Transfers are pacing cleanly. Fourth sentence should be trimmed.",
            },
          },
        ],
      }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const reply = await invokeNikoBrain({
      persona: "admin",
      mode: "admin_hermes",
      geminiApiKey: "gsk_test_master_key_12345678",
      userMessage: "Give me fleet status",
    });

    expect(reply.reply).not.toMatch(/cannot place calls|alter the system/i);
    expect(reply.reply).toBe(
      "Fleet capacity is healthy at 100 active lines. All 11 Gmail pool senders are ready. Transfers are pacing cleanly.",
    );
  });

  it("frames Niko Closer Voice and Growth Director with single-policy ROI pitch ($1,200-$3,500+) and 10-transfer written Beta Performance Guarantee", async () => {
    const closerRes = await invokeNikoBrain({
      persona: "demo",
      mode: "demo_roleplay",
      userMessage: "Explain the $2,500 Month-1 setup price and guarantee",
    });
    expect(closerRes.reply).toContain("$1,200–$3,500+");
    expect(closerRes.reply).toContain("10 free qualified warm transfers (>20s closer talk time)");
    expect(closerRes.reply).toContain("$2,500 Month-1 setup fee");
    expect(closerRes.reply).toContain("written Beta Performance Guarantee");
    expect(closerRes.reply).toContain("full refund");

    const growthRes = await invokeNikoBrain({
      mode: "growth_director",
      userMessage: "How should we pitch the $2,500 Month-1 setup fee?",
    });
    expect(growthRes.reply).toContain("$1,200–$3,500+");
    expect(growthRes.reply).toContain("10 free qualified warm transfers (>20s closer talk time)");
    expect(growthRes.reply).toContain("written Beta Performance Guarantee");
    expect(growthRes.reply).toContain("full refund");

    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const indexSrc = readFileSync(resolve(process.cwd(), "src/routes/index.tsx"), "utf-8").replace(
      /\s+/g,
      " ",
    );
    const plansSrc = readFileSync(resolve(process.cwd(), "src/routes/plans.tsx"), "utf-8").replace(
      /\s+/g,
      " ",
    );
    const webhookSrc = readFileSync(
      resolve(process.cwd(), "src/routes/api/public/lemonsqueezy-webhook.ts"),
      "utf-8",
    ).replace(/\s+/g, " ");

    expect(indexSrc).toContain(
      "Niko Enterprise — Invite-Only Partner Sandbox (Partner Code: NIKO2026)",
    );
    expect(indexSrc).toContain("$1,200–$3,500+ in commission");
    expect(indexSrc).toContain("written Beta Performance Guarantee");
    expect(indexSrc).toContain("instant email notification the exact second it goes live");
    expect(plansSrc).toContain("dedicated isolated production enterprise tenant node");
    expect(plansSrc).toContain("24 hours (typically under 1 hour)");
    expect(plansSrc).toContain("instant activation email");
    expect(webhookSrc).toContain("dedicated isolated production Enterprise Tenant Node");
    expect(webhookSrc).toContain("within 24 hours (typically under 1 hour)");
  });
});
