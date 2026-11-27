import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type AdminRpcContext = {
  supabase: {
    rpc: (
      fn: "has_role",
      args: { _user_id: string; _role: "admin" | "user" },
    ) => PromiseLike<{ data: boolean | null; error: unknown }>;
  };
  userId: string;
};

async function assertAdmin(ctx: AdminRpcContext) {
  const { data, error } = await ctx.supabase.rpc("has_role", {
    _user_id: ctx.userId,
    _role: "admin",
  });
  if (error || !data) throw new Error("Only the Super-Admin can use Niko's reserved voice.");
}

export const OPENAI_VOICES: Record<string, string> = {
  james: "verse",
  sophia: "coral",
  ava: "shimmer",
  marcus: "ash",
  elena: "sage",
  assistant: "alloy",
  closer: "fable",
  niko: "onyx",
  hermes: "echo",
  growth_director: "echo",
};

export const ELEVENLABS_VOICES: Record<string, string> = {
  james: "N2lVS1w4EtoT3dr4eOWO",
  sophia: "MF3mGyEYCl7XYWbV9V6O",
  ava: "EXAVITQu4vr4xnSDxMaL",
  marcus: "IKne3meq5aSn9XLyUdCD",
  elena: "XB0fDUnXU5powFXDhCwa",
  assistant: "21m00Tcm4TlvDq8ikWAM",
  closer: "ErXwobaYiN019PkySvjV",
  niko: "pNInz6obpgDQGcFmaJgB",
  hermes: "TxGEqnHWrfWFTfGW9XjX",
  growth_director: "TxGEqnHWrfWFTfGW9XjX",
};

const EASYVOICE_VOICES: Record<string, string> = {
  james: "am_adam",
  sophia: "af_bella",
  ava: "af_heart",
  marcus: "am_michael",
  elena: "af_nicole",
  assistant: "af_sky",
  closer: "am_adam",
  niko: "bm_george",
  hermes: "bm_daniel",
  growth_director: "bm_daniel",
};

const VOICE_SPEEDS: Record<string, number> = {
  james: 1,
  sophia: 0.98,
  ava: 1.03,
  marcus: 1.02,
  elena: 0.99,
  closer: 1.01,
  assistant: 1.0,
  niko: 0.94,
  hermes: 1.05,
  growth_director: 1.05,
};

export const GEMINI_VOICES: Record<string, string> = {
  james: "Charon",
  sophia: "Aoede",
  ava: "Zephyr",
  marcus: "Orus",
  elena: "Leda",
  assistant: "Kore",
  niko: "Fenrir",
  hermes: "Iapetus",
  prospect: "Puck",
};

// Natural-language delivery direction: Persuasive Senior Closer inflection & distinct Admin/Growth profiles
const GEMINI_STYLE: Record<string, string> = {
  ava: "Say this with persuasive senior closer warmth, natural human inflection, crisp confidence, and smooth conversational rhythm",
  james:
    "Say this with warm baritone senior underwriting authority, persuasive natural inflection, steady conversational cadence, zero hesitation",
  sophia:
    "Say this with persuasive senior closer clarity, warm human inflection, empathetic yet direct family protection authority",
  marcus:
    "Say this with persuasive senior advisor confidence, warm human inflection, natural pacing and institutional poise",
  elena:
    "Say this with persuasive empathetic closer warmth, natural human inflection, reassuring and articulate delivery",
  closer:
    "Say this as an energetic, persuasive enterprise sales closer with warm human inflection and executive conviction",
  assistant: "Speak in a neutral, clear, non-sales in-app assistant voice",
  niko: "Say this with sharp executive director command, commanding and succinct, high-level operations authority",
  hermes:
    "Say this with sharp, analytical growth director precision, clear executive urgency, distinct from master baritone",
  growth_director:
    "Say this with sharp, analytical growth director precision, clear executive urgency, distinct from master baritone",
  prospect:
    "Say this like an ordinary busy American customer answering their phone, casual and natural",
};

function pcmToWav(pcm: Buffer, sampleRate = 24000): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * 2;
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export const generateNeuralVoice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      voiceId: z.enum([
        "james",
        "sophia",
        "ava",
        "marcus",
        "elena",
        "closer",
        "assistant",
        "niko",
        "hermes",
        "growth_director",
        "prospect",
      ]),
      text: z.string().trim().min(1).max(4000),
      provider: z.enum(["auto", "easyvoice", "gemini", "openai", "elevenlabs"]),
      apiKey: z.string().trim().max(256).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    if (
      data.voiceId === "niko" ||
      data.voiceId === "hermes" ||
      data.voiceId === "growth_director"
    ) {
      await assertAdmin(context);
    }
    const { voiceId, text } = data;
    const provider =
      data.provider === "auto"
        ? process.env["ELEVENLABS_API_KEY"]?.trim()
          ? "elevenlabs"
          : process.env["OPENAI_API_KEY"]?.trim()
            ? "openai"
            : process.env["GEMINI_API_KEY"]?.trim()
              ? "gemini"
              : null
        : data.provider;
    if (!provider) {
      throw new Error("No neural voice provider is configured; browser speech is available.");
    }
    let apiKey =
      (data.provider === "auto" ? undefined : data.apiKey?.trim()) ||
      (provider === "easyvoice"
        ? process.env["EASYVOICE_API_KEY"]?.trim()
        : provider === "gemini"
          ? process.env["GEMINI_API_KEY"]?.trim()
          : provider === "openai"
            ? process.env["OPENAI_API_KEY"]?.trim()
            : process.env["ELEVENLABS_API_KEY"]?.trim());
    if (!apiKey && (provider === "elevenlabs" || provider === "openai" || provider === "gemini")) {
      const secretKeyName =
        provider === "elevenlabs"
          ? "ELEVENLABS_API_KEY"
          : provider === "openai"
            ? "OPENAI_API_KEY"
            : "GEMINI_API_KEY";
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
        const { data: vaultRow } = await secretsClient
          .from("admin_secrets")
          .select("value")
          .eq("key", secretKeyName)
          .maybeSingle();
        const resolved = (vaultRow?.value ?? vaultRow?.secret_value ?? "").trim();
        if (resolved) apiKey = resolved;
      } catch {
        // Ignore vault read error
      }
    }
    const cleanText = text
      .replace(/PROPOSAL:.*$/gims, "")
      .replace(/[*#_~`()]/g, "")
      .replace(/\[/g, "")
      .replace(/\]/g, "")
      .replace(/^\s*[-•*]\s+/gm, "")
      .replace(/^(James|Sophia|Ava|Niko|Hermes|Agent|Assistant):\s*/i, "")
      .trim();

    if (!cleanText) {
      throw new Error("Text is empty");
    }

    if (!apiKey) {
      throw new Error(
        provider === "easyvoice"
          ? "No EasyVoice API key detected. Please add a key in the Admin Vault or switch to 'Browser voice' for $0 free playback."
          : "A TTS API key is required.",
      );
    }

    if (provider === "gemini") {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                parts: [{ text: `${GEMINI_STYLE[voiceId] ?? GEMINI_STYLE["niko"]}: ${cleanText}` }],
              },
            ],
            generationConfig: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: GEMINI_VOICES[voiceId] },
                },
              },
            },
          }),
        },
      );
      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw new Error(`Gemini TTS error (${response.status}): ${detail.slice(0, 160)}`);
      }
      const payload = (await response.json()) as {
        candidates?: { content?: { parts?: { inlineData?: { data?: string } }[] } }[];
      };
      const audioBase64 = payload.candidates?.[0]?.content?.parts?.find(
        (part) => part.inlineData?.data,
      )?.inlineData?.data;
      if (!audioBase64) throw new Error("Gemini TTS returned no audio data.");
      const wav = pcmToWav(Buffer.from(audioBase64, "base64"));
      return { mimeType: "audio/wav", base64Audio: wav.toString("base64") };
    }

    const elevenLabsVoiceId = ELEVENLABS_VOICES[voiceId];
    if (provider === "elevenlabs" && (!elevenLabsVoiceId || elevenLabsVoiceId.length !== 20)) {
      throw new Error(`No valid 20-character ElevenLabs voice ID is configured for "${voiceId}".`);
    }

    const endpoint =
      provider === "easyvoice"
        ? "https://easyvoice.ae/api/v1/audio/speech"
        : provider === "openai"
          ? "https://api.openai.com/v1/audio/speech"
          : `https://api.elevenlabs.io/v1/text-to-speech/${elevenLabsVoiceId}?output_format=mp3_44100_128`;
    const targetSpeed = VOICE_SPEEDS[voiceId] ?? 1.15;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        ...(provider === "elevenlabs"
          ? { "xi-api-key": apiKey, Accept: "audio/mpeg" }
          : { Authorization: `Bearer ${apiKey}` }),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(
        provider === "easyvoice"
          ? {
              model: "kokoro-82m",
              input: cleanText,
              voice: EASYVOICE_VOICES[voiceId] || EASYVOICE_VOICES["niko"],
              speed: targetSpeed,
            }
          : provider === "openai"
            ? {
                model: "gpt-4o-mini-tts",
                voice: OPENAI_VOICES[voiceId] || OPENAI_VOICES["james"],
                input: cleanText,
                speed: targetSpeed,
                response_format: "mp3",
              }
            : {
                text: cleanText,
                model_id: "eleven_turbo_v2_5",
                voice_settings: {
                  stability: 0.42,
                  similarity_boost: 0.82,
                  style: 0.35,
                  speed: targetSpeed,
                },
              },
      ),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`TTS provider error (${response.status}): ${detail.slice(0, 160)}`);
    }

    const audio = Buffer.from(await response.arrayBuffer());

    return {
      mimeType: "audio/mp3",
      base64Audio: audio.toString("base64"),
    };
  });
