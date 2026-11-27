import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isSuperAdminEmail } from "./admin-identity";

export const ALERT_CHANNEL_OPTIONS = [
  "WhatsApp Message",
  "WhatsApp Call",
  "Direct Phone Call",
  "SMS",
  "Telegram",
  "Instagram DM",
  "Facebook Messenger",
] as const;

export type AlertChannelOption = (typeof ALERT_CHANNEL_OPTIONS)[number];

export interface AlertPreferencesPayload {
  destination: string;
  channels: AlertChannelOption[];
  updated_at?: string;
}

const alertPreferencesSchema = z.object({
  destination: z
    .string()
    .trim()
    .min(2, "Enter a phone number, WhatsApp number, or social handle.")
    .max(250),
  channels: z.array(z.enum(ALERT_CHANNEL_OPTIONS)).min(1, "Select at least one dispatch channel."),
});

const agencyGetSchema = z.object({
  agencyId: z.string().trim().optional(),
});

const agencySaveSchema = alertPreferencesSchema.extend({
  agencyId: z.string().trim().optional(),
});

const DEFAULT_ADMIN_DESTINATION = "+94759700966";
const LEGACY_ADMIN_DESTINATION = "+94741520966";
const DEFAULT_CHANNELS: AlertChannelOption[] = ["WhatsApp Message", "SMS"];

function normalizeAlertPreferences(raw: unknown, fallbackDest = ""): AlertPreferencesPayload {
  const obj =
    raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const storedDestination =
    typeof obj["destination"] === "string" && obj["destination"].trim()
      ? obj["destination"].trim()
      : fallbackDest;
  const destination =
    fallbackDest === DEFAULT_ADMIN_DESTINATION && storedDestination === LEGACY_ADMIN_DESTINATION
      ? DEFAULT_ADMIN_DESTINATION
      : storedDestination;
  const rawChannels = Array.isArray(obj["channels"]) ? obj["channels"] : [];
  const validSet = new Set<string>(ALERT_CHANNEL_OPTIONS);
  const channels = rawChannels.filter(
    (c): c is AlertChannelOption => typeof c === "string" && validSet.has(c),
  );
  const updated_at = typeof obj["updated_at"] === "string" ? obj["updated_at"] : undefined;

  return {
    destination,
    channels: channels.length > 0 ? channels : DEFAULT_CHANNELS,
    ...(updated_at ? { updated_at } : {}),
  };
}

async function assertVerifiedSuperAdmin(context: {
  supabase: {
    rpc: (
      fn: "has_role",
      args: { _user_id: string; _role: "admin" | "user" },
    ) => PromiseLike<{ data: boolean | null; error: unknown }>;
  };
  userId: string;
  claims: Record<string, unknown>;
}) {
  const email = typeof context.claims["email"] === "string" ? context.claims["email"] : undefined;
  const { data: admin, error } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (error || admin !== true || !isSuperAdminEmail(email)) {
    throw new Error("Admin access required.");
  }
}

export const getAdminAlertPreferences = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertVerifiedSuperAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("app_settings")
      .select("value, updated_at")
      .eq("key", "admin_alert_preferences")
      .maybeSingle();

    const normalized = normalizeAlertPreferences(data?.value, DEFAULT_ADMIN_DESTINATION);
    return {
      ...normalized,
      updated_at: normalized.updated_at ?? data?.updated_at ?? undefined,
    };
  });

export const saveAdminAlertPreferences = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => alertPreferencesSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertVerifiedSuperAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const now = new Date().toISOString();
    const payload: AlertPreferencesPayload = {
      destination: data.destination,
      channels: Array.from(new Set(data.channels)),
      updated_at: now,
    };

    const { error } = await supabaseAdmin.from("app_settings").upsert(
      {
        key: "admin_alert_preferences",
        value: payload as unknown as Record<string, never>,
        updated_at: now,
      },
      { onConflict: "key" },
    );

    if (error) {
      throw new Error(error.message || "Could not save admin alert preferences.");
    }

    return payload;
  });

export const getAgencyAlertPreferences = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => agencyGetSchema.parse(data ?? {}))
  .handler(async ({ data, context }) => {
    let targetAgencyId = context.userId;
    if (data.agencyId && data.agencyId !== context.userId) {
      await assertVerifiedSuperAdmin(context);
      targetAgencyId = data.agencyId;
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("agency_profiles")
      .select("alert_preferences, alert_destination, alert_channels, updated_at")
      .eq("user_id", targetAgencyId)
      .maybeSingle();

    const rawPrefs =
      row?.alert_preferences && typeof row.alert_preferences === "object"
        ? (row.alert_preferences as Record<string, unknown>)
        : {};
    const merged = {
      destination: row?.alert_destination ?? rawPrefs["destination"] ?? "",
      channels:
        Array.isArray(row?.alert_channels) && row.alert_channels.length > 0
          ? row.alert_channels
          : rawPrefs["channels"],
      updated_at:
        typeof rawPrefs["updated_at"] === "string"
          ? rawPrefs["updated_at"]
          : (row?.updated_at ?? undefined),
    };

    return normalizeAlertPreferences(merged, "");
  });

export const saveAgencyAlertPreferences = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => agencySaveSchema.parse(data))
  .handler(async ({ data, context }) => {
    let targetAgencyId = context.userId;
    if (data.agencyId && data.agencyId !== context.userId) {
      await assertVerifiedSuperAdmin(context);
      targetAgencyId = data.agencyId;
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const now = new Date().toISOString();
    const channels = Array.from(new Set(data.channels));
    const payload: AlertPreferencesPayload = {
      destination: data.destination,
      channels,
      updated_at: now,
    };

    const { data: existing } = await supabaseAdmin
      .from("agency_profiles")
      .select("user_id")
      .eq("user_id", targetAgencyId)
      .maybeSingle();

    if (existing) {
      const { error } = await supabaseAdmin
        .from("agency_profiles")
        .update({
          alert_destination: payload.destination,
          alert_channels: payload.channels,
          alert_preferences: payload as unknown as Record<string, never>,
        })
        .eq("user_id", targetAgencyId);

      if (error) {
        throw new Error(error.message || "Could not update agency alert preferences.");
      }
    } else {
      const { error } = await supabaseAdmin.from("agency_profiles").insert({
        user_id: targetAgencyId,
        plan: "founder",
        alert_destination: payload.destination,
        alert_channels: payload.channels,
        alert_preferences: payload as unknown as Record<string, never>,
      });

      if (error) {
        throw new Error(error.message || "Could not save agency alert preferences.");
      }
    }

    return payload;
  });
