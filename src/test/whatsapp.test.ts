import { afterEach, describe, expect, it, vi } from "vitest";
import { sendWhatsAppNotification } from "@/lib/whatsapp";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("WhatsApp delivery reporting", () => {
  it("does not report success when delivery credentials are missing", async () => {
    vi.stubEnv("TWILIO_ACCOUNT_SID", "");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "");
    vi.stubEnv("TWILIO_WHATSAPP_NUMBER", "");
    vi.stubEnv("TWILIO_FROM_NUMBER", "");

    await expect(
      sendWhatsAppNotification({ to: "+14155550123", body: "Approval pending." }),
    ).resolves.toEqual({
      success: false,
      message: "WhatsApp delivery is not configured.",
    });
  });

  it("rejects an incomplete WhatsApp destination instead of reporting a formatted message as sent", async () => {
    vi.stubEnv("TWILIO_ACCOUNT_SID", "test-account");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "test-token");
    vi.stubEnv("TWILIO_WHATSAPP_NUMBER", "+14155550100");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const result = await sendWhatsAppNotification({ to: "+94", body: "Approval pending." });

    expect(result.success).toBe(false);
    expect(result.message).toMatch(/complete E\.164/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports the provider response status on a failed delivery", async () => {
    vi.stubEnv("TWILIO_ACCOUNT_SID", "test-account");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "test-token");
    vi.stubEnv("TWILIO_WHATSAPP_NUMBER", "+14155550100");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 401 })));

    await expect(
      sendWhatsAppNotification({ to: "+14155550123", body: "Approval pending." }),
    ).resolves.toEqual({
      success: false,
      message: "WhatsApp delivery failed (401).",
    });
  });
});
