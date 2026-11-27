import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { isValidElevateSignature } from "@/lib/webhook-signature";
import { safeDecode } from "@/lib/utf8-sanitize";
import {
  recordPendingSetupPayment,
  sendSetupLifecycleEmail,
} from "@/lib/setup-payment-email.server";

const webhookSchema = z.object({
  event: z.string(),
  data: z.object({
    id: z.string().min(1).optional(),
    user_id: z.string().uuid().optional(),
    customer_email: z.string().email().optional(),
    amount_cents: z.number().int().positive().optional(),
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
        if (event === "transfer.paid") {
          return Response.json({ received: true, status: 200, note: "Event ignored" });
        }
        if (event !== "checkout.session.completed" && event !== "founder.activated") {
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

        if (data.amount_cents !== 250000 || !data.id) {
          return Response.json(
            { error: "A verified $2,500 setup amount and unique event ID are required." },
            { status: 400 },
          );
        }

        let pending: Awaited<ReturnType<typeof recordPendingSetupPayment>>;
        try {
          pending = await recordPendingSetupPayment({
            event_id: `elevate:${data.id}`,
            agency_id: targetUserId,
            amount_cents: data.amount_cents,
            payment_type: "setup",
            provider: "elevate",
          });
        } catch (error) {
          console.error("Could not save Elevate setup payment for approval:", error);
          return Response.json(
            { error: "Payment was received but could not be queued for approval." },
            { status: 503 },
          );
        }
        if (pending.duplicate) {
          return Response.json({ received: true, duplicate: true, status: "pending_approval" });
        }

        const confirmationText =
          "Payment Received — Your Enterprise Node is being provisioned and will be approved within 24 hours (typically under 1 hour). You will receive an activation email the exact second your workspace goes live.";
        let receiptEmailStatus = "sent";
        try {
          await sendSetupLifecycleEmail({
            agencyId: targetUserId,
            subject: "Payment received — your Niko Enterprise Node is provisioning",
            text: confirmationText,
            html: `<p>${confirmationText}</p>`,
          });
        } catch (error) {
          receiptEmailStatus = error instanceof Error ? `failed: ${error.message}` : "failed";
          console.error("Could not send Elevate setup payment confirmation email:", error);
        }
        const { data: pendingRow } = await supabaseAdmin
          .from("app_settings")
          .select("value")
          .eq("key", pending.key)
          .maybeSingle();
        if (
          pendingRow?.value &&
          typeof pendingRow.value === "object" &&
          !Array.isArray(pendingRow.value)
        ) {
          const { error: emailStatusError } = await supabaseAdmin
            .from("app_settings")
            .update({
              value: { ...pendingRow.value, receipt_email_status: receiptEmailStatus },
              updated_at: new Date().toISOString(),
            })
            .eq("key", pending.key);
          if (emailStatusError) {
            console.error(
              "Could not save Elevate payment confirmation email status:",
              emailStatusError,
            );
          }
        }

        return Response.json({
          received: true,
          status: "pending_approval",
          pending_key: pending.key,
        });
      },
    },
  },
});
