import { createFileRoute } from "@tanstack/react-router";
import { isValidElevateSignature } from "@/lib/webhook-signature";
import { validatePaidOrder } from "@/lib/payment-event";
import {
  recordPendingSetupPayment,
  sendSetupLifecycleEmail,
} from "@/lib/setup-payment-email.server";

export const Route = createFileRoute("/api/public/lemonsqueezy-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env["LEMONSQUEEZY_WEBHOOK_SECRET"];
        const storeId = process.env["LEMONSQUEEZY_STORE_ID"];
        const setupVariant = process.env["LEMONSQUEEZY_SETUP_VARIANT_ID"];
        const walletVariant = process.env["LEMONSQUEEZY_WALLET_VARIANT_ID"];
        if (!secret || !storeId || !setupVariant || !walletVariant)
          return Response.json(
            { error: "Payment confirmation is not configured." },
            { status: 503 },
          );
        const raw = await request.text();
        if (raw.length > 100000)
          return Response.json({ error: "Payload too large." }, { status: 413 });
        if (!(await isValidElevateSignature(raw, request.headers.get("X-Signature") || "", secret)))
          return Response.json({ error: "Invalid signature." }, { status: 401 });
        let payment: ReturnType<typeof validatePaidOrder>;
        try {
          payment = validatePaidOrder(JSON.parse(raw), { storeId, setupVariant, walletVariant });
        } catch {
          return Response.json({ error: "Unsupported payment." }, { status: 400 });
        }
        if (!payment) return Response.json({ ignored: true });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        if (payment.type === "setup") {
          let pending: Awaited<ReturnType<typeof recordPendingSetupPayment>>;
          try {
            pending = await recordPendingSetupPayment({
              event_id: payment.eventId,
              agency_id: payment.agencyId,
              amount_cents: payment.cents,
              payment_type: "setup",
              provider: "lemonsqueezy",
            });
          } catch (error) {
            console.error("Could not save Lemon Squeezy setup payment for approval:", error);
            return Response.json(
              { error: "Payment was received but could not be queued for approval." },
              { status: 503 },
            );
          }
          if (pending.duplicate)
            return Response.json({ ok: true, duplicate: true, status: "pending_approval" });

          const confirmationText =
            "Payment Received — Your dedicated isolated production Enterprise Tenant Node is being provisioned and will be approved within 24 hours (typically under 1 hour). You will receive an instant activation email the exact second your workspace goes live (10 Free Qualified Warm Transfers >20s closer talk time and Full Beta Performance & Refund Guarantee included).";
          let receiptEmailStatus = "sent";
          try {
            await sendSetupLifecycleEmail({
              agencyId: payment.agencyId,
              subject:
                "Payment received — your dedicated Niko Enterprise Tenant Node is provisioning",
              text: confirmationText,
              html: `<p>${confirmationText}</p>`,
            });
          } catch (error) {
            receiptEmailStatus = error instanceof Error ? `failed: ${error.message}` : "failed";
            console.error("Could not send setup payment confirmation email:", error);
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
            const { error: statusError } = await supabaseAdmin
              .from("app_settings")
              .update({
                value: { ...pendingRow.value, receipt_email_status: receiptEmailStatus },
                updated_at: new Date().toISOString(),
              })
              .eq("key", pending.key);
            if (statusError)
              console.error("Could not save payment confirmation email status:", statusError);
          }

          const { getSuperAdminWhatsAppTarget, sendWhatsAppNotification } =
            await import("@/lib/whatsapp");
          const alert = await sendWhatsAppNotification({
            to: getSuperAdminWhatsAppTarget(),
            body: `NIKO payment received: $${payment.cents / 100} USD. ${payment.agencyId} is pending [Approve & Go Live] in /admin.`,
          });
          if (!alert.success)
            console.error(`Setup payment WhatsApp alert failed: ${alert.message}`);
          return Response.json({
            ok: true,
            duplicate: false,
            status: "pending_approval",
            tenantIsolation: "dedicated_isolated_production",
            provisioningWindow: "within 24 hours (typically under 1 hour)",
            instantEmailActivation: true,
          });
        }

        const { data, error } = await supabaseAdmin.rpc("apply_verified_payment", {
          p_event_id: payment.eventId,
          p_agency: payment.agencyId,
          p_cents: payment.cents,
          p_type: payment.type,
        });
        if (error)
          return Response.json(
            { error: "Payment could not be applied; retry is safe." },
            { status: 503 },
          );
        const duplicate =
          typeof data === "object" &&
          data !== null &&
          !Array.isArray(data) &&
          data["duplicate"] === true;
        if (!duplicate) {
          const { getSuperAdminWhatsAppTarget, sendWhatsAppNotification } =
            await import("@/lib/whatsapp");
          const result = await sendWhatsAppNotification({
            to: getSuperAdminWhatsAppTarget(),
            body: `NIKO payment verified: $${payment.cents / 100} USD (${payment.type}). Review the admin settlement desk.`,
          });
          await supabaseAdmin
            .from("payment_events")
            .update({ notified: result.success })
            .eq("provider_event_id", payment.eventId);
        }
        return Response.json({ ok: true, duplicate });
      },
    },
  },
});
