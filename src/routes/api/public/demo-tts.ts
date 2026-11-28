import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

// Landing-page closer voice: ElevenLabs Antoni, streamed server-side so the key never reaches the browser.
const CLOSER_VOICE_ID = "ErXwobaYiN019PkySvjV";
const BodySchema = z.object({ text: z.string().trim().min(1).max(400) });

async function resolveElevenLabsKey(): Promise<string> {
  const envKey = process.env["ELEVENLABS_API_KEY"]?.trim();
  if (envKey) return envKey;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const client = supabaseAdmin as unknown as {
      from: (t: string) => {
        select: (c: string) => {
          eq: (
            col: string,
            v: string,
          ) => { maybeSingle: () => PromiseLike<{ data: { value?: string } | null }> };
        };
      };
    };
    const { data } = await client
      .from("admin_secrets")
      .select("value")
      .eq("key", "ELEVENLABS_API_KEY")
      .maybeSingle();
    return data?.value?.trim() ?? "";
  } catch {
    return "";
  }
}

export const Route = createFileRoute("/api/public/demo-tts")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // Same-origin only: the closer card on our own landing page is the only intended caller.
        const origin = request.headers.get("origin");
        if (origin && origin !== new URL(request.url).origin) {
          return new Response("Forbidden", { status: 403 });
        }
        let parsed: z.infer<typeof BodySchema>;
        try {
          parsed = BodySchema.parse(await request.json());
        } catch {
          return new Response("Invalid request", { status: 400 });
        }
        const apiKey = await resolveElevenLabsKey();
        if (!apiKey) return new Response("Voice not configured", { status: 503 });

        const upstream = await fetch(
          `https://api.elevenlabs.io/v1/text-to-speech/${CLOSER_VOICE_ID}/stream?output_format=mp3_44100_128`,
          {
            method: "POST",
            headers: { "xi-api-key": apiKey, "Content-Type": "application/json" },
            body: JSON.stringify({
              text: parsed.text,
              model_id: "eleven_turbo_v2_5",
              voice_settings: {
                stability: 0.42,
                similarity_boost: 0.82,
                style: 0.35,
                use_speaker_boost: true,
              },
            }),
            signal: AbortSignal.timeout(15_000),
          },
        );
        if (!upstream.ok || !upstream.body) {
          const err = await upstream.text().catch(() => "");
          console.error(`demo-tts ElevenLabs failed [${upstream.status}]: ${err.slice(0, 200)}`);
          return new Response("Voice unavailable", { status: 502 });
        }
        return new Response(upstream.body, {
          headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" },
        });
      },
    },
  },
});
