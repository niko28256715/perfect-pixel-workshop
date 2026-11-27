import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const LANDING_CLOSER_ELEVENLABS_VOICE_ID = "ErXwobaYiN019PkySvjV"; // Antoni — Landing Page Consultative Closer
const MAX_REQUEST_BYTES = 2048;
const WINDOW_MS = 10 * 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 30;

const ipBuckets = new Map<string, { count: number; resetAt: number }>();

const requestSchema = z.object({
  text: z.string().trim().min(1).max(600),
});

function sanitizeSpokenText(raw: string): string {
  return raw
    .replace(/PROPOSAL:.*$/gims, "")
    .replace(/\bOPEN_CHECKOUT\b/g, "")
    .replace(/[*#_~`()]/g, "")
    .replace(/\[/g, "")
    .replace(/\]/g, "")
    .replace(/^\s*[-•*]\s+/gm, "")
    .replace(/^(James|Sophia|Ava|Niko|Hermes|Closer|Assistant):\s*/i, "")
    .trim();
}

function checkRateLimit(subject: string): boolean {
  const now = Date.now();
  const entry = ipBuckets.get(subject);
  if (!entry || entry.resetAt <= now) {
    if (ipBuckets.size > 500) {
      for (const [k, v] of ipBuckets.entries()) {
        if (v.resetAt <= now) ipBuckets.delete(k);
      }
    }
    ipBuckets.set(subject, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  if (entry.count >= MAX_REQUESTS_PER_WINDOW) {
    return false;
  }
  entry.count += 1;
  return true;
}

async function resolveServerElevenLabsKey(): Promise<string> {
  const envKey = process.env["ELEVENLABS_API_KEY"]?.trim();
  if (envKey) return envKey;

  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const secretsClient = supabaseAdmin as unknown as {
      from: (table: string) => {
        select: (cols: string) => {
          eq: (
            col: string,
            val: string,
          ) => {
            maybeSingle: () => Promise<{
              data: { value?: string; secret_value?: string } | null;
              error: unknown;
            }>;
          };
        };
      };
    };
    const { data, error } = await secretsClient
      .from("admin_secrets")
      .select("value")
      .eq("key", "ELEVENLABS_API_KEY")
      .maybeSingle();
    if (!error && data) {
      return (data.value ?? data.secret_value ?? "").trim();
    }
  } catch {
    // Non-fatal fallback when admin_secrets is unavailable
  }
  return "";
}

export const Route = createFileRoute("/api/public/landing-tts")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const raw = await request.text();
        if (raw.length > MAX_REQUEST_BYTES) {
          return Response.json(
            { error: "Text payload exceeds landing TTS limit." },
            { status: 413, headers: { "Cache-Control": "no-store" } },
          );
        }

        let parsed: z.infer<typeof requestSchema>;
        try {
          parsed = requestSchema.parse(JSON.parse(raw));
        } catch {
          return Response.json(
            { error: "Valid spoken text (1-600 chars) is required." },
            { status: 400, headers: { "Cache-Control": "no-store" } },
          );
        }

        const ip =
          request.headers.get("cf-connecting-ip") ||
          request.headers.get("x-forwarded-for") ||
          "preview";
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip));
        const subject = Array.from(new Uint8Array(digest), (b) =>
          b.toString(16).padStart(2, "0"),
        ).join("");
        if (!checkRateLimit(subject)) {
          return Response.json(
            { error: "Voice synthesis rate limit reached. Please try again shortly." },
            { status: 429, headers: { "Cache-Control": "no-store" } },
          );
        }

        const cleanText = sanitizeSpokenText(parsed.text);
        if (!cleanText) {
          return Response.json(
            { error: "Spoken text is empty after sanitization." },
            { status: 400, headers: { "Cache-Control": "no-store" } },
          );
        }

        const apiKey = await resolveServerElevenLabsKey();
        if (!apiKey) {
          return Response.json(
            { error: "Landing neural voice key is not configured." },
            { status: 503, headers: { "Cache-Control": "no-store" } },
          );
        }

        try {
          const response = await fetch(
            `https://api.elevenlabs.io/v1/text-to-speech/${LANDING_CLOSER_ELEVENLABS_VOICE_ID}?output_format=mp3_44100_128`,
            {
              method: "POST",
              headers: {
                "xi-api-key": apiKey,
                Accept: "audio/mpeg",
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                text: cleanText,
                model_id: "eleven_turbo_v2_5",
                voice_settings: {
                  stability: 0.42,
                  similarity_boost: 0.82,
                  style: 0.35,
                  speed: 1.01,
                },
              }),
              signal: AbortSignal.timeout(9000),
            },
          );

          if (!response.ok) {
            return Response.json(
              { error: `Voice provider returned status ${response.status}.` },
              { status: 502, headers: { "Cache-Control": "no-store" } },
            );
          }

          const audio = Buffer.from(await response.arrayBuffer());
          return Response.json(
            {
              mimeType: "audio/mp3",
              voiceId: LANDING_CLOSER_ELEVENLABS_VOICE_ID,
              base64Audio: audio.toString("base64"),
            },
            { status: 200, headers: { "Cache-Control": "no-store" } },
          );
        } catch {
          return Response.json(
            { error: "Voice synthesis request failed." },
            { status: 502, headers: { "Cache-Control": "no-store" } },
          );
        }
      },
    },
  },
});
