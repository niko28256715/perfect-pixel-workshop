import { createFileRoute } from "@tanstack/react-router";
import { verifyVoiceWebhookSignature } from "@/lib/sip-gateway";
import { callTelemetrySchema } from "@/lib/call-telemetry";
import { scanTranscriptForOptOut } from "@/lib/tcpa-guard";

export const Route = createFileRoute("/api/public/voice-telemetry")({ server: { handlers: { POST: async ({ request }) => {
  const secret = process.env["VOICE_WEBHOOK_SECRET"];
  if (!secret) return Response.json({ error: "Voice callbacks are not configured." }, { status: 503 });
  const raw = await request.text();
  if (raw.length > 120000) return Response.json({ error: "Payload too large." }, { status: 413 });
  if (!await verifyVoiceWebhookSignature(raw, request.headers.get("X-Signature"), secret)) return Response.json({ error: "Invalid signature." }, { status: 401 });
  let event;
  try { event = callTelemetrySchema.parse(JSON.parse(raw)); } catch { return Response.json({ error: "Invalid call telemetry." }, { status: 400 }); }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: session, error } = await supabaseAdmin.from("live_call_sessions").select("*").eq("call_id", event.callId).eq("agency_id", event.agencyId).maybeSingle();
  if (error || !session) return Response.json({ error: "Unknown call." }, { status: 404 });
  const optedOut = event.transcript && scanTranscriptForOptOut(event.transcript);
  if (optedOut) {
    const { error: dncError } = await supabaseAdmin.rpc("record_dnc_entry", { p_phone: session.lead_phone, p_reason: "Verbal opt-out during active call", p_agency: session.agency_id });
    // Request hangup even if persistence fails; never continue a conversation after an opt-out.
    let stopped = false;
    try { const { hangupProviderCall } = await import("@/lib/voice-control.server"); await hangupProviderCall(event.callId); stopped = true; } catch { /* Retried by the provider on non-2xx. */ }
    if (dncError || !stopped) return Response.json({ error: "Opt-out requires operator attention; calling must remain paused." }, { status: 503 });
  }
  if (Date.parse(event.updatedAt) <= Date.parse(session.provider_updated_at) || session.status === "ended") return Response.json({ ok: true, stale: true });
  const { error: updateError } = await supabaseAdmin.from("live_call_sessions").update({ status: event.status, latency_ms: event.latencyMs ?? session.latency_ms, speaker: event.speaker ?? session.speaker, sentiment: event.sentiment ?? session.sentiment, closer_talk_seconds: event.closerTalkSeconds ?? session.closer_talk_seconds, transcript: event.transcript ?? session.transcript, connected_at: session.connected_at ?? (event.status === "connected" ? event.updatedAt : null), provider_updated_at: event.updatedAt }).eq("call_id", event.callId).eq("provider_updated_at", session.provider_updated_at);
  return updateError ? Response.json({ error: "Telemetry could not be saved." }, { status: 503 }) : Response.json({ ok: true });
} } } });