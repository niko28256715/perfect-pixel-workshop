import { z } from "zod";

export const callTelemetrySchema = z.object({
  callId: z.string().min(1).max(256), agencyId: z.string().uuid(),
  status: z.enum(["dialing", "connected", "ended"]),
  updatedAt: z.string().datetime(), latencyMs: z.number().int().min(0).max(60000).optional(),
  speaker: z.enum(["agent", "prospect"]).optional(), sentiment: z.number().min(-1).max(1).optional(),
  closerTalkSeconds: z.number().min(0).max(7200).optional(), transcript: z.string().max(100000).optional(),
});

export function latencyBand(ms: number | null): "unknown" | "healthy" | "warning" | "critical" {
  return ms === null ? "unknown" : ms < 400 ? "healthy" : ms <= 800 ? "warning" : "critical";
}
export function isQualifiedTalkTime(seconds: number): boolean { return Number.isFinite(seconds) && seconds > 20; }