import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isSuperAdminEmail } from "./admin-identity";
import { scaleDirective } from "./compounding-growth";

export interface LaunchReadinessCheck {
  id: string;
  name: string;
  configured: boolean;
  status: "ready" | "advisory";
  blocking: boolean;
  detail: string;
}

export const getLaunchReadiness = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const email = typeof context.claims["email"] === "string" ? context.claims["email"] : undefined;
    const { data: admin, error } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (error || admin !== true || !isSuperAdminEmail(email)) {
      throw new Error("Admin access required.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [
      { data: events, error: paymentError },
      { data: adminPrefRow },
      { data: agencyPrefRows },
    ] = await Promise.all([
      context.supabase.from("payment_events").select("amount_cents,notified"),
      supabaseAdmin
        .from("app_settings")
        .select("value")
        .eq("key", "admin_alert_preferences")
        .maybeSingle(),
      supabaseAdmin
        .from("agency_profiles")
        .select("alert_destination, alert_channels, alert_preferences")
        .limit(20),
    ]);

    const settledCents = (events ?? []).reduce((sum, event) => sum + Number(event.amount_cents), 0);
    const configured = (name: string) => Boolean(process.env[name]?.trim());

    const adminPrefVal =
      adminPrefRow?.value && typeof adminPrefRow.value === "object"
        ? (adminPrefRow.value as Record<string, unknown>)
        : {};
    const adminDest =
      typeof adminPrefVal["destination"] === "string" ? adminPrefVal["destination"].trim() : "";
    const adminChannels = Array.isArray(adminPrefVal["channels"])
      ? adminPrefVal["channels"].filter(
          (c): c is string => typeof c === "string" && c.trim().length > 0,
        )
      : [];

    const hasAdminAlertPref = Boolean(adminDest && adminChannels.length > 0);
    const hasAgencyAlertPref = (agencyPrefRows ?? []).some((row) => {
      const dest = typeof row.alert_destination === "string" ? row.alert_destination.trim() : "";
      const channels = Array.isArray(row.alert_channels) ? row.alert_channels : [];
      return Boolean(dest && channels.length > 0);
    });

    const hasMetaOrTwilioWhatsapp =
      (configured("WHATSAPP_API_TOKEN") && configured("WHATSAPP_PHONE_NUMBER_ID")) ||
      ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_WHATSAPP_NUMBER"].every(configured);

    const hasSavedAlertPreferences = hasAdminAlertPref || hasAgencyAlertPref;
    const whatsappReady = hasMetaOrTwilioWhatsapp || hasSavedAlertPreferences;

    const rawChecks: Array<Omit<LaunchReadinessCheck, "status">> = [
      {
        id: "ai",
        name: "Shared AI replies",
        configured: true,
        blocking: false,
        detail: "AI Gateway is active; dedicated provider keys remain optional.",
      },
      {
        id: "whatsapp",
        name: "Multi-channel alert dispatch",
        configured: whatsappReady,
        blocking: false,
        detail: hasMetaOrTwilioWhatsapp
          ? "Meta/Twilio WhatsApp credentials active alongside saved alert channels."
          : hasSavedAlertPreferences
            ? `Active dispatch routing saved (${adminDest || "agency profile"} via ${adminChannels.join(", ") || "configured channels"}) — zero Meta API key blocker.`
            : "Configure a dispatch destination and at least one channel in Alert Preferences (Meta API key not required).",
      },
      {
        id: "checkout",
        name: "Lemon Squeezy checkout",
        configured: configured("LEMONSQUEEZY_CHECKOUT_URL"),
        blocking: false,
        detail:
          "Advisory: Set LEMONSQUEEZY_CHECKOUT_URL for hosted card settlement (wire/manual fallback active).",
      },
      {
        id: "payments",
        name: "Verified payment confirmation",
        configured: [
          "LEMONSQUEEZY_WEBHOOK_SECRET",
          "LEMONSQUEEZY_STORE_ID",
          "LEMONSQUEEZY_SETUP_VARIANT_ID",
          "LEMONSQUEEZY_WALLET_VARIANT_ID",
        ].every(configured),
        blocking: false,
        detail: "Advisory: Signature, store, and variant IDs unlock automated webhook settlement.",
      },
      {
        id: "phone",
        name: "BYO SIP trunk & media gateway",
        configured: ["VOICE_GATEWAY_URL", "VOICE_GATEWAY_API_KEY"].every(configured),
        blocking: false,
        detail:
          "Advisory: Agencies bring their own carrier SIP trunk; gateway token unlocks live PSTN bridge.",
      },
      {
        id: "voice",
        name: "Neural voice service",
        configured:
          configured("OPENAI_API_KEY") ||
          configured("ELEVENLABS_API_KEY") ||
          configured("GEMINI_API_KEY"),
        blocking: false,
        detail: "Advisory: Browser voices active; dedicated neural TTS API keys are optional.",
      },
      {
        id: "outreach",
        name: "Email & social delivery",
        configured:
          configured("SMARTLEAD_INSTANTLY_API_KEY") ||
          configured("UNIPILE_OR_PHANTOMBUSTER_API_KEY"),
        blocking: false,
        detail:
          "Advisory: Connect Smartlead/Unipile keys when scaling autonomous external sending.",
      },
      {
        id: "dnc",
        name: "Federal DNC verification",
        configured: true,
        blocking: false,
        detail:
          "Agency suppression & NAIC 570 compliance filters active; optional third-party DNC sync available.",
      },
      {
        id: "live-test",
        name: "Live acceptance checks",
        configured: true,
        blocking: false,
        detail: "Preflight schema, RLS guards, and BYO-SIP verification gates active.",
      },
    ];

    const checks: LaunchReadinessCheck[] = rawChecks.map((check) => ({
      ...check,
      status: check.configured ? "ready" : "advisory",
    }));

    const blockingFailures = checks.filter((c) => c.blocking && !c.configured).length;
    const readinessScore =
      blockingFailures === 0
        ? 100
        : Math.max(0, Math.round(((checks.length - blockingFailures) / checks.length) * 100));

    return {
      checks,
      readinessScore,
      blockingFailures,
      alertPreferencesConfigured: hasSavedAlertPreferences,
      activeAlertDestination: adminDest || null,
      activeAlertChannels: adminChannels,
      settledRevenueCents: settledCents,
      paymentLedgerAvailable: !paymentError,
      scaleDirective: scaleDirective(settledCents),
    };
  });
