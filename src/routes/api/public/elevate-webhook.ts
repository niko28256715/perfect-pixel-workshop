import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { isValidElevateSignature } from "@/lib/webhook-signature";
import { safeDecode } from "@/lib/utf8-sanitize";

const webhookSchema = z.object({
  event: z.string(),
  data: z.object({
    user_id: z.string().uuid().optional(),
    customer_email: z.string().email().optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
  }),
});


export const Route = createFileRoute("/api/public/elevate-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let rawBody: string;
        try {
          rawBody = await request.text();
        } catch {
          return Response.json({ error: "Invalid request body." }, { status: 400 });
        }

        // Fail closed: without a configured secret and a valid signature, nobody can
        // mark an agency as paid through this endpoint.
        const secret = process.env["ELEVATE_WEBHOOK_SECRET"]?.trim();
        if (!secret) {
          // Still fail closed, but as a rejected caller rather than a server crash.
          console.warn("Elevate webhook rejected: ELEVATE_WEBHOOK_SECRET is not set.");
          return Response.json({ error: "Webhook not accepted." }, { status: 401 });
        }
        const signature = (request.headers.get("X-Signature") ?? "").trim();
        if (!signature || !(await isValidElevateSignature(rawBody, signature, secret))) {
          return Response.json({ error: "Invalid signature." }, { status: 401 });
        }

        const payload = safeDecode(rawBody, { op: "json", fallback: null }) as unknown;
        if (payload == null || typeof payload !== "object") {
          return Response.json({ error: "Invalid JSON payload." }, { status: 400 });
        }

        const parsed = webhookSchema.safeParse(payload);
        if (!parsed.success) {
          return Response.json({ error: "Unsupported webhook payload format." }, { status: 400 });
        }

        const { event, data } = parsed.data;
        if (
          event !== "checkout.session.completed" &&
          event !== "transfer.paid" &&
          event !== "founder.activated"
        ) {
          return Response.json({ received: true, status: 200, note: "Event ignored" });
        }

        let supabaseAdmin: typeof import("@/integrations/supabase/client.server").supabaseAdmin;
        try {
          ({ supabaseAdmin } = await import("@/integrations/supabase/client.server"));
        } catch (error) {
          console.error("Database connection failed in elevate webhook:", error);
          return Response.json({ error: "Server configuration error." }, { status: 503 });
        }

        let targetUserId = data.user_id;
        if (!targetUserId && data.customer_email) {
          const { data: userData } = await supabaseAdmin.auth.admin.listUsers();
          const found = userData?.users?.find(
            (u) => u.email?.toLowerCase() === data.customer_email?.toLowerCase(),
          );
          if (found) targetUserId = found.id;
        }

        if (!targetUserId && data.metadata && typeof data.metadata["user_id"] === "string") {
          targetUserId = data.metadata["user_id"];
        }

        if (!targetUserId) {
          return Response.json(
            { error: "Could not resolve user_id from webhook payload." },
            { status: 400 },
          );
        }

        const { error: rpcError } = await supabaseAdmin.rpc("admin_activate_agency", {
          _user_id: targetUserId,
        });

        if (rpcError) {
          console.error("Failed to activate agency via elevate webhook:", rpcError);
          return Response.json({ error: rpcError.message }, { status: 500 });
        }

        return Response.json({ received: true, status: 200, activated_user: targetUserId });
      },
    },
  },
});
