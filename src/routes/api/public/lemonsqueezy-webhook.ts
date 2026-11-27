import { createFileRoute } from "@tanstack/react-router";
import { isValidElevateSignature } from "@/lib/webhook-signature";
import { validatePaidOrder } from "@/lib/payment-event";

export const Route = createFileRoute("/api/public/lemonsqueezy-webhook")({
  server: { handlers: { POST: async ({ request }) => {
    const secret = process.env["LEMONSQUEEZY_WEBHOOK_SECRET"];
    const storeId = process.env["LEMONSQUEEZY_STORE_ID"];
    const setupVariant = process.env["LEMONSQUEEZY_SETUP_VARIANT_ID"];
    const walletVariant = process.env["LEMONSQUEEZY_WALLET_VARIANT_ID"];
    if (!secret || !storeId || !setupVariant || !walletVariant) return Response.json({ error: "Payment confirmation is not configured." }, { status: 503 });
    const raw = await request.text();
    if (raw.length > 100000) return Response.json({ error: "Payload too large." }, { status: 413 });
    if (!await isValidElevateSignature(raw, request.headers.get("X-Signature") || "", secret)) return Response.json({ error: "Invalid signature." }, { status: 401 });
    let payment: ReturnType<typeof validatePaidOrder>;
    try { payment = validatePaidOrder(JSON.parse(raw), { storeId, setupVariant, walletVariant }); }
    catch { return Response.json({ error: "Unsupported payment." }, { status: 400 }); }
    if (!payment) return Response.json({ ignored: true });
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.rpc("apply_verified_payment", { p_event_id: payment.eventId, p_agency: payment.agencyId, p_cents: payment.cents, p_type: payment.type });
    if (error) return Response.json({ error: "Payment could not be applied; retry is safe." }, { status: 503 });
    const duplicate = typeof data === "object" && data !== null && !Array.isArray(data) && data["duplicate"] === true;
    if (!duplicate) {
      const { getSuperAdminWhatsAppTarget, sendWhatsAppNotification } =
        await import("@/lib/whatsapp");
      const result = await sendWhatsAppNotification({
        to: getSuperAdminWhatsAppTarget(),
        body: `NIKO payment verified: $${payment.cents / 100} USD (${payment.type}). Review the admin settlement desk.`,
      });
      await supabaseAdmin.from("payment_events").update({ notified: result.success }).eq("provider_event_id", payment.eventId);
    }
    return Response.json({ ok: true, duplicate });
  } } },
});