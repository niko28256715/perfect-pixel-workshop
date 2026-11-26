import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  createSandboxSipMediaGateway,
  createSipMediaGatewayAdapter,
  createSipMediaGatewayFromEnv,
  SipGatewayConfigurationError,
  SipGatewayRequestError,
  verifyVoiceWebhookSignature,
} from "@/lib/sip-gateway";

const dialRequest = {
  tenantId: "tenant-1",
  sipTrunkUri: "sips:agency@example.com",
  fromNumber: "+12025550123",
  toNumber: "+12025550124",
  leadId: "lead-1",
  voiceId: "ava",
};

describe("SipMediaGatewayAdapter", () => {
  it("uses deterministic, non-billable sandbox results", async () => {
    const gateway = createSandboxSipMediaGateway();
    const firstCall = await gateway.dial(dialRequest);
    const secondCall = await gateway.dial(dialRequest);

    expect(firstCall).toEqual(secondCall);
    expect(firstCall.status).toBe("sandbox_queued");
    await expect(
      gateway.transfer({
        callId: "sandbox-call",
        closerPhone: "+12025550125",
        whisperText: "Warm transfer preview",
      }),
    ).resolves.toEqual({
      bridged: false,
      billableTransferCount: 0,
      paywallLocked: false,
    });
  });

  it("defaults to sandbox outside production and requires live configuration in production", async () => {
    await expect(
      createSipMediaGatewayFromEnv({ NODE_ENV: "development" }).dial(dialRequest),
    ).resolves.toMatchObject({ status: "sandbox_queued" });
    expect(() =>
      createSipMediaGatewayFromEnv({ NODE_ENV: "production", VOICE_GATEWAY_MODE: "live" }),
    ).toThrow(SipGatewayConfigurationError);
  });

  it("sends validated live requests to the configured gateway", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ callId: "remote-call-1", status: "queued" }));
    const gateway = createSipMediaGatewayAdapter({
      mode: "live",
      baseUrl: "https://voice.example.test",
      apiKey: "test-api-key",
      fetcher,
    });

    await expect(gateway.dial(dialRequest)).resolves.toEqual({
      callId: "remote-call-1",
      status: "queued",
    });
    expect(fetcher).toHaveBeenCalledWith(
      new URL("https://voice.example.test/api/voice/dial"),
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          authorization: "Bearer test-api-key",
        }),
      }),
    );
  });

  it("surfaces provider errors and rejects invalid call numbers", async () => {
    const gateway = createSipMediaGatewayAdapter({
      mode: "live",
      baseUrl: "https://voice.example.test",
      apiKey: "test-api-key",
      fetcher: vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 429 })),
    });
    await expect(gateway.dial(dialRequest)).rejects.toBeInstanceOf(SipGatewayRequestError);
    await expect(gateway.dial({ ...dialRequest, toNumber: "555-0124" })).rejects.toThrow();
  });
});

describe("verifyVoiceWebhookSignature", () => {
  it("accepts a matching HMAC-SHA256 signature and rejects tampering", async () => {
    const body = JSON.stringify({ callId: "call-1", event: "call.started" });
    const signature = createHmac("sha256", "webhook-secret").update(body).digest("hex");

    await expect(
      verifyVoiceWebhookSignature(body, `sha256=${signature}`, "webhook-secret"),
    ).resolves.toBe(true);
    await expect(
      verifyVoiceWebhookSignature(`${body} `, `sha256=${signature}`, "webhook-secret"),
    ).resolves.toBe(false);
    await expect(verifyVoiceWebhookSignature(body, "invalid", "webhook-secret")).resolves.toBe(
      false,
    );
  });
});
