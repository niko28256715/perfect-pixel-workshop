import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { scaleDirective } from "./compounding-growth";

export const getLaunchReadiness = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: admin, error } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (error || admin !== true) throw new Error("Admin access required.");
    const { data: events, error: paymentError } = await context.supabase.from("payment_events").select("amount_cents,notified");
    const settledCents = (events ?? []).reduce((sum, event) => sum + Number(event.amount_cents), 0);
    const configured = (name: string) => Boolean(process.env[name]?.trim());
    return {
      checks: [
        { id: "ai", name: "Shared AI replies", configured: true, detail: "Lovable AI is available; dedicated providers are optional." },
        { id: "checkout", name: "Lemon Squeezy checkout", configured: configured("LEMONSQUEEZY_CHECKOUT_URL"), detail: "A live launch checkout URL is required." },
        { id: "payments", name: "Verified payment confirmation", configured: ["LEMONSQUEEZY_WEBHOOK_SECRET","LEMONSQUEEZY_STORE_ID","LEMONSQUEEZY_SETUP_VARIANT_ID","LEMONSQUEEZY_WALLET_VARIANT_ID"].every(configured), detail: "Signature, store, products, and replay protection must match." },
        { id: "phone", name: "Phone & transfer service", configured: ["VOICE_GATEWAY_URL","VOICE_GATEWAY_API_KEY"].every(configured), detail: "A working external SIP/media service and live test are required." },
        { id: "voice", name: "Neural voice service", configured: configured("OPENAI_API_KEY") || configured("ELEVENLABS_API_KEY") || configured("GEMINI_API_KEY"), detail: "Browser voices remain available; neural audio requires a connected provider." },
        { id: "whatsapp", name: "WhatsApp alerts", configured: (configured("WHATSAPP_API_TOKEN") && configured("WHATSAPP_PHONE_NUMBER_ID")) || ["TWILIO_ACCOUNT_SID","TWILIO_AUTH_TOKEN","TWILIO_WHATSAPP_NUMBER"].every(configured), detail: "Provider acceptance is required; a draft alert is not a delivery." },
        { id: "outreach", name: "Email & social delivery", configured: configured("SMARTLEAD_INSTANTLY_API_KEY") || configured("UNIPILE_OR_PHANTOMBUSTER_API_KEY"), detail: "Account entries alone do not connect or authorize sending." },
        { id: "dnc", name: "Federal DNC verification", configured: false, detail: "Agency suppression checks exist; a licensed national registry service and legal review are still required." },
        { id: "live-test", name: "Live acceptance tests", configured: false, detail: "Verify a real checkout, inbound/outbound bridge, opt-out, billing lockout, and recording before selling." },
      ],
      settledRevenueCents: settledCents,
      paymentLedgerAvailable: !paymentError,
      scaleDirective: scaleDirective(settledCents),
    };
  });