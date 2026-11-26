import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isSuperAdminEmail } from "./admin-identity";

export const SIP_WAITLIST_STATUSES = ["pending", "contacted", "provisioned", "archived"] as const;

export type SipWaitlistStatus = (typeof SIP_WAITLIST_STATUSES)[number];

export interface SipWaitlistEntry {
  id: string;
  agency_name: string;
  contact_name: string | null;
  email: string;
  phone: string;
  desired_lines: number;
  current_telephony_provider: string | null;
  status: string;
  notes: string | null;
  created_at: string;
}

const joinSipWaitlistSchema = z.object({
  agency_name: z.string().trim().min(2, "Agency name is required.").max(160),
  contact_name: z.string().trim().max(120).optional().default(""),
  email: z.string().trim().email("Enter a valid work email address.").max(160),
  phone: z.string().trim().min(7, "Enter a valid phone or WhatsApp number.").max(40),
  desired_lines: z.coerce.number().int().min(1).max(10_000).default(100),
  current_telephony_provider: z.string().trim().max(120).optional().default(""),
  notes: z.string().trim().max(1000).optional().default(""),
});

const updateSipStatusSchema = z.object({
  id: z.string().trim().min(1),
  status: z.enum(SIP_WAITLIST_STATUSES),
});

const saveAgencySipConfigSchema = z
  .object({
    agency_name: z.string().trim().max(160).optional(),
    sip_trunk_uri: z.string().trim().max(320).optional().default(""),
    sip_trunk_host: z.string().trim().max(255).optional().default(""),
    sip_trunk_port: z.coerce.number().int().min(1).max(65_535).default(5060),
    sip_trunk_username: z.string().trim().max(160).optional().default(""),
    sip_trunk_password: z.string().max(255).optional().default(""),
  })
  .superRefine((val, ctx) => {
    const uri = val.sip_trunk_uri.trim();
    const host = val.sip_trunk_host.trim();
    if (!uri && !host) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Provide either a Carrier SIP URI or a SIP Gateway Host.",
        path: ["sip_trunk_host"],
      });
    }
    if (
      uri &&
      !/^sips?:\/\/?[^\s:@]+(?::\d{1,5})?(?:[;/?].*)?$/i.test(uri) &&
      !/^sips?:[^\s:@]+(?::\d{1,5})?(?:;.*)?$/i.test(uri)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Carrier SIP URI must start with sip: or sips: (e.g. sip:trunk.telnyx.com:5060).",
        path: ["sip_trunk_uri"],
      });
    }
  });

function extractHostAndPort(uri: string, fallbackHost: string, fallbackPort: number) {
  const cleanedUri = uri.trim();
  const cleanedHost = fallbackHost.trim();
  let host = cleanedHost;
  let port = fallbackPort;

  if (cleanedUri) {
    const stripped =
      cleanedUri
        .replace(/^sips?:(\/\/)?/i, "")
        .split(";")[0]
        ?.split("/")[0] ?? "";
    const withoutAuth = stripped.includes("@") ? (stripped.split("@").pop() ?? "") : stripped;
    const [parsedHost, parsedPort] = withoutAuth.split(":");
    if (!host && parsedHost) host = parsedHost.trim();
    if (parsedPort && /^\d+$/.test(parsedPort)) {
      const p = Number(parsedPort);
      if (p >= 1 && p <= 65_535) port = p;
    }
  }

  const lowerHost = host.toLowerCase();
  if (
    !lowerHost ||
    lowerHost === "localhost" ||
    lowerHost.endsWith(".local") ||
    lowerHost.endsWith(".internal") ||
    /^(?:127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(lowerHost)
  ) {
    throw new Error(
      "Please enter a valid public carrier SIP host (private/loopback addresses are blocked).",
    );
  }

  const normalizedUri = cleanedUri || `sip:${host}:${port}`;
  return { host, port, normalizedUri };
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

export const joinSipWaitlist = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => joinSipWaitlistSchema.parse(data))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const row = {
      agency_name: data.agency_name,
      contact_name: data.contact_name || null,
      email: data.email.toLowerCase(),
      phone: data.phone,
      desired_lines: data.desired_lines,
      current_telephony_provider: data.current_telephony_provider || null,
      notes: data.notes || null,
      status: "pending",
    };

    const { data: inserted, error } = await supabaseAdmin
      .from("sip_needed_waitlist")
      .insert(row)
      .select()
      .single();

    if (error) {
      throw new Error(error.message || "Could not submit Priority SIP Waitlist request.");
    }

    const { sendSuperAdminEngineAlert } = await import("./whatsapp");
    await sendSuperAdminEngineAlert(
      `SIP waitlist signup: ${data.agency_name} requested capacity for ${data.desired_lines} lines.`,
    );

    return {
      ok: true,
      entry: inserted as unknown as SipWaitlistEntry,
    };
  });

export const getSipWaitlistEntries = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertVerifiedSuperAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("sip_needed_waitlist")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      throw new Error(error.message || "Could not load SIP waitlist entries.");
    }

    return {
      entries: (data ?? []) as unknown as SipWaitlistEntry[],
    };
  });

export const updateSipWaitlistStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => updateSipStatusSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertVerifiedSuperAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: updated, error } = await supabaseAdmin
      .from("sip_needed_waitlist")
      .update({ status: data.status })
      .eq("id", data.id)
      .select()
      .single();

    if (error) {
      throw new Error(error.message || "Could not update SIP waitlist status.");
    }

    return {
      ok: true,
      entry: updated as unknown as SipWaitlistEntry,
    };
  });

export const saveAgencySipConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => saveAgencySipConfigSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { host, port, normalizedUri } = extractHostAndPort(
      data.sip_trunk_uri,
      data.sip_trunk_host,
      data.sip_trunk_port,
    );

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: existing } = await supabaseAdmin
      .from("agency_profiles")
      .select("user_id")
      .eq("user_id", context.userId)
      .maybeSingle();

    const sipFields = {
      sip_trunk: normalizedUri,
      sip_trunk_uri: normalizedUri,
      sip_trunk_host: host,
      sip_trunk_port: port,
      sip_trunk_username: data.sip_trunk_username || null,
      sip_trunk_password: data.sip_trunk_password || null,
      has_active_sip: true,
      ...(data.agency_name?.trim() ? { agency_name: data.agency_name.trim() } : {}),
    };

    if (existing) {
      const { error } = await supabaseAdmin
        .from("agency_profiles")
        .update(sipFields)
        .eq("user_id", context.userId);
      if (error) throw new Error(error.message || "Could not save SIP trunk configuration.");
    } else {
      const { error } = await supabaseAdmin.from("agency_profiles").insert({
        user_id: context.userId,
        plan: "founder",
        ...sipFields,
      });
      if (error) throw new Error(error.message || "Could not initialize agency SIP profile.");
    }

    return {
      ok: true,
      hasActiveSip: true,
      sipTrunkUri: normalizedUri,
      sipTrunkHost: host,
      sipTrunkPort: port,
    };
  });
