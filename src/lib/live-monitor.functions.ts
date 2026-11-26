import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getLiveCallSessions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: admin, error: roleError } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (roleError || admin !== true) throw new Error("Admin access required.");
    const { data, error } = await context.supabase.from("live_call_sessions").select("*").neq("status", "ended").order("provider_updated_at", { ascending: false }).limit(100);
    if (error) throw new Error("Live call telemetry is unavailable.");
    return { sessions: data ?? [], connected: Boolean(process.env["VOICE_GATEWAY_BASE_URL"] && process.env["VOICE_GATEWAY_API_KEY"] && process.env["VOICE_WEBHOOK_SECRET"]) };
  });

export const killLiveCall = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ callId: z.string().min(1).max(256) }))
  .handler(async ({ data, context }) => {
    const { data: admin, error } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (error || admin !== true) throw new Error("Admin access required.");
    const { data: session } = await context.supabase.from("live_call_sessions").select("call_id,status").eq("call_id", data.callId).maybeSingle();
    if (!session || session.status === "ended") throw new Error("This call is not active.");
    const { hangupProviderCall } = await import("./voice-control.server");
    await hangupProviderCall(data.callId);
    // Provider acceptance is not proof of hangup; its signed callback confirms ended status.
    return { requested: true };
  });