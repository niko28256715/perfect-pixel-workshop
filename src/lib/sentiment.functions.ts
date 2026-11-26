import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { VoiceId } from "./cadence";

export type SentimentLevel = "low" | "medium" | "high";

export interface UtteranceAnalysis {
  confidence: number;
  frustration: SentimentLevel;
  buyingIntent: SentimentLevel;
  source: "transformer" | "heuristic";
}

const modelResultSchema = z.object({
  confidence: z.number().min(0).max(100),
  frustration: z.enum(["low", "medium", "high"]),
  buyingIntent: z.enum(["low", "medium", "high"]),
});

const FRUSTRATION_SIGNALS = [
  /\b(angry|annoyed|frustrated|upset|furious|irritated|fed up|stop calling|leave me alone)\b/i,
  /\b(waste of time|ridiculous|unacceptable|not listening|scam)\b/i,
];
const MODERATE_FRUSTRATION_SIGNALS = [
  /\b(not interested|busy|already have|don't want|do not want|why are you)\b/i,
  /[!?]{2,}/,
];
const HIGH_INTENT_SIGNALS = [
  /\b(send|text|compare|comparison|quote|price|premium|coverage|deductible)\b/i,
  /\b(yes|sure|okay|sounds good|interested|how much|what would)\b/i,
];
const MEDIUM_INTENT_SIGNALS = [
  /\b(maybe|possibly|tell me|explain|what if|could you)\b/i,
  /\b(vehicle|mileage|renewal|policy|carrier)\b/i,
];

function countMatches(text: string, patterns: RegExp[]): number {
  return patterns.reduce((count, pattern) => count + Number(pattern.test(text)), 0);
}

export function analyzeUtteranceLocally(text: string): UtteranceAnalysis {
  const frustration = countMatches(text, FRUSTRATION_SIGNALS);
  const moderateFrustration = countMatches(text, MODERATE_FRUSTRATION_SIGNALS);
  const highIntent = countMatches(text, HIGH_INTENT_SIGNALS);
  const mediumIntent = countMatches(text, MEDIUM_INTENT_SIGNALS);
  const frustrationLevel: SentimentLevel =
    frustration >= 2 ? "high" : frustration === 1 || moderateFrustration >= 2 ? "medium" : "low";
  const intentLevel: SentimentLevel =
    highIntent >= 2 ? "high" : highIntent === 1 || mediumIntent > 0 ? "medium" : "low";
  const evidenceCount = frustration + moderateFrustration + highIntent + mediumIntent;

  return {
    confidence: Math.min(96, 55 + evidenceCount * 8),
    frustration: frustrationLevel,
    buyingIntent: intentLevel,
    source: "heuristic",
  };
}

export function routePersonaForMood(analysis: UtteranceAnalysis): VoiceId {
  if (analysis.frustration === "high") return "sophia";
  if (analysis.buyingIntent === "high") return "ava";
  return "james";
}

export const analyzeUtterance = createServerFn({ method: "POST" })
  .validator(z.object({ text: z.string().trim().min(1).max(1200) }))
  .handler(async ({ data }) => {
    const endpoint = process.env["SENTIMENT_MODEL_ENDPOINT"];
    if (endpoint) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 50);
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(process.env["SENTIMENT_MODEL_API_KEY"]
              ? { Authorization: `Bearer ${process.env["SENTIMENT_MODEL_API_KEY"]}` }
              : {}),
          },
          body: JSON.stringify({ text: data.text }),
          signal: controller.signal,
        });
        if (response.ok) {
          const parsed = modelResultSchema.safeParse(await response.json());
          if (parsed.success) return { ...parsed.data, source: "transformer" as const };
        }
      } catch {
        // A slow or unavailable model never blocks the local routing fallback.
      } finally {
        clearTimeout(timeout);
      }
    }

    return analyzeUtteranceLocally(data.text);
  });
