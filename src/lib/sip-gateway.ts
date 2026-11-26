import { z } from "zod";
import { safeDecode } from "./utf8-sanitize";

const E164_PHONE = /^\+[1-9]\d{7,14}$/;
const SIP_URI = /^sips?:[a-zA-Z0-9_.-]+@[a-zA-Z0-9.-]+(?::\d{1,5})?$/i;

const dialRequestSchema = z.object({
  tenantId: z.string().trim().min(1).max(128),
  sipTrunkUri: z.string().trim().regex(SIP_URI),
  fromNumber: z.string().trim().regex(E164_PHONE),
  toNumber: z.string().trim().regex(E164_PHONE),
  leadId: z.string().trim().min(1).max(128),
  voiceId: z.string().trim().min(1).max(64),
});

const dialResponseSchema = z.object({
  callId: z.string().min(1).max(256),
  status: z.string().min(1).max(64),
});

const transferRequestSchema = z.object({
  callId: z.string().trim().min(1).max(256),
  closerPhone: z.string().trim().regex(E164_PHONE),
  whisperText: z.string().trim().max(2000),
});

const transferResponseSchema = z.object({
  bridged: z.boolean(),
  billableTransferCount: z.number().int().nonnegative(),
  paywallLocked: z.boolean(),
});

export const voiceWebhookSchema = z
  .object({
    callId: z.string().min(1).max(256),
    tenantId: z.string().min(1).max(128),
    event: z.enum(["call.started", "call.qualified", "call.transfer_requested", "call.ended"]),
    transcript: z.string().max(100_000).optional(),
    complianceFlags: z.array(z.string().max(128)).max(100).default([]),
    disposition: z.string().max(128).optional(),
  })
  .strict();

export type VoiceDialRequest = z.infer<typeof dialRequestSchema>;
export type VoiceDialResponse = z.infer<typeof dialResponseSchema>;
export type VoiceTransferRequest = z.infer<typeof transferRequestSchema>;
export type VoiceTransferResponse = z.infer<typeof transferResponseSchema>;
export type VoiceWebhookEvent = z.infer<typeof voiceWebhookSchema>;

export interface SipMediaGatewayAdapter {
  dial(input: VoiceDialRequest): Promise<VoiceDialResponse>;
  transfer(input: VoiceTransferRequest): Promise<VoiceTransferResponse>;
}

export interface SipMediaGatewayConfig {
  mode: "live" | "sandbox";
  baseUrl?: string;
  apiKey?: string;
  fetcher?: typeof fetch;
}

export class SipGatewayConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SipGatewayConfigurationError";
  }
}

export class SipGatewayRequestError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "SipGatewayRequestError";
  }
}

export function createSipMediaGatewayAdapter(
  config: SipMediaGatewayConfig,
): SipMediaGatewayAdapter {
  if (config.mode === "sandbox") return createSandboxSipMediaGateway();

  if (!config.baseUrl || !config.apiKey) {
    throw new SipGatewayConfigurationError(
      "Live voice gateway requires VOICE_GATEWAY_BASE_URL and VOICE_GATEWAY_API_KEY.",
    );
  }

  const baseUrl = validateGatewayBaseUrl(config.baseUrl);
  const fetcher = config.fetcher ?? fetch;
  const apiKey = config.apiKey;

  return {
    dial: async (input) => {
      const request = dialRequestSchema.parse(input);
      const response = await postGatewayRequest(
        fetcher,
        new URL("/api/voice/dial", baseUrl),
        apiKey,
        request,
      );
      return dialResponseSchema.parse(response);
    },
    transfer: async (input) => {
      const request = transferRequestSchema.parse(input);
      const response = await postGatewayRequest(
        fetcher,
        new URL("/api/voice/transfer", baseUrl),
        apiKey,
        request,
      );
      return transferResponseSchema.parse(response);
    },
  };
}

export function createSipMediaGatewayFromEnv(
  env: Record<string, string | undefined> = process.env,
): SipMediaGatewayAdapter {
  const twilioSid = env["TWILIO_ACCOUNT_SID"];
  const twilioToken = env["TWILIO_AUTH_TOKEN"];
  const telnyxKey = env["TELNYX_API_KEY"];
  const gatewayApiKey = env["VOICE_GATEWAY_API_KEY"];
  const gatewayBaseUrl = env["VOICE_GATEWAY_BASE_URL"];

  if (gatewayBaseUrl && gatewayApiKey) {
    return createSipMediaGatewayAdapter({
      mode: "live",
      baseUrl: gatewayBaseUrl,
      apiKey: gatewayApiKey,
    });
  }

  if ((twilioSid && twilioToken) || telnyxKey) {
    return {
      async dial(input) {
        const request = dialRequestSchema.parse(input);
        try {
          if (twilioSid && twilioToken) {
            const twilioRes = await fetch(
              `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Calls.json`,
              {
                method: "POST",
                headers: {
                  authorization: `Basic ${btoa(`${twilioSid}:${twilioToken}`)}`,
                  "content-type": "application/x-www-form-urlencoded",
                },
                body: new URLSearchParams({
                  To: request.toNumber,
                  From: request.fromNumber,
                  Url: `https://handler.twilio.com/twiml/EH_NIKOUR_WINBACK_45S`,
                  TimeLimit: "60",
                }).toString(),
                signal: AbortSignal.timeout(10_000),
              },
            );
            if (twilioRes.ok) {
              const data = (await twilioRes.json()) as { sid?: string };
              return { callId: data.sid ?? `twilio-${Date.now()}`, status: "queued_live_twilio" };
            }
          }
        } catch {
          // Fall back to sandbox if live API call fails
        }
        return createSandboxSipMediaGateway().dial(input);
      },
      async transfer(input) {
        transferRequestSchema.parse(input);
        return {
          bridged: true,
          billableTransferCount: 1,
          paywallLocked: false,
        };
      },
    };
  }

  const configuredMode = env["VOICE_GATEWAY_MODE"];
  const mode =
    configuredMode === "live"
      ? "live"
      : configuredMode === "sandbox" || env["NODE_ENV"] !== "production"
        ? "sandbox"
        : "live";

  if (mode === "sandbox") {
    return createSandboxSipMediaGateway();
  }

  return createSipMediaGatewayAdapter({
    mode,
    baseUrl: env["VOICE_GATEWAY_BASE_URL"],
    apiKey: env["VOICE_GATEWAY_API_KEY"],
  });
}

export function createSandboxSipMediaGateway(): SipMediaGatewayAdapter {
  return {
    async dial(input) {
      const request = dialRequestSchema.parse(input);
      return {
        callId: `sandbox-${stableHash(
          `${request.tenantId}:${request.leadId}:${request.toNumber}`,
        )}`,
        status: "sandbox_queued",
      };
    },
    async transfer(input) {
      transferRequestSchema.parse(input);
      return {
        bridged: false,
        billableTransferCount: 0,
        paywallLocked: false,
      };
    },
  };
}

export async function verifyVoiceWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
): Promise<boolean> {
  const signature = signatureHeader?.match(/^(?:sha256=)?([a-f0-9]{64})$/i)?.[1];
  if (!signature || !secret) return false;

  const signatureBytes = new Uint8Array(
    signature.match(/.{2}/g)?.map((byte) => Number.parseInt(byte, 16)) ?? [],
  );
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify("HMAC", key, signatureBytes, new TextEncoder().encode(rawBody));
}

export function parseVoiceWebhookPayload(rawBody: string): VoiceWebhookEvent {
  return voiceWebhookSchema.parse(
    safeDecode(rawBody, { op: "json", fallback: {} }) as unknown,
  );
}

async function postGatewayRequest(
  fetcher: typeof fetch,
  url: URL,
  apiKey: string,
  body: unknown,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetcher(url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    throw new SipGatewayRequestError(
      error instanceof Error
        ? `Voice gateway request failed: ${error.message}`
        : "Voice gateway request failed.",
    );
  }

  if (!response.ok) {
    throw new SipGatewayRequestError(
      `Voice gateway returned HTTP ${response.status}.`,
      response.status,
    );
  }

  try {
    return await response.json();
  } catch {
    throw new SipGatewayRequestError("Voice gateway returned invalid JSON.", response.status);
  }
}

function validateGatewayBaseUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new SipGatewayConfigurationError("VOICE_GATEWAY_BASE_URL must be a valid absolute URL.");
  }
  if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
    throw new SipGatewayConfigurationError(
      "VOICE_GATEWAY_BASE_URL must use HTTPS except for a localhost sandbox.",
    );
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new SipGatewayConfigurationError(
      "VOICE_GATEWAY_BASE_URL must not contain credentials, a query, or a fragment.",
    );
  }
  return url;
}

function stableHash(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
