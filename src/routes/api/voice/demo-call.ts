import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  DEMO_CALL_MAX_SECONDS,
  DEMO_CALL_ALREADY_COMPLETED_MESSAGE,
  US_E164,
  demoPersonaScript,
} from "@/lib/beta-plan";
import { createSipMediaGatewayFromEnv } from "@/lib/sip-gateway";

const bodySchema = z.object({
  ownerName: z.string().trim().min(2).max(80),
  phone: z.string().trim().regex(US_E164, "Enter a US number like +15551234567"),
  consent: z.literal(true),
});

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(first: string, second: string): boolean {
  const firstBytes = new TextEncoder().encode(first);
  const secondBytes = new TextEncoder().encode(second);
  let difference = firstBytes.length ^ secondBytes.length;
  for (let index = 0; index < Math.max(firstBytes.length, secondBytes.length); index++) {
    difference |= (firstBytes[index] ?? 0) ^ (secondBytes[index] ?? 0);
  }
  return difference === 0;
}

export const Route = createFileRoute("/api/voice/demo-call")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
        }

        const parsed = bodySchema.safeParse(body);
        if (!parsed.success) {
          return Response.json(
            { error: parsed.error.issues[0]?.message ?? "Invalid demo call request." },
            { status: 400 },
          );
        }

        const sourceIp =
          request.headers.get("cf-connecting-ip") ??
          request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
          request.headers.get("x-real-ip") ??
          (process.env["NODE_ENV"] !== "production" ? "127.0.0.1" : undefined);
        const ip = sourceIp?.trim();
        if (!ip) {
          return Response.json(
            { error: "Unable to verify the source IP for demo-call rate limiting." },
            { status: 503 },
          );
        }
        const ipHash = await sha256(`niko-demo:${ip}`);
        const sandboxMode =
          process.env["VOICE_GATEWAY_MODE"] === "sandbox" ||
          (!process.env["VOICE_GATEWAY_MODE"] && process.env["NODE_ENV"] !== "production");
        const configuredBypassKey = process.env["DEMO_CALL_BYPASS_KEY"];
        const suppliedBypassKey = request.headers.get("x-niko-bypass-key") ?? "";
        const isDevelopment = ["development", "test"].includes(process.env["NODE_ENV"] ?? "");
        const isTestBypass =
          isDevelopment &&
          (sandboxMode ||
            (Boolean(configuredBypassKey) &&
              constantTimeEqual(suppliedBypassKey, configuredBypassKey ?? "")));

        let supabaseAdmin: typeof import("@/integrations/supabase/client.server").supabaseAdmin;
        try {
          ({ supabaseAdmin } = await import("@/integrations/supabase/client.server"));
        } catch (error) {
          console.error("Unable to initialize the demo-call database client.", error);
          return Response.json({ error: "Demo calling is not configured." }, { status: 503 });
        }

        const sipTrunkUri =
          process.env["DEMO_SIP_TRUNK_URI"] || (sandboxMode ? "sip:demo@sandbox.niko.ai" : "");
        const fromNumber = process.env["DEMO_FROM_NUMBER"] || (sandboxMode ? "+15005550006" : "");
        if (!sipTrunkUri || !fromNumber) {
          return Response.json(
            { error: "Live demo SIP trunk and caller ID are not configured." },
            { status: 503 },
          );
        }

        let gateway: ReturnType<typeof createSipMediaGatewayFromEnv>;
        try {
          gateway = createSipMediaGatewayFromEnv();
        } catch (error) {
          console.error("Unable to initialize the demo voice gateway.", error);
          return Response.json({ error: "Demo calling is not configured." }, { status: 503 });
        }

        const todayStart = new Date();
        todayStart.setUTCHours(0, 0, 0, 0);
        const { count, error: countError } = await supabaseAdmin
          .from("demo_calls")
          .select("*", { count: "exact", head: true })
          .gte("created_at", todayStart.toISOString());

        if (!countError && typeof count === "number" && count >= 55) {
          return Response.json(
            {
              error:
                "Today's complimentary live demo call quota (55 calls) has been reached. Please check back tomorrow at 8:00 AM EST or contact executive support.",
            },
            { status: 429 },
          );
        }

        if (isTestBypass) {
          const { error } = await supabaseAdmin
            .from("demo_calls")
            .delete()
            .or(`phone_number.eq.${parsed.data.phone},ip_hash.eq.${ipHash}`);
          if (error) {
            console.error("Unable to clear the development demo-call lock.", error);
            return Response.json({ error: "Unable to clear the demo-call lock." }, { status: 500 });
          }
        }

        const insertDemoCall = () =>
          supabaseAdmin
            .from("demo_calls")
            .insert({
              owner_name: parsed.data.ownerName,
              phone_number: parsed.data.phone,
              ip_hash: ipHash,
              niche: "executive_briefing",
            })
            .select("id")
            .single();

        let { data: row, error: insertError } = await insertDemoCall();
        if (insertError?.code === "23505" && isTestBypass) {
          const { error: clearError } = await supabaseAdmin
            .from("demo_calls")
            .delete()
            .or(`phone_number.eq.${parsed.data.phone},ip_hash.eq.${ipHash}`);
          if (clearError) {
            console.error("Unable to clear a repeated demo-call lock.", clearError);
            return Response.json({ error: "Unable to clear the demo-call lock." }, { status: 500 });
          }
          ({ data: row, error: insertError } = await insertDemoCall());
        }
        if (insertError || !row) {
          if (insertError?.code === "23505") {
            return Response.json({ error: DEMO_CALL_ALREADY_COMPLETED_MESSAGE }, { status: 429 });
          }
          console.error("Unable to register the demo-call request.", insertError);
          return Response.json({ error: "Could not register the demo call." }, { status: 500 });
        }

        try {
          const result = await gateway.dial({
            tenantId: "niko-demo",
            sipTrunkUri,
            fromNumber,
            toNumber: parsed.data.phone,
            leadId: row.id,
            voiceId: "demo-executive-advisor",
          });

          const { error: updateError } = await supabaseAdmin
            .from("demo_calls")
            .update({ call_id: result.callId })
            .eq("id", row.id);
          if (updateError) {
            console.error("Demo call started, but its call ID could not be recorded.", updateError);
            return Response.json(
              {
                error:
                  "The demo call was requested, but its tracking record could not be updated. Contact support before retrying.",
              },
              { status: 503 },
            );
          }

          return Response.json({
            callId: result.callId,
            status: result.status,
            sandbox: result.status.startsWith("sandbox"),
            maxDurationSeconds: DEMO_CALL_MAX_SECONDS,
            script: demoPersonaScript(parsed.data.ownerName),
          });
        } catch (error) {
          console.error("The demo voice gateway failed to start a call.", error);
          const { error: cleanupError } = await supabaseAdmin
            .from("demo_calls")
            .delete()
            .eq("id", row.id);
          if (cleanupError) {
            console.error(
              "Unable to release a demo-call lock after a gateway failure.",
              cleanupError,
            );
          }
          return Response.json(
            { error: "The calling line is unavailable right now." },
            { status: 502 },
          );
        }
      },
    },
  },
});
