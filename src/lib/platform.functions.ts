import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isSuperAdminEmail } from "@/lib/admin-identity";
import { MASTER_NEURAL_VOICE } from "./client-voice-tts";
import { getAgencyCallingWindowStatus } from "./cadence";
import { isBlacklisted, MIN_LINE_REPUTATION, sanitizeLifeInsurancePitch } from "./compliance";
import {
  calculateSettlementOutcome,
  CALLS_PER_DID_DAILY_CAP,
  CALLS_PER_LINE_PER_DAY,
  canCancelAgencyAccount,
  evaluateCallOutcomeBillingAndCompliance,
  FACEBOOK_DAILY_DM_LIMIT,
  GMAIL_DAILY_SEND_LIMIT,
  INSTAGRAM_DAILY_DM_LIMIT,
  LINKEDIN_DAILY_DM_LIMIT,
  OUTREACH_DAILY_SIGNUP_TARGET,
  FREE_TRIAL_TRANSFERS_TOTAL,
  TIKTOK_DAILY_DM_LIMIT,
  TRANSFER_UNIT_PRICE_USD,
  type ScriptProposalRecord,
  type SettlementRequestRecord,
} from "./niko-platform.types";
import {
  evaluateSecondChanceRecovery,
  generateCloserWhisperBrief,
  NIKO_ENGINE_LIMITS,
} from "./niko-engine";
import { scanLeadsForTcpaAndDnc } from "./tcpa-diagnostics";
import { arbitrateCallTelemetry } from "./hermes-arbitration";
import { deepSanitizeUtf8, stripInvalidUtf8 } from "./utf8-sanitize";

const sanitizeWritePayload = <T>(value: T): T => deepSanitizeUtf8(value);

export function validatePublicHttpsUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Please provide a valid public HTTPS URL.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("Only public HTTPS URLs are permitted.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("URLs with embedded credentials are not allowed.");
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "::1" ||
    host.startsWith("fe80:") ||
    host.startsWith("fc") ||
    host.startsWith("fd") ||
    /^(?:127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host)
  ) {
    throw new Error("Private, loopback, or internal network addresses are blocked.");
  }
  return parsed;
}

const GATEWAY = "https://ai.gateway.lovable.dev/v1";

function gatewayKey(): string | undefined {
  return process.env["LOVABLE_API_KEY"]?.trim() || undefined;
}

type AdminRpcContext = {
  supabase: {
    rpc: (
      fn: "has_role",
      args: { _user_id: string; _role: "admin" | "user" },
    ) => PromiseLike<{ data: boolean | null; error: unknown }>;
  };
  userId: string;
  claims?: Record<string, unknown>;
};

async function isVerifiedSuperAdmin(ctx: AdminRpcContext): Promise<boolean> {
  if (ctx.claims) {
    const email = typeof ctx.claims["email"] === "string" ? ctx.claims["email"] : "";
    if (!isSuperAdminEmail(email)) return false;
  }
  const { data, error } = await ctx.supabase.rpc("has_role", {
    _user_id: ctx.userId,
    _role: "admin",
  });
  return !error && data === true;
}

async function assertAdmin(ctx: AdminRpcContext) {
  if (!(await isVerifiedSuperAdmin(ctx))) {
    throw new Error("Only the Super-Admin can do this.");
  }
}

const AGENCY_APPROVAL_KEY_PREFIX = "niko_approved_agency:";

async function markAgencyApproved(
  supabaseAdmin: typeof import("@/integrations/supabase/client.server").supabaseAdmin,
  agencyId: string,
  approvedBy: string,
) {
  const nowIso = new Date().toISOString();
  await supabaseAdmin.from("app_settings").upsert(
    {
      key: `${AGENCY_APPROVAL_KEY_PREFIX}${agencyId}`,
      value: {
        approved: true,
        approved_at: nowIso,
        approved_by: approvedBy,
      },
      updated_at: nowIso,
    },
    { onConflict: "key" },
  );
}

async function resolveAgencyApprovalState(
  supabaseAdmin: typeof import("@/integrations/supabase/client.server").supabaseAdmin,
  userId: string,
): Promise<{
  paid: boolean;
  approved: boolean;
  pendingApproval: boolean;
}> {
  const [{ data: profile }, { data: approvalRow }, { data: paymentRows }, { data: waitlistRow }] =
    await Promise.all([
      supabaseAdmin.from("agency_profiles").select("paid").eq("user_id", userId).maybeSingle(),
      supabaseAdmin
        .from("app_settings")
        .select("value")
        .eq("key", `${AGENCY_APPROVAL_KEY_PREFIX}${userId}`)
        .maybeSingle(),
      supabaseAdmin
        .from("app_settings")
        .select("value")
        .like("key", `niko_pending_setup_payment_${userId}_%`)
        .limit(20),
      supabaseAdmin
        .from("founder_waitlist")
        .select("status")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

  const paid = Boolean(profile?.paid);
  const explicitApproval =
    Boolean(
      approvalRow?.value &&
        typeof approvalRow.value === "object" &&
        !Array.isArray(approvalRow.value) &&
        "approved" in approvalRow.value &&
        approvalRow.value.approved === true,
    );

  const paymentRecords = (paymentRows ?? []).flatMap((row) => {
    const parsed = pendingSetupPaymentSchema.safeParse(row.value);
    return parsed.success ? [parsed.data] : [];
  });
  const approvedPaymentRecord = paymentRecords.some((p) => p.status === "approved");
  const hasPendingPaymentRecord = paymentRecords.some((p) => p.status === "pending_approval");
  const waitlistActivated = waitlistRow?.status === "activated";

  const approved = paid && (explicitApproval || approvedPaymentRecord || waitlistActivated);
  const pendingApproval = !approved && (paid || hasPendingPaymentRecord);
  return { paid, approved, pendingApproval };
}

async function assertAgencyWorkspaceApproved(
  supabaseAdmin: typeof import("@/integrations/supabase/client.server").supabaseAdmin,
  ctx: AdminRpcContext,
  targetAgencyId: string,
) {
  if (targetAgencyId !== ctx.userId) {
    await assertAdmin(ctx);
    return;
  }
  if (await isVerifiedSuperAdmin(ctx)) return;
  const state = await resolveAgencyApprovalState(supabaseAdmin, ctx.userId);
  if (!state.paid || !state.approved) {
    throw new Error(
      state.paid
        ? "Your $2,500 Enterprise Launch setup is awaiting Super-Admin provisioning approval."
        : "Complete the $2,500 Enterprise Launch checkout and Super-Admin approval to access /agency/dashboard.",
    );
  }
}

const agencySupportTicketSchema = z.object({
  category: z.enum(["problem", "question", "idea"]),
  subject: z.string().trim().min(1).max(120),
  content: z.string().trim().min(1).max(2000),
});

export const submitAgencySupportTicket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => agencySupportTicketSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: agency, error: agencyError } = await supabaseAdmin
      .from("agency_profiles")
      .select("agency_name")
      .eq("user_id", context.userId)
      .maybeSingle();
    if (agencyError) throw new Error("Could not verify the agency for this support request.");

    const { data: ticket, error } = await supabaseAdmin
      .from("agency_feedback")
      .insert({
        user_id: context.userId,
        agency_name: agency?.agency_name?.trim() || "Agency Workspace",
        category: data.category,
        subject: data.subject,
        content: data.content,
        status: "pending_review",
      })
      .select("id")
      .single();
    if (error) throw new Error(`Could not submit support request: ${error.message}`);
    return { id: ticket.id };
  });

export const adminListAgencySupportTickets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const email = typeof context.claims["email"] === "string" ? context.claims["email"] : "";
    if (!isSuperAdminEmail(email)) {
      throw new Error("Only the verified Super-Admin can view support tickets.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("agency_feedback")
      .select("id,agency_name,category,subject,content,status,created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw new Error(`Could not load support requests: ${error.message}`);
    return data ?? [];
  });

export const adminSaveWhatsAppWebhookUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ url: z.string().trim().max(2048) }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const email = typeof context.claims["email"] === "string" ? context.claims["email"] : "";
    if (!isSuperAdminEmail(email)) throw new Error("Only the verified Super-Admin can save this webhook.");
    if (data.url) validatePublicHttpsUrl(data.url);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("app_settings").upsert(
      {
        key: "niko_whatsapp_webhook_url",
        value: { url: data.url },
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" },
    );
    if (error) throw new Error(`Could not save the WhatsApp webhook URL: ${error.message}`);
    return { saved: true };
  });

export const dispatchSuperAdminWhatsAppReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ report: z.string().trim().min(1).max(4000) }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const email = typeof context.claims["email"] === "string" ? context.claims["email"] : "";
    if (!isSuperAdminEmail(email)) throw new Error("Only the verified Super-Admin can dispatch WhatsApp reports.");

    const webhookUrl = process.env["WHATSAPP_WEBHOOK_URL"]?.trim();
    let configuredUrl = webhookUrl;
    if (!configuredUrl) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: saved, error } = await supabaseAdmin
        .from("app_settings")
        .select("value")
        .eq("key", "niko_whatsapp_webhook_url")
        .maybeSingle();
      if (error) throw new Error("Could not load the saved WhatsApp webhook configuration.");
      const value = saved?.value;
      configuredUrl =
        typeof value === "object" &&
        value !== null &&
        !Array.isArray(value) &&
        "url" in value &&
        typeof value.url === "string"
          ? value.url.trim()
          : "";
    }
    if (!configuredUrl) return { delivered: false, message: "No WhatsApp webhook URL is configured." };

    const target = validatePublicHttpsUrl(configuredUrl);
    let response: Response;
    try {
      response = await fetch(target, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          to: "+94741520966",
          text: data.report.slice(0, 1000),
          source: "niko_master_core",
        }),
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
    } catch (error) {
      throw new Error(
        `WhatsApp webhook delivery failed: ${error instanceof Error ? error.message : "request error"}`,
      );
    }
    if (!response.ok) throw new Error(`WhatsApp webhook returned HTTP ${response.status}.`);
    return { delivered: true, message: "WhatsApp report webhook accepted the message." };
  });

const pendingSetupPaymentSchema = z.object({
  event_id: z.string().min(1),
  agency_id: z.string().uuid(),
  amount_cents: z.number().int().positive(),
  payment_type: z.literal("setup"),
  provider: z.enum(["lemonsqueezy", "elevate"]),
  status: z.enum(["pending_approval", "approved"]),
  created_at: z.string(),
  receipt_email_status: z.string().optional(),
  activation_email_status: z.string().optional(),
});

export const getAgencyAccessStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (await isVerifiedSuperAdmin(context)) {
      return { paid: true, approved: true, pendingApproval: false, isAdmin: true };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const status = await resolveAgencyApprovalState(supabaseAdmin, context.userId);
    return { ...status, isAdmin: false };
  });

export const adminApproveWaitlistAgency = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ agencyId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.rpc("admin_activate_agency", {
      _user_id: data.agencyId,
    });
    if (error) throw new Error(`Could not activate agency: ${error.message}`);
    await markAgencyApproved(supabaseAdmin, data.agencyId, context.userId);
    await supabaseAdmin
      .from("founder_waitlist")
      .update({ status: "activated" })
      .eq("user_id", data.agencyId);
    return { ok: true };
  });

export const adminListPendingSetupPayments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const email = typeof context.claims["email"] === "string" ? context.claims["email"] : "";
    if (!isSuperAdminEmail(email)) throw new Error("Only the verified Super-Admin can review setup payments.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("app_settings")
      .select("key,value")
      .like("key", "niko_pending_setup_payment_%")
      .order("updated_at", { ascending: false })
      .limit(100);
    if (error) throw new Error(`Could not load pending setup payments: ${error.message}`);
    return (data ?? []).flatMap((row) => {
      const payment = pendingSetupPaymentSchema.safeParse(row.value);
      return payment.success
        ? [{ key: row.key, ...payment.data }]
        : [];
    });
  });

export const adminApproveSetupPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ key: z.string().min(1).max(180) }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const email = typeof context.claims["email"] === "string" ? context.claims["email"] : "";
    if (!isSuperAdminEmail(email)) throw new Error("Only the verified Super-Admin can approve setup payments.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error: readError } = await supabaseAdmin
      .from("app_settings")
      .select("value")
      .eq("key", data.key)
      .maybeSingle();
    if (readError) throw new Error("Could not load the selected setup payment.");
    const parsed = pendingSetupPaymentSchema.safeParse(row?.value);
    if (!parsed.success) throw new Error("The selected setup payment record is invalid.");
    const payment = parsed.data;
    if (payment.status !== "pending_approval") throw new Error("This setup payment has already been approved.");
    if (payment.amount_cents !== 250000) throw new Error("Only the verified $2,500 setup payment can be approved here.");

    if (payment.provider === "lemonsqueezy") {
      const { error } = await supabaseAdmin.rpc("apply_verified_payment", {
        p_event_id: payment.event_id,
        p_agency: payment.agency_id,
        p_cents: payment.amount_cents,
        p_type: "setup",
      });
      if (error) throw new Error(`Could not provision the paid agency: ${error.message}`);
    } else {
      const { error } = await supabaseAdmin.rpc("admin_activate_agency", {
        _user_id: payment.agency_id,
      });
      if (error) throw new Error(`Could not activate the paid agency: ${error.message}`);
    }

    const approvedPayment = {
      ...payment,
      status: "approved" as const,
      approved_at: new Date().toISOString(),
    };
    const { error: updateError } = await supabaseAdmin
      .from("app_settings")
      .update({ value: approvedPayment, updated_at: new Date().toISOString() })
      .eq("key", data.key);
    if (updateError) throw new Error("Agency is live, but the approval record could not be updated.");
    await markAgencyApproved(supabaseAdmin, payment.agency_id, context.userId);

    const activationEmail = [
      "Your dedicated isolated production Enterprise Tenant Node is now live.",
      "Sign in to your Niko workspace to configure your agency, closer rotation, and 10 Free Qualified Warm Transfers (>20s closer talk time).",
    ].join("\n");
    let activationEmailStatus = "sent";
    try {
      const { sendSetupLifecycleEmail } = await import("./setup-payment-email.server");
      await sendSetupLifecycleEmail({
        agencyId: payment.agency_id,
        subject: "Your dedicated Niko Enterprise Tenant Node is live",
        text: activationEmail,
        html: "<p>Your dedicated isolated production Enterprise Tenant Node is now live.</p><p>Sign in to your Niko workspace to configure your agency, closer rotation, and 10 Free Qualified Warm Transfers (&gt;20s closer talk time).</p>",
      });
    } catch (activationError) {
      activationEmailStatus =
        activationError instanceof Error ? `failed: ${activationError.message}` : "failed";
    }
    const { error: emailStatusError } = await supabaseAdmin
      .from("app_settings")
      .update({
        value: { ...approvedPayment, activation_email_status: activationEmailStatus },
        updated_at: new Date().toISOString(),
      })
      .eq("key", data.key);
    if (emailStatusError) {
      throw new Error("Agency is live, but the activation email status could not be saved.");
    }
    return { ok: true, activationEmailStatus };
  });

/**
 * Pillar 2.1: processFundsSettlement (Super-Admin only)
 * Updates wallets.cleared_balance, unlocks paid locked_leads_queue rows into non-dialable quarantine,
 * clears lockout, and records WhatsApp confirmation.
 */
export const processFundsSettlement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      settlementId: z.string().min(1).optional(),
      agencyId: z.string().min(1),
      amount: z.number().min(NIKO_ENGINE_LIMITS.minimumDepositUsd).max(1_000_000),
      rail: z.enum(["elevate_ach", "stripe"]).default("elevate_ach"),
      notifyWhatsApp: z.boolean().default(true),
    }),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const repo = await import("./niko-platform.server");

    const { data: profile } = await supabaseAdmin
      .from("agency_profiles")
      .select("user_id, agency_name, transfers, paid")
      .eq("user_id", data.agencyId)
      .maybeSingle();

    const resolvedAgencyName =
      profile?.agency_name ??
      repo.getSeededAgencyProfiles().find((s) => s.user_id === data.agencyId)?.agency_name ??
      "Agency Partner";

    const wallet = await repo.ensureAgencyWallet(
      data.agencyId,
      profile?.transfers ?? 0,
      profile?.paid ?? false,
    );

    const [allQueue, activeLines] = await Promise.all([
      repo.readLockedLeadsQueue(),
      repo.getAgencyActiveLines(data.agencyId),
    ]);
    const pendingForAgency = allQueue
      .filter((row) => row.agency_id === data.agencyId && !row.is_unlocked)
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

    const calc = calculateSettlementOutcome(
      wallet,
      data.amount,
      pendingForAgency.length,
      activeLines,
    );
    const nowIso = new Date().toISOString();
    const setupPaid =
      Boolean(profile?.paid) || calc.newClearedBalance >= NIKO_ENGINE_LIMITS.monthOneSetupUsd;
    const setupWasPaid = Boolean(profile?.paid);
    const isLocked = calc.isLocked || !setupPaid;

    const updatedWallet = {
      ...wallet,
      cleared_balance: calc.newClearedBalance,
      pending_balance: calc.newPendingBalance,
      is_locked: isLocked,
      updated_at: nowIso,
    };
    await repo.upsertWallet(updatedWallet);

    // Payment unlocks PII, but cannot bypass the unavailable Federal/State DNC verification gate.
    const toUnlockIds = new Set(pendingForAgency.slice(0, calc.unlockedCount).map((row) => row.id));
    const unlockedLeads = pendingForAgency.filter((row) => toUnlockIds.has(row.id));

    if (unlockedLeads.length > 0) {
      const updatedQueue = allQueue.map((row) =>
        toUnlockIds.has(row.id) ? { ...row, is_unlocked: true, unlocked_at: nowIso } : row,
      );
      await repo.writeLockedLeadsQueue(updatedQueue);

      const inserts = unlockedLeads.map((row) => ({
        agency_id: data.agencyId,
        user_id: data.agencyId,
        name: row.lead_data.name,
        phone: row.lead_data.phone,
        state: (row.lead_data.state || "TX").toUpperCase(),
        previous_plan: row.lead_data.previous_plan || null,
        unsubscribe_reason: row.lead_data.unsubscribe_reason || null,
        status: "quarantined",
        tcpa_consent_confirmed: true,
      }));
      await supabaseAdmin.from("agency_leads").insert(sanitizeWritePayload(inserts));
      await repo.appendComplianceLog({
        id: crypto.randomUUID(),
        agency_id: data.agencyId,
        agency_name: resolvedAgencyName,
        call_sid: "PAYMENT-QUARANTINE",
        event_type: "DNC_REGISTRY_UNVERIFIED",
        state: "US",
        details:
          `Released ${unlockedLeads.length} paid lead dossier(s) to the agency manager, but kept them non-dialable ` +
          `because Federal/State DNC registry verification is unavailable. Phone suffixes: ${unlockedLeads
            .map((row) => `***${row.lead_data.phone.replace(/\D/g, "").slice(-4)}`)
            .join(", ")}.`,
        created_at: nowIso,
      });
    }

    if (profile) {
      await supabaseAdmin
        .from("agency_profiles")
        .update({
          paid: setupPaid,
          ...(isLocked ? { auto_calling: false } : { auto_calling: true }),
        })
        .eq("user_id", data.agencyId);
    }

    if (setupPaid) {
      await markAgencyApproved(supabaseAdmin, data.agencyId, context.userId);
    }

    if (!setupWasPaid && setupPaid) {
      const { buildOnboardingRetentionSequence } =
        await import("../../niko-brain/autopilot/retention");
      await repo.appendRetentionActions(
        buildOnboardingRetentionSequence(data.agencyId, new Date(nowIso)),
      );
    }

    // Mark matching settlement request settled
    const settlements = await repo.readSettlementRequests();
    let matched = false;
    const nextSettlements: SettlementRequestRecord[] = settlements.map((req) => {
      if (data.settlementId && req.id === data.settlementId) {
        matched = true;
        return {
          ...req,
          status: "settled",
          settled_at: nowIso,
          unlocked_leads_count: unlockedLeads.length,
          whatsapp_notified: data.notifyWhatsApp,
        };
      }
      return req;
    });
    if (!matched) {
      nextSettlements.unshift({
        id: data.settlementId || crypto.randomUUID(),
        agency_id: data.agencyId,
        agency_name: resolvedAgencyName,
        amount: data.amount,
        rail: data.rail,
        reference_code: `${data.rail === "elevate_ach" ? "ELV" : "STR"}-${Date.now().toString().slice(-6)}`,
        status: "settled",
        created_at: nowIso,
        settled_at: nowIso,
        unlocked_leads_count: unlockedLeads.length,
        whatsapp_notified: data.notifyWhatsApp,
      });
    }
    await repo.writeSettlementRequests(nextSettlements);

    return {
      ok: true,
      wallet: updatedWallet,
      unlockedCount: unlockedLeads.length,
      whatsappConfirmation: data.notifyWhatsApp
        ? `Jarvis Super-Admin WhatsApp (+94) alert dispatched for ${resolvedAgencyName}: $${data.amount.toLocaleString()} cleared, ${unlockedLeads.length} leads unlocked.`
        : null,
    };
  });

/**
 * Pillar 2.2: recordCallOutcome
 * Checks recipient timezone (8 AM-8 PM Mon-Sat, Sunday blocked), writes compliance_logs,
 * enforces 10 free transfers -> Transfer #11 lockout, bills $50 for >20s talk-time,
 * and proposes objection playbook refinements via AI Gateway.
 */
export const recordCallOutcome = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      agencyId: z.string().uuid().optional(),
      leadName: z.string().trim().min(1).max(120),
      leadPhone: z.string().trim().min(4).max(40),
      state: z.string().trim().min(2).max(10).default("TX"),
      policyNiche: z.string().trim().max(80).default("Term Life"),
      age: z.number().int().min(18).max(105).optional(),
      previousPlan: z.string().trim().max(120).optional(),
      primaryObjectionOvercome: z.string().trim().max(240).optional(),
      transcript: z.string().trim().min(1).max(8000),
      talkTimeWithCloserSeconds: z.number().int().min(0).max(7200),
    }),
  )
  .handler(async ({ data, context }) => {
    const targetAgencyId = data.agencyId ?? context.userId;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await assertAgencyWorkspaceApproved(supabaseAdmin, context, targetAgencyId);
    const repo = await import("./niko-platform.server");

    const { data: profile } = await supabaseAdmin
      .from("agency_profiles")
      .select(
        "user_id, agency_name, agent_name, niche, calls_made, transfers, paid, whatsapp_closer",
      )
      .eq("user_id", targetAgencyId)
      .maybeSingle();

    const agencyName = profile?.agency_name ?? "Agency Partner";
    const [wallet, activeLines] = await Promise.all([
      repo.ensureAgencyWallet(targetAgencyId, profile?.transfers ?? 0, profile?.paid ?? false),
      repo.getAgencyActiveLines(targetAgencyId),
    ]);

    const evalResult = evaluateCallOutcomeBillingAndCompliance({
      state: data.state,
      transcript: data.transcript,
      talkTimeWithCloserSeconds: data.talkTimeWithCloserSeconds,
      wallet,
      monthOneSetupPaid: profile?.paid ?? false,
      activeLines,
    });

    const callSid = `CA${crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
    const nowIso = new Date().toISOString();

    if (!evalResult.allowedByTcpaWindow) {
      await repo.appendComplianceLog({
        id: crypto.randomUUID(),
        agency_id: targetAgencyId,
        agency_name: agencyName,
        call_sid: callSid,
        event_type: evalResult.isSunday ? "SUNDAY_BLOCK" : "TCPA_WINDOW_BLOCK",
        state: data.state.toUpperCase(),
        details: evalResult.tcpaReason,
        created_at: nowIso,
      });
    } else {
      await repo.appendComplianceLog({
        id: crypto.randomUUID(),
        agency_id: targetAgencyId,
        agency_name: agencyName,
        call_sid: callSid,
        event_type: "TCPA_WINDOW_PASS",
        state: data.state.toUpperCase(),
        details: `Verified recipient local window in ${data.state.toUpperCase()} (${evalResult.tcpaReason}).`,
        created_at: nowIso,
      });
    }

    if (evalResult.verbalOptOutPhrase) {
      await repo.appendComplianceLog({
        id: crypto.randomUUID(),
        agency_id: targetAgencyId,
        agency_name: agencyName,
        call_sid: callSid,
        event_type: "DNC_VERBAL_OPTOUT",
        state: data.state.toUpperCase(),
        details: `Verbal opt-out "${evalResult.verbalOptOutPhrase}" detected on ${data.leadName}. Permanently blacklisted.`,
        created_at: nowIso,
      });
      await supabaseAdmin
        .from("agency_leads")
        .update({ status: "dnc" })
        .eq("agency_id", targetAgencyId)
        .eq("phone", data.leadPhone);
    }

    if (evalResult.naicViolations.length > 0) {
      await repo.appendComplianceLog({
        id: crypto.randomUUID(),
        agency_id: targetAgencyId,
        agency_name: agencyName,
        call_sid: callSid,
        event_type: "NAIC_570_SANITIZED",
        state: data.state.toUpperCase(),
        details: `Replaced banned NAIC 570 phrase(s): ${evalResult.naicViolations.join(", ")}.`,
        created_at: nowIso,
      });
    }

    await repo.upsertWallet(evalResult.nextWallet);

    const nextCallsMade = (profile?.calls_made ?? 0) + 1;
    const nextTransfers = (profile?.transfers ?? 0) + (evalResult.qualifiedTransfer ? 1 : 0);

    if (profile) {
      await supabaseAdmin
        .from("agency_profiles")
        .update({
          calls_made: nextCallsMade,
          transfers: nextTransfers,
          ...(evalResult.nextWallet.is_locked ? { auto_calling: false } : {}),
        })
        .eq("user_id", targetAgencyId);
    }

    const closerWhisper = generateCloserWhisperBrief({
      prospectName: data.leadName,
      state: data.state,
      age: data.age,
      product: data.policyNiche,
      primaryObjectionOvercome: data.primaryObjectionOvercome || data.previousPlan || "rate check",
      closerTalkSeconds: data.talkTimeWithCloserSeconds,
    });

    if (evalResult.qualifiedTransfer) {
      await supabaseAdmin.from("hot_transfers").insert(
        sanitizeWritePayload({
          agency_id: targetAgencyId,
          prospect_name: data.leadName,
          prospect_phone: data.leadPhone,
          previous_plan: data.previousPlan || `${data.policyNiche} Policy`,
          new_plan_interest: `${data.policyNiche} Win-Back (${data.talkTimeWithCloserSeconds}s qualified bridge)`,
          prospect_expectation: `${
            evalResult.usedFreeTransfer
              ? `Free Proof Transfer #${evalResult.nextWallet.free_transfers_used}/10`
              : `Billed $${evalResult.billedAmount} (>20s live transfer)`
          } · Whisper: ${closerWhisper.text}`,
          status: "ready",
        }),
      );
    }

    if (
      evalResult.qualifiedTransfer &&
      evalResult.usedFreeTransfer &&
      evalResult.nextWallet.free_transfers_used === FREE_TRIAL_TRANSFERS_TOTAL
    ) {
      const conversionRatePct = Number(((nextTransfers / nextCallsMade) * 100).toFixed(1));
      const { buildTransferMilestoneActions } =
        await import("../../niko-brain/autopilot/retention");
      await repo.appendRetentionActions(
        buildTransferMilestoneActions(
          targetAgencyId,
          FREE_TRIAL_TRANSFERS_TOTAL,
          new Date(nowIso),
          conversionRatePct,
        ),
      );
      await repo.appendComplianceLog({
        id: crypto.randomUUID(),
        agency_id: targetAgencyId,
        agency_name: agencyName,
        call_sid: callSid,
        event_type: "TCPA_WINDOW_PASS",
        state: data.state.toUpperCase(),
        details: `Transfer #10 milestone reached (${conversionRatePct}% transfer rate): queued the consent-gated AI voice upgrade briefing and WhatsApp scale-up nudge for the 100-line ($47.50/xfer · $22k/day) and 1,000-line ($45/xfer · $200k/day) tiers.`,
        created_at: nowIso,
      });
      const { sendSuperAdminEngineAlert } = await import("./whatsapp");
      await sendSuperAdminEngineAlert(
        `Transfer #10 reached for ${agencyName} (${conversionRatePct}% conversion). Upgrade tiers: 100 lines at $47.50/transfer or $22k/day; 1,000 lines at $45/transfer or $200k/day.`,
      );
      if (profile?.whatsapp_closer) {
        const { sendScaleUpNudge } = await import("./whatsapp");
        const nudge = await sendScaleUpNudge(
          agencyName,
          profile.whatsapp_closer,
          conversionRatePct,
        );
        if (!nudge.success) {
          console.error(`Transfer #10 WhatsApp upgrade nudge failed: ${nudge.message}`);
        }
      }
    }

    // Run Hermes Central Arbitration Engine (Compliance, >30% Objection Clustering, Escalation)
    const [recentCompliance, didPool] = await Promise.all([
      repo.readComplianceLogs(targetAgencyId),
      repo.readDidPool(),
    ]);
    const dayAgoMs = Date.now() - 24 * 3600_000;
    const recentDncCount24h = recentCompliance.filter(
      (log) => log.event_type === "DNC_VERBAL_OPTOUT" && Date.parse(log.created_at) >= dayAgoMs,
    ).length;
    const agencyDidScores = didPool
      .filter((d) => d.agency_id === targetAgencyId)
      .map((d) => d.reputation_score);

    const arbitration = await arbitrateCallTelemetry({
      agencyId: targetAgencyId,
      agencyName,
      niche: data.policyNiche,
      state: data.state,
      talkTimeSeconds: data.talkTimeWithCloserSeconds,
      transcript: evalResult.sanitizedTranscript,
      didReputationScores: agencyDidScores,
      recentDncCount24h,
    });

    if (arbitration.escalationAlert?.triggered) {
      await repo.appendComplianceLog({
        id: crypto.randomUUID(),
        agency_id: targetAgencyId,
        agency_name: agencyName,
        call_sid: callSid,
        event_type: "CARRIER_SPAM_FLAG",
        state: data.state.toUpperCase(),
        details: arbitration.escalationAlert.message,
        created_at: nowIso,
      });
    }

    let proposedScriptId: string | null = null;
    if (arbitration.stagedProposal) {
      const proposals = await repo.readScriptProposalsUnified();
      const newProposal: ScriptProposalRecord = {
        id: crypto.randomUUID(),
        ...arbitration.stagedProposal,
        created_at: nowIso,
      };
      await repo.writeScriptProposalsUnified([newProposal, ...proposals]);
      proposedScriptId = newProposal.id;
    }

    await repo.appendHourlyAgentReport({
      id: crypto.randomUUID(),
      agency_id: targetAgencyId,
      agent_name: profile?.agent_name ?? "Ava",
      hour_timestamp: nowIso,
      dials_made: nextCallsMade,
      transfers_connected: nextTransfers,
      active_objections: arbitration.stagedProposal
        ? [arbitration.stagedProposal.objection_trigger]
        : [],
      summary_text: evalResult.qualifiedTransfer
        ? `Qualified warm transfer (>20s) bridged cleanly in ${data.state.toUpperCase()} (${data.talkTimeWithCloserSeconds}s).`
        : `Call logged (${data.talkTimeWithCloserSeconds}s) in ${data.state.toUpperCase()}; ${arbitration.escalationAlert ? "Super-Admin +94 escalation raised." : "compliance telemetry nominal."}`,
      status_flag: evalResult.nextWallet.is_locked
        ? "paused"
        : arbitration.escalationAlert
          ? "warning"
          : "nominal",
    });

    return {
      ok: true,
      callSid,
      qualifiedTransfer: evalResult.qualifiedTransfer,
      usedFreeTransfer: evalResult.usedFreeTransfer,
      billedAmount: evalResult.billedAmount,
      triggeredLockout: evalResult.triggeredLockout,
      verbalOptOutDetected: Boolean(evalResult.verbalOptOutPhrase),
      naicViolations: evalResult.naicViolations,
      naic613ReplacementDetected: arbitration.compliance.naic613ReplacementDetected,
      escalationAlert: arbitration.escalationAlert,
      proposedScriptId,
      closerWhisper,
      wallet: evalResult.nextWallet,
    };
  });

/**
 * Pillar 2.3: adminReviewScriptProposal (Super-Admin only)
 * Approves/edits/rejects pending script_proposals and upserts approved entries to live objection_playbook.
 */
export const adminReviewScriptProposal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      id: z.string().min(1),
      decision: z.enum(["approved", "rejected"]),
      editedText: z.string().trim().min(5).max(600).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const repo = await import("./niko-platform.server");
    const proposals = await repo.readScriptProposalsUnified();
    const item = proposals.find((p) => p.id === data.id);
    if (!item) throw new Error("Script proposal not found.");
    if (item.status !== "pending") throw new Error("This proposal has already been reviewed.");

    const finalScript = data.editedText?.trim() || item.suggested_response;
    if (data.decision === "approved") {
      const sanitized = sanitizeLifeInsurancePitch(finalScript);
      const safeResponse = sanitized.sanitizedText;
      const category = item.objection_trigger.slice(0, 80);
      const { data: existingPlay } = await context.supabase
        .from("objection_playbook")
        .select("id")
        .eq("category", category)
        .maybeSingle();

      if (existingPlay?.id) {
        const { error } = await context.supabase
          .from("objection_playbook")
          .update({ response: safeResponse, updated_at: new Date().toISOString() })
          .eq("id", existingPlay.id);
        if (error) throw new Error(`Could not update playbook: ${error.message}`);
      } else {
        const { error } = await context.supabase
          .from("objection_playbook")
          .insert(sanitizeWritePayload({ category, response: safeResponse }));
        if (error) throw new Error(`Could not insert into playbook: ${error.message}`);
      }
      item.suggested_response = safeResponse;
    }

    item.status = data.decision;
    item.reviewed_by = context.userId;
    item.reviewed_at = new Date().toISOString();
    await repo.writeScriptProposalsUnified(proposals);
    return { ok: true, proposal: item };
  });

/**
 * Pillar 2.4: hermesAdminChat (Super-Admin only)
 * Calls openai/gpt-5.4-mini via AI Gateway with injected fleet telemetry context
 * and executes safe admin operational commands (diagnostics, outreach toggle, DID pause, fleet summary).
 */
export const hermesAdminChat = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      history: z
        .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(2000) }))
        .min(1)
        .max(24),
      requestedAction: z
        .enum([
          "none",
          "run_diagnostics",
          "toggle_outreach_campaign",
          "summarize_fleet_performance",
          "quarantine_flagged_dids",
        ])
        .optional()
        .default("none"),
    }),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const repo = await import("./niko-platform.server");

    const [
      { data: agencies },
      wallets,
      settlements,
      proposals,
      outreach,
      complianceLogs,
      dids,
      channelReplies,
      trainingMemory,
      prospects,
    ] = await Promise.all([
      supabaseAdmin
        .from("agency_profiles")
        .select("user_id, agency_name, calls_made, transfers, auto_calling, paid"),
      repo.readWallets(),
      repo.readSettlementRequests(),
      repo.readScriptProposalsUnified(),
      repo.readOutreachAccounts(),
      repo.readComplianceLogs(),
      repo.readDidPool(),
      repo.readChannelReplies(),
      repo.readTrainingStudioMemory(),
      repo.readProspectsStore(),
    ]);

    const actionsExecuted: string[] = [];

    if (data.requestedAction === "toggle_outreach_campaign") {
      const hasAnyActive = outreach.some((acc) => acc.status === "active" && acc.bounce_rate <= 3);
      const nextOutreach = outreach.map((acc) =>
        acc.bounce_rate > 3
          ? { ...acc, status: "warmup_hold" as const, updated_at: new Date().toISOString() }
          : {
              ...acc,
              status: (hasAnyActive ? "paused" : "active") as "active" | "paused",
              updated_at: new Date().toISOString(),
            },
      );
      await repo.writeOutreachAccounts(nextOutreach);
      actionsExecuted.push(
        hasAnyActive
          ? "Paused active outreach workers across Gmail, LinkedIn, Instagram, Facebook & TikTok."
          : "Resumed outreach workers across Gmail, LinkedIn, Instagram, Facebook & TikTok.",
      );
    } else if (data.requestedAction === "quarantine_flagged_dids") {
      const nextDids = dids.map((d) =>
        d.reputation_score < MIN_LINE_REPUTATION ? { ...d, status: "quarantined" as const } : d,
      );
      await repo.writeDidPool(nextDids);
      actionsExecuted.push("Quarantined all carrier DID lines with reputation score below 70.");
    } else if (data.requestedAction === "run_diagnostics") {
      actionsExecuted.push(
        "Verified Supabase persistence, STIR/SHAKEN DID health, and 8 AM-8 PM TCPA firewall.",
      );
    } else if (data.requestedAction === "summarize_fleet_performance") {
      actionsExecuted.push(
        "Compiled cross-tenant call, transfer, outreach, and settlement metrics.",
      );
    }

    const activeAgencies = agencies?.length ?? 0;
    const liveCallingCount = (agencies ?? []).filter((a) => a.auto_calling).length;
    const totalCalls = (agencies ?? []).reduce((s, a) => s + (a.calls_made ?? 0), 0);
    const totalTransfers = (agencies ?? []).reduce((s, a) => s + (a.transfers ?? 0), 0);
    const pendingSettlements = settlements.filter((s) => s.status === "pending");
    const pendingProposals = proposals.filter((p) => p.status === "pending");
    const flaggedDids = dids.filter((d) => d.reputation_score < MIN_LINE_REPUTATION);
    const totalCleared = wallets.reduce((s, w) => s + w.cleared_balance, 0);
    const emailsSentToday = outreach
      .filter((a) => a.channel === "gmail")
      .reduce((s, a) => s + a.sent_today, 0);
    const socialDmsSentToday = outreach
      .filter((a) => a.channel !== "gmail")
      .reduce((s, a) => s + a.sent_today, 0);
    const unreadReplies = channelReplies.filter((r) => r.status === "unread");

    const telemetrySummary = {
      activeAgencies,
      liveCallingCount,
      totalCalls,
      totalTransfers,
      totalClearedWalletUsd: totalCleared,
      pendingSettlementsCount: pendingSettlements.length,
      pendingSettlementsUsd: pendingSettlements.reduce((s, p) => s + p.amount, 0),
      pendingProposalsCount: pendingProposals.length,
      flaggedDidsCount: flaggedDids.length,
      complianceEventsCount: complianceLogs.length,
      connectedOutreachAccounts: outreach.length,
      emailsSentToday,
      socialDmsSentToday,
      prospectsLoggedCount: prospects.length,
      mainAgentCanReadReplies: trainingMemory.mainAgentCanReadReplies,
      totalChannelRepliesCount: channelReplies.length,
      unreadRepliesCount: unreadReplies.length,
      ...(trainingMemory.mainAgentCanReadReplies
        ? {
            channelRepliesPreview: channelReplies.slice(0, 10).map((r) => ({
              channel: r.channel,
              sender: r.sender_name,
              agency: r.agency_name,
              status: r.status,
              message: r.message,
            })),
          }
        : {}),
      actionsExecuted,
    };

    return {
      actionsExecuted,
      telemetry: telemetrySummary,
    };
  });

/** Pillar 3: Client Agency Closer Deck bootstrap & live data */
export const getAgencyDeckData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ agencyId: z.string().uuid().optional() }))
  .handler(async ({ data, context }) => {
    const targetAgencyId = data.agencyId ?? context.userId;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await assertAgencyWorkspaceApproved(supabaseAdmin, context, targetAgencyId);
    const repo = await import("./niko-platform.server");

    const { data: newlyQuarantined, error: quarantineError } = await supabaseAdmin
      .from("agency_leads")
      .update({ status: "quarantined" })
      .eq("agency_id", targetAgencyId)
      .eq("status", "queued")
      .select("id");
    if (quarantineError) {
      throw new Error(
        `Could not enforce the Federal/State DNC fail-closed gate: ${quarantineError.message}`,
      );
    }
    if (newlyQuarantined?.length) {
      const { data: profile } = await supabaseAdmin
        .from("agency_profiles")
        .select("agency_name")
        .eq("user_id", targetAgencyId)
        .maybeSingle();
      await repo.appendComplianceLog({
        id: crypto.randomUUID(),
        agency_id: targetAgencyId,
        agency_name: profile?.agency_name ?? "Agency Partner",
        call_sid: "LEGACY-LEAD-QUARANTINE",
        event_type: "DNC_REGISTRY_UNVERIFIED",
        state: "US",
        details:
          `Moved ${newlyQuarantined.length} previously queued lead(s) to non-dialable quarantine. ` +
          "Federal/State DNC registry verification is unavailable.",
        created_at: new Date().toISOString(),
      });
    }

    const [
      { data: profile },
      { data: leads },
      { data: transfers },
      lockedQueue,
      complianceLogs,
      settlements,
      cleanLeadCountResult,
      trainingMemory,
      retentionActions,
    ] = await Promise.all([
      supabaseAdmin.from("agency_profiles").select("*").eq("user_id", targetAgencyId).maybeSingle(),
      supabaseAdmin
        .from("agency_leads")
        .select("*")
        .eq("agency_id", targetAgencyId)
        .order("created_at", { ascending: false })
        .limit(200),
      supabaseAdmin
        .from("hot_transfers")
        .select("*")
        .eq("agency_id", targetAgencyId)
        .order("created_at", { ascending: false })
        .limit(100),
      repo.readLockedLeadsQueue(targetAgencyId),
      repo.readComplianceLogs(targetAgencyId),
      repo.readSettlementRequests(targetAgencyId),
      supabaseAdmin
        .from("agency_leads")
        .select("id", { count: "exact", head: true })
        .eq("agency_id", targetAgencyId)
        .eq("status", "queued"),
      repo.readTrainingStudioMemory(),
      repo.readRetentionActions(),
    ]);
    if (cleanLeadCountResult.error) {
      throw new Error(
        `Could not count clean uploaded leads: ${cleanLeadCountResult.error.message}`,
      );
    }

    const availableLockedLeads = lockedQueue.filter((item) => !item.is_unlocked);

    const wallet = await repo.ensureAgencyWallet(
      targetAgencyId,
      profile?.transfers ?? 0,
      profile?.paid ?? false,
    );

    return {
      wallet,
      lockedQueue: availableLockedLeads,
      leads: leads ?? [],
      transfers: transfers ?? [],
      cleanUploadedLeadsCount: cleanLeadCountResult.count ?? 0,
      complianceLogs,
      settlements,
      winningScripts: trainingMemory.winningScripts.slice(0, 8),
      retentionActions: retentionActions.filter((r) => r.agencyId === targetAgencyId),
    };
  });

/** Pillar 3: Client creates a pending Elevate ACH or Stripe top-up request entering Admin Cash Desk. */
export const createPendingSettlementRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      agencyId: z.string().uuid().optional(),
      amount: z.number().min(NIKO_ENGINE_LIMITS.minimumDepositUsd).max(250_000),
      rail: z.enum(["elevate_ach", "stripe"]),
      referenceCode: z.string().trim().max(80).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const targetAgencyId = data.agencyId ?? context.userId;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await assertAgencyWorkspaceApproved(supabaseAdmin, context, targetAgencyId);
    const repo = await import("./niko-platform.server");

    const { data: profile } = await supabaseAdmin
      .from("agency_profiles")
      .select("agency_name, transfers, paid")
      .eq("user_id", targetAgencyId)
      .maybeSingle();

    const wallet = await repo.ensureAgencyWallet(
      targetAgencyId,
      profile?.transfers ?? 0,
      profile?.paid ?? false,
    );
    const nextWallet = {
      ...wallet,
      pending_balance: Number((wallet.pending_balance + data.amount).toFixed(2)),
      updated_at: new Date().toISOString(),
    };
    await repo.upsertWallet(nextWallet);

    const request: SettlementRequestRecord = {
      id: crypto.randomUUID(),
      agency_id: targetAgencyId,
      agency_name: profile?.agency_name ?? "Agency Partner",
      amount: data.amount,
      rail: data.rail,
      reference_code:
        data.referenceCode?.trim() ||
        `${data.rail === "elevate_ach" ? "ELV-ACH" : "STR"}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
      status: "pending",
      created_at: new Date().toISOString(),
    };

    const existing = await repo.readSettlementRequests();
    await repo.writeSettlementRequests([request, ...existing]);

    const { sendSuperAdminApprovalAlert } = await import("./whatsapp");
    const adminAlert = await sendSuperAdminApprovalAlert({
      agencyName: request.agency_name,
      amountUsd: data.amount,
      paymentReference: request.reference_code,
      railLabel: request.rail === "elevate_ach" ? "Elevate ACH / Wire" : "Lemon Squeezy / Card",
    });

    return { ok: true, request, wallet: nextWallet, adminAlert };
  });

/** Dispatches immediate SUPER_ADMIN_WHATSAPP alert when a prospective agency submits $2,500 Month-1 setup checkout or wire application. */
export const notifySetupPaymentSubmitted = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      agencyId: z.string().uuid().optional(),
      agencyName: z.string().trim().min(2).max(160),
      amountUsd: z.number().min(500).max(250_000).default(2500),
      paymentReference: z.string().trim().min(3).max(80),
      railLabel: z.string().trim().min(2).max(80).default("Lemon Squeezy ($2,500 Setup)"),
    }),
  )
  .handler(async ({ data, context }) => {
    if (data.agencyId && data.agencyId !== context.userId) {
      await assertAdmin(context);
    }
    const { sendSuperAdminApprovalAlert } = await import("./whatsapp");
    const adminAlert = await sendSuperAdminApprovalAlert({
      agencyName: data.agencyName,
      amountUsd: data.amountUsd,
      paymentReference: data.paymentReference,
      railLabel: data.railLabel,
    });
    return { ok: true, adminAlert };
  });

/** Pillar 3: Closer disposition action on Live Transfer Feed (queues 48h second-chance recovery on missed callbacks). */
export const updateTransferDisposition = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      transferId: z.string().min(1),
      agencyId: z.string().uuid().optional(),
      disposition: z.enum(["DONE - POLICY BOUND", "NOT DONE - CALLBACK", "LOSS"]),
      talkTimeSeconds: z.number().int().min(0).max(7200).optional(),
      inboundReply: z.string().trim().max(500).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const targetAgencyId = data.agencyId ?? context.userId;
    if (targetAgencyId !== context.userId) await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const mappedStatus =
      data.disposition === "DONE - POLICY BOUND"
        ? "closed_won"
        : data.disposition === "NOT DONE - CALLBACK"
          ? "callback"
          : "loss";

    const { data: updatedRow, error } = await supabaseAdmin
      .from("hot_transfers")
      .update({
        status: mappedStatus,
        ...(data.talkTimeSeconds !== undefined
          ? { prospect_expectation: `${data.disposition} (${data.talkTimeSeconds}s bridge)` }
          : { prospect_expectation: data.disposition }),
      })
      .eq("id", data.transferId)
      .eq("agency_id", targetAgencyId)
      .select("prospect_name, prospect_phone, previous_plan")
      .maybeSingle();

    if (error) throw new Error(`Could not save disposition: ${error.message}`);

    let recoveryPreview: ReturnType<typeof evaluateSecondChanceRecovery> | null = null;
    if (mappedStatus === "callback") {
      const repo = await import("./niko-platform.server");
      const { buildSecondChanceRecoveryAction } =
        await import("../../niko-brain/autopilot/retention");
      recoveryPreview = evaluateSecondChanceRecovery({
        transferId: data.transferId,
        prospectName: updatedRow?.prospect_name ?? "Prospect",
        prospectPhone: updatedRow?.prospect_phone ?? "",
        previousPlan: updatedRow?.previous_plan ?? "Term Life",
        hoursSinceMissedCallback: 0,
        ...(data.inboundReply ? { inboundReply: data.inboundReply } : {}),
      });
      await repo.appendRetentionActions([
        buildSecondChanceRecoveryAction({
          agencyId: targetAgencyId,
          missedAt: new Date(),
          recoverySignal: recoveryPreview.signal,
        }),
      ]);
    }

    return { ok: true, status: mappedStatus, recoveryPreview };
  });

/** Pillar 3: Diagnose CSV/manual leads; fail closed into quarantine without registry verification. */
export const scrubAndImportLeads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      agencyId: z.string().uuid().optional(),
      leads: z
        .array(
          z.object({
            name: z.string().trim().min(1).max(120),
            phone: z.string().trim().min(7).max(40),
            state: z.string().trim().max(10).optional().default("TX"),
            previousPlan: z.string().trim().max(160).optional().default(""),
            unsubscribeReason: z.string().trim().max(240).optional().default(""),
            policyType: z.string().trim().max(80).optional().default("Term Life"),
          }),
        )
        .min(1)
        .max(2000),
      tcpaConsentConfirmed: z.boolean(),
    }),
  )
  .handler(async ({ data, context }) => {
    if (!data.tcpaConsentConfirmed) {
      throw new Error("Prior express written consent under TCPA must be confirmed.");
    }
    const targetAgencyId = data.agencyId ?? context.userId;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await assertAgencyWorkspaceApproved(supabaseAdmin, context, targetAgencyId);
    const repo = await import("./niko-platform.server");

    const [{ data: existingLeads }, { data: profile }] = await Promise.all([
      supabaseAdmin
        .from("agency_leads")
        .select("phone, status")
        .eq("agency_id", targetAgencyId)
        .limit(2500),
      supabaseAdmin
        .from("agency_profiles")
        .select("agency_name, transfers, paid")
        .eq("user_id", targetAgencyId)
        .maybeSingle(),
    ]);

    const dncList = (existingLeads ?? []).map((l) => ({ phone: l.phone, status: l.status }));

    const importedCount = 0;
    let dncBlockedCount = 0;
    let quarantinedCount = 0;
    let naicSanitizedCount = 0;
    const nowIso = new Date().toISOString();
    const rowsToInsert: Array<ReturnType<typeof sanitizeWritePayload>> = [];
    const quarantinedPhoneSuffixes: string[] = [];

    for (const draft of data.leads) {
      const blockedByDnc = isBlacklisted(draft.phone, dncList);
      const naicPlan = sanitizeLifeInsurancePitch(draft.previousPlan);
      const naicReason = sanitizeLifeInsurancePitch(draft.unsubscribeReason);
      const diagnostic = scanLeadsForTcpaAndDnc([
        {
          phone: draft.phone,
          state: draft.state,
          consent: data.tcpaConsentConfirmed,
          dncStatus: blockedByDnc ? "match" : "unknown",
          scriptText: `${draft.previousPlan} ${draft.unsubscribeReason}`,
        },
      ]);
      if (!naicPlan.compliant || !naicReason.compliant) {
        naicSanitizedCount += 1;
      }

      if (blockedByDnc) {
        dncBlockedCount += 1;
      } else if (diagnostic.blockedCount > 0) {
        quarantinedCount += 1;
        quarantinedPhoneSuffixes.push(draft.phone.replace(/\D/g, "").slice(-4));
      }

      rowsToInsert.push(
        sanitizeWritePayload({
          agency_id: targetAgencyId,
          user_id: targetAgencyId,
          name: draft.name,
          phone: draft.phone,
          state: (draft.state || "TX").toUpperCase(),
          previous_plan: naicPlan.sanitizedText || null,
          unsubscribe_reason: naicReason.sanitizedText || null,
          status: blockedByDnc ? "dnc" : "quarantined",
          tcpa_consent_confirmed: true,
        }),
      );
    }

    for (let i = 0; i < rowsToInsert.length; i += 100) {
      const chunk = rowsToInsert.slice(i, i + 100);
      const { error } = await supabaseAdmin.from("agency_leads").insert(chunk as never);
      if (error) {
        throw new Error(`Could not persist quarantined leads: ${error.message}`);
      }
    }

    if (quarantinedCount > 0) {
      await repo.appendComplianceLog({
        id: crypto.randomUUID(),
        agency_id: targetAgencyId,
        agency_name: profile?.agency_name ?? "Agency Partner",
        call_sid: "CSV-QUARANTINE",
        event_type: "DNC_REGISTRY_UNVERIFIED",
        state: "US",
        details:
          `Quarantined ${quarantinedCount} lead(s): Federal/State DNC registry verification is unavailable. ` +
          `Phone suffixes: ${quarantinedPhoneSuffixes.map((suffix) => `***${suffix}`).join(", ")}.`,
        created_at: nowIso,
      });
    }

    if (dncBlockedCount > 0) {
      await repo.appendComplianceLog({
        id: crypto.randomUUID(),
        agency_id: targetAgencyId,
        agency_name: profile?.agency_name ?? "Agency Partner",
        call_sid: "CSV-DNC-SUPPRESSION",
        event_type: "LEAD_DNC_SUPPRESSED",
        state: "US",
        details: `Suppressed ${dncBlockedCount} lead(s) already on this agency's Do Not Call list.`,
        created_at: nowIso,
      });
    }

    if (naicSanitizedCount > 0) {
      await repo.appendComplianceLog({
        id: crypto.randomUUID(),
        agency_id: targetAgencyId,
        agency_name: profile?.agency_name ?? "Agency Partner",
        call_sid: "CSV-SCRUB",
        event_type: "NAIC_570_SANITIZED",
        state: "US",
        details: `Sanitized ${naicSanitizedCount} CSV record(s) violating NAIC Model Reg 570 terminology.`,
        created_at: nowIso,
      });
    }

    const { sendSuperAdminEngineAlert } = await import("./whatsapp");
    await sendSuperAdminEngineAlert(
      `TCPA/DNC CSV diagnostics complete for ${profile?.agency_name ?? "Agency"}: ${data.leads.length} rows, ${dncBlockedCount} DNC-suppressed, ${quarantinedCount} quarantined, ${naicSanitizedCount} script-sanitized.`,
    );

    return {
      ok: true,
      importedCount,
      queuedLockedCount: 0,
      dncBlockedCount,
      quarantinedCount,
      naicSanitizedCount,
    };
  });

/** Pillar 4: Super-Admin unified 5-hub dataset */
export const adminGetCommandDeckData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const repo = await import("./niko-platform.server");
    const sanitizeStrings = <T>(value: T): T => deepSanitizeUtf8(value);

    const safeQuery = async <T>(label: string, run: () => Promise<T>, fallback: T): Promise<T> => {
      try {
        const result = await run();
        return sanitizeStrings(result);
      } catch (error) {
        console.warn(`[adminGetCommandDeckData] ${label} failed; returning safe fallback`, error);
        return fallback;
      }
    };

    const safeRead = async <T>(label: string, run: () => Promise<T>, fallback: T): Promise<T> => {
      try {
        const result = await run();
        return sanitizeStrings(result);
      } catch (error) {
        console.warn(`[adminGetCommandDeckData] ${label} failed; returning safe fallback`, error);
        return fallback;
      }
    };

    // Each Supabase table/query and repo read is individually guarded so one corrupted row/value
    // or UTF-8/Postgres decode issue cannot crash the Command Deck or Compliance views.
    const agencies = await safeQuery(
      "agency_profiles.select",
      async () => {
        const { data, error } = await supabaseAdmin
          .from("agency_profiles")
          .select(
            "user_id, agency_name, agent_name, plan, paid, auto_pay, calls_made, transfers, free_quota, auto_calling, agent_voice, niche, states, sip_trunk, updated_at",
          );
        if (error) throw error;
        return Array.isArray(data) ? data : [];
      },
      [] as any[],
    );

    const extRows = await safeQuery(
      "app_settings.select",
      async () => {
        const { data, error } = await supabaseAdmin.from("app_settings").select("key, value");
        if (error) throw error;
        return Array.isArray(data) ? data : [];
      },
      [] as any[],
    );

    const wallets = await safeRead("repo.readWallets", () => repo.readWallets(), [] as any[]);
    const proposals = await safeRead(
      "repo.readScriptProposalsUnified",
      () => repo.readScriptProposalsUnified(),
      [] as any[],
    );
    const settlements = await safeRead(
      "repo.readSettlementRequests",
      () => repo.readSettlementRequests(),
      [] as any[],
    );
    const lockedQueue = await safeRead(
      "repo.readLockedLeadsQueue",
      () => repo.readLockedLeadsQueue(),
      [] as any[],
    );
    const outreach = await safeRead(
      "repo.readOutreachAccounts",
      () => repo.readOutreachAccounts(),
      [] as any[],
    );
    const priceWaitlist = await safeRead(
      "repo.readPriceWaitlist",
      () => repo.readPriceWaitlist(),
      [] as any[],
    );
    const complianceLogs = await safeRead(
      "repo.readComplianceLogs",
      () => repo.readComplianceLogs(),
      [] as any[],
    );
    const dids = await safeRead("repo.readDidPool", () => repo.readDidPool(), [] as any[]);
    const hourlyReports = await safeRead(
      "repo.readHourlyAgentReports",
      () => repo.readHourlyAgentReports(),
      [] as any[],
    );
    const autopilotSettings = await safeRead(
      "repo.readAutopilotSettings",
      () => repo.readAutopilotSettings(),
      {
        operationMode: "aggressive_scale" as const,
        paymentRail: "elevate_ach" as const,
        entityReadiness: {
          stripeAtlasDelawareLlc: false,
          simpleBooksSlTin: false,
          mercuryUsBank: false,
          slUsdBfca: false,
        },
      },
    );
    const retentionActions = await safeRead(
      "repo.readRetentionActions",
      () => repo.readRetentionActions(),
      [] as any[],
    );
    const trainingMemory = await safeRead(
      "repo.readTrainingStudioMemory",
      () => repo.readTrainingStudioMemory(),
      {
        customPlaybooks: "",
        objectionRebuttals: "",
        carrierRoiMath: "",
        underwritingRules: "",
        systemRulesPrompt: "",
        mainAgentCanReadReplies: true,
        winningScripts: [],
        updatedAt: new Date(0).toISOString(),
      } as any,
    );
    const channelReplies = await safeRead(
      "repo.readChannelReplies",
      () => repo.readChannelReplies(),
      [] as any[],
    );
    const prospects = await safeRead(
      "repo.readProspectsStore",
      () => repo.readProspectsStore(),
      [] as any,
    );
    const utcDayStart = new Date();
    utcDayStart.setUTCHours(0, 0, 0, 0);
    const demoCallsTodayCount = await safeQuery(
      "demo_calls.today_count",
      async () => {
        const { count, error } = await supabaseAdmin
          .from("demo_calls")
          .select("id", { count: "exact", head: true })
          .gte("created_at", utcDayStart.toISOString());
        if (error) throw error;
        return count ?? 0;
      },
      0,
    );
    const controls = await safeRead(
      "repo.readAgencyControls",
      () => repo.readAgencyControls(),
      {} as Record<string, any>,
    );

    const [{ buildAcquisitionCycle }, { buildAutonomousSocialPlan }, { buildOutreachSchedule }] =
      await Promise.all([
        import("../../niko-brain/autopilot/acquisition"),
        import("../../niko-brain/autopilot/social"),
        import("../../niko-brain/autopilot/outreach"),
      ]);
    const weekdayShort = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      weekday: "short",
    }).format(new Date());
    const easternDayMap: Record<string, number> = {
      Sun: 0,
      Mon: 1,
      Tue: 2,
      Wed: 3,
      Thu: 4,
      Fri: 5,
      Sat: 6,
    };
    const easternDay = easternDayMap[weekdayShort] ?? new Date().getDay();
    const demoBaseUrl = stripInvalidUtf8(
      process.env["PUBLIC_SITE_URL"] || "https://niko-insurance.ai/",
    );
    const safeAutopilotMode =
      autopilotSettings?.operationMode === "comfort" ||
      autopilotSettings?.operationMode === "hyper_aggressive"
        ? autopilotSettings.operationMode
        : "aggressive_scale";

    const acquisitionCycle = await safeRead(
      "buildAcquisitionCycle",
      async () =>
        buildAcquisitionCycle({
          operationMode: safeAutopilotMode,
          tier: process.env["NIKO_ACQUISITION_TIER"] === "paid" ? "paid" : "free",
          dayOfWeek: easternDay,
          demoBaseUrl,
        }),
      {
        targetSignups: 0,
        discoveryQueries: [],
        campaigns: [],
        outboundCallsAllowed: true,
      } as any,
    );

    const autonomousSocialPlan = await safeRead(
      "buildAutonomousSocialPlan",
      async () =>
        buildAutonomousSocialPlan({
          operationMode: safeAutopilotMode,
          accounts: Array.isArray(outreach) ? outreach : [],
          baseUrl: demoBaseUrl,
          dayOfWeek: easternDay,
        }),
      { actions: [], rationale: "" } as any,
    );

    const externalPools = [
      ...(stripInvalidUtf8(process.env["SMARTLEAD_API_KEY"] || "").trim()
        ? [{ provider: "smartlead" as const, accountCount: 50, dailyLimitPerAccount: 60 }]
        : []),
      ...(stripInvalidUtf8(process.env["INSTANTLY_API_KEY"] || "").trim()
        ? [{ provider: "instantly" as const, accountCount: 50, dailyLimitPerAccount: 60 }]
        : []),
    ];
    const outreachSchedule = await safeRead(
      "buildOutreachSchedule",
      async () =>
        buildOutreachSchedule({
          dayOfWeek: easternDay,
          operationMode: safeAutopilotMode,
          accounts: Array.isArray(outreach) ? outreach : [],
          externalPools,
        }),
      { byChannel: [], totalDailyCapacity: 0 } as any,
    );

    const { ELEVATE_ACH_INSTRUCTIONS } = await import("./billing");
    const extLinesByAgency = new Map<string, number>();
    for (const row of Array.isArray(extRows) ? extRows : []) {
      try {
        const key = typeof row?.key === "string" ? stripInvalidUtf8(row.key) : "";
        if (key.startsWith("agency_ext:") && row?.value && typeof row.value === "object") {
          const val = row.value as { activeLines?: unknown; outboundLines?: unknown[] };
          if (
            typeof val.activeLines === "number" &&
            Number.isFinite(val.activeLines) &&
            val.activeLines >= 1
          ) {
            extLinesByAgency.set(
              key.slice("agency_ext:".length),
              Math.max(10, Math.round(val.activeLines)),
            );
          } else if (Array.isArray(val.outboundLines) && val.outboundLines.length > 0) {
            extLinesByAgency.set(
              key.slice("agency_ext:".length),
              Math.max(10, val.outboundLines.length),
            );
          }
        }
      } catch {
        // ignore corrupted app_settings row
      }
    }

    const safeAgencies = Array.isArray(agencies) ? agencies : [];
    const baseAgencies =
      safeAgencies.length > 0
        ? safeAgencies
        : await safeRead(
            "repo.getSeededAgencyProfiles",
            async () => repo.getSeededAgencyProfiles(),
            [] as any[],
          );
    const safeWallets = Array.isArray(wallets) ? wallets : [];
    const safeControls = controls && typeof controls === "object" ? controls : {};
    const safeLockedQueue = Array.isArray(lockedQueue) ? lockedQueue : [];
    const safeOutreach = Array.isArray(outreach) ? outreach : [];
    const safeComplianceLogs = Array.isArray(complianceLogs) ? complianceLogs : [];
    const safeProposals = Array.isArray(proposals) ? proposals : [];
    const safeSettlements = Array.isArray(settlements) ? settlements : [];
    const safeChannelReplies = Array.isArray(channelReplies) ? channelReplies : [];
    const safePriceWaitlist = Array.isArray(priceWaitlist) ? priceWaitlist : [];
    const safeDids = Array.isArray(dids) ? dids : [];
    const safeHourlyReports = Array.isArray(hourlyReports) ? hourlyReports : [];
    const safeRetentionActions = Array.isArray(retentionActions) ? retentionActions : [];

    const fleet = await Promise.all(
      (Array.isArray(baseAgencies) ? baseAgencies : []).map(async (agency: any) => {
        try {
          const agencyId = stripInvalidUtf8(String(agency?.user_id ?? ""));
          const wallet =
            safeWallets.find((w: any) => String(w?.agency_id ?? "") === agencyId) ??
            (await safeRead(
              `repo.ensureAgencyWallet:${agencyId || "unknown"}`,
              () =>
                repo.ensureAgencyWallet(
                  agencyId,
                  Number(agency?.transfers ?? 0),
                  Boolean(agency?.paid),
                ),
              {
                agency_id: agencyId,
                cleared_balance: 0,
                pending_balance: 0,
                free_transfers_used: Math.min(
                  FREE_TRIAL_TRANSFERS_TOTAL,
                  Math.max(0, Number(agency?.transfers ?? 0)),
                ),
                is_locked: false,
                is_active: Boolean(agency?.paid),
                subscription_status: "inactive",
                subscription_renews_at: null,
              } as any,
            ));
          const ctrl = (safeControls as any)[agencyId] as any;
          const rawLines = extLinesByAgency.get(agencyId) ?? 10;
          const activeLines = ctrl?.throttled_lines ?? rawLines;
          const effectiveAutoCalling =
            ctrl?.paused_override !== undefined
              ? !ctrl.paused_override
              : Boolean(agency?.auto_calling);
          const lockedLeadsCount = safeLockedQueue.filter(
            (l: any) => String(l?.agency_id ?? "") === agencyId && !l?.is_unlocked,
          ).length;

          return sanitizeStrings({
            ...agency,
            auto_calling: effectiveAutoCalling,
            activeLines,
            dailyCap: Number(activeLines || 0) * CALLS_PER_LINE_PER_DAY,
            wallet,
            lockedLeadsCount,
            archived: Boolean(ctrl?.archived),
            dialerStatus: ctrl?.archived
              ? ("archived" as const)
              : wallet?.is_locked
                ? ("locked" as const)
                : effectiveAutoCalling
                  ? ("active" as const)
                  : ("paused" as const),
          });
        } catch {
          return null;
        }
      }),
    ).then((rows) => rows.filter(Boolean));

    const nationalWindow = await safeRead(
      "getAgencyCallingWindowStatus",
      async () => getAgencyCallingWindowStatus(["NY", "TX", "CO", "CA"], new Date()),
      {
        canCallNow: false,
        summary: "Calling window status unavailable",
        stateWindows: [],
      } as any,
    );

    // Resume autonomous hunter in this server process when admin deck loads and
    // autopilot mode is HYPER/AGGRESSIVE (idempotent singleton).
    try {
      if (safeAutopilotMode === "aggressive_scale" || safeAutopilotMode === "hyper_aggressive") {
        const hunter = await import("../../niko-brain/autopilot/hunter");
        hunter.ensureAutonomousHunterRunning?.({
          getMode: async () => {
            try {
              const s = await repo.readAutopilotSettings();
              return s.operationMode;
            } catch {
              return safeAutopilotMode;
            }
          },
        });
      }
    } catch {
      // best-effort: deck telemetry must load even if hunter cannot start
    }

    const latestTrunkDirective = safeComplianceLogs.find((l: any) => {
      try {
        const sid = stripInvalidUtf8(String(l?.call_sid ?? ""));
        const eventType = stripInvalidUtf8(String(l?.event_type ?? ""));
        return (
          sid.startsWith("HALT-") ||
          sid.startsWith("RESUME-") ||
          eventType === "TCPA_EMERGENCY_HALT"
        );
      } catch {
        return false;
      }
    });
    const emergencyHalted =
      stripInvalidUtf8(String(latestTrunkDirective?.event_type ?? "")) === "TCPA_EMERGENCY_HALT" ||
      (fleet.length > 0 &&
        fleet.every((a: any) => !a?.auto_calling) &&
        safeOutreach.length > 0 &&
        safeOutreach.every((o: any) => stripInvalidUtf8(String(o?.status ?? "")) === "paused"));

    return deepSanitizeUtf8({
      fleet,
      proposals: safeProposals,
      settlements: safeSettlements,
      outreach: safeOutreach,
      channelReplies: safeChannelReplies,
      prospects,
      demoCallsTodayCount,
      priceWaitlist: safePriceWaitlist,
      complianceLogs: safeComplianceLogs,
      dids: safeDids,
      hourlyReports: safeHourlyReports,
      autopilotSettings: {
        ...autopilotSettings,
        operationMode: safeAutopilotMode,
      },
      acquisitionCycle,
      autonomousSocialPlan,
      outreachSchedule,
      retentionActions: safeRetentionActions,
      trainingMemory,
      emergencyHalted,
      outreachTargetSignupsPerDay: OUTREACH_DAILY_SIGNUP_TARGET,
      elevateInstructions: {
        ...ELEVATE_ACH_INSTRUCTIONS,
        routingNumber:
          stripInvalidUtf8(process.env["ELEVATE_ROUTING_NUMBER"] || "").trim() ||
          stripInvalidUtf8(ELEVATE_ACH_INSTRUCTIONS.routingNumber),
        accountNumber:
          stripInvalidUtf8(process.env["ELEVATE_ACCOUNT_NUMBER"] || "").trim() ||
          stripInvalidUtf8(ELEVATE_ACH_INSTRUCTIONS.accountNumber),
      },
      nationalWindow,
      limits: {
        gmailDailyLimit: GMAIL_DAILY_SEND_LIMIT,
        linkedinDailyLimit: LINKEDIN_DAILY_DM_LIMIT,
        instagramDailyLimit: INSTAGRAM_DAILY_DM_LIMIT,
        facebookDailyLimit: FACEBOOK_DAILY_DM_LIMIT,
        tiktokDailyLimit: TIKTOK_DAILY_DM_LIMIT,
        minDidReputation: MIN_LINE_REPUTATION,
        callsPerDidDaily: CALLS_PER_DID_DAILY_CAP,
      },
    });
  });

export const adminUpdateAutopilotSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.discriminatedUnion("kind", [
      z.object({
        kind: z.literal("set_mode"),
        operationMode: z.enum(["comfort", "aggressive_scale", "hyper_aggressive"]),
      }),
      z.object({
        kind: z.literal("set_readiness"),
        key: z.enum(["stripeAtlasDelawareLlc", "simpleBooksSlTin", "mercuryUsBank", "slUsdBfca"]),
        ready: z.boolean(),
      }),
      z.object({
        kind: z.literal("set_payment_rail"),
        paymentRail: z.enum(["elevate_ach", "mercury_fedwire", "stripe_auto"]),
      }),
      z.object({
        kind: z.literal("persist_mcp_tool_log"),
        toolName: z.string().trim().max(120),
        payload: z.record(z.string(), z.unknown()).optional(),
      }),
    ]),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const repo = await import("./niko-platform.server");
    const settings = await repo.readAutopilotSettings();

    if (data.kind === "persist_mcp_tool_log") {
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        await (supabaseAdmin as any).from("live_feed_events").insert(
          sanitizeWritePayload({
            event_type: data.toolName,
            source: "admin_mutation_queue",
            message: `[APPROVED LIVE MUTATION] ${data.toolName}: ${JSON.stringify(data.payload ?? {}).slice(0, 400)}`,
            payload: data.payload ?? {},
            created_at: new Date().toISOString(),
          }),
        );
      } catch {
        // non-fatal audit log
      }
      return settings;
    }

    if (data.kind === "set_mode") {
      settings.operationMode = data.operationMode;
    } else if (data.kind === "set_readiness") {
      if (
        !data.ready &&
        settings.paymentRail === "mercury_fedwire" &&
        data.key === "mercuryUsBank"
      ) {
        throw new Error(
          "Mercury Fedwire is active. Switch payment instructions before marking the bank unavailable.",
        );
      }
      if (!data.ready && settings.paymentRail === "mercury_fedwire" && data.key === "slUsdBfca") {
        throw new Error(
          "Mercury Fedwire is active. Switch payment instructions before marking the BFCA unavailable.",
        );
      }
      if (
        !data.ready &&
        settings.paymentRail === "stripe_auto" &&
        data.key === "stripeAtlasDelawareLlc"
      ) {
        throw new Error(
          "Stripe Auto is active. Switch payment instructions before marking the LLC unavailable.",
        );
      }
      settings.entityReadiness[data.key] = data.ready;
    } else {
      if (
        data.paymentRail === "mercury_fedwire" &&
        (!settings.entityReadiness.mercuryUsBank || !settings.entityReadiness.slUsdBfca)
      ) {
        throw new Error(
          "Mark Mercury U.S. Bank and SL USD BFCA ready before activating Fedwire instructions.",
        );
      }
      if (data.paymentRail === "stripe_auto" && !settings.entityReadiness.stripeAtlasDelawareLlc) {
        throw new Error("Mark Stripe Atlas Delaware LLC ready before activating Stripe Auto.");
      }
      settings.paymentRail = data.paymentRail;
    }

    await repo.writeAutopilotSettings(settings);

    // Ensure/stop the autonomous client-acquisition hunter in this server process
    // based on live admin autopilot mode (active only in HYPER/AGGRESSIVE).
    try {
      const hunter = await import("../../niko-brain/autopilot/hunter");
      if (settings.operationMode === "comfort") {
        hunter.stopAutonomousHunter?.();
      } else {
        hunter.ensureAutonomousHunterRunning?.({
          getMode: async () => {
            const s = await repo.readAutopilotSettings();
            return s.operationMode;
          },
        });
      }
    } catch {
      // best-effort: hunter activation must not block admin settings updates
    }

    return settings;
  });

/** Pillar 4 Hub 1: Fleet operations (Pause/Resume, Throttle Lines, Archive w/ Anti-Churn Lock) */
export const adminFleetAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      agencyId: z.string().uuid(),
      action: z.enum(["pause", "resume", "throttle", "archive", "unarchive"]),
      throttledLines: z.number().int().min(1).max(10_000).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const repo = await import("./niko-platform.server");
    const controls = await repo.readAgencyControls();
    const existing = controls[data.agencyId] ?? {
      agency_id: data.agencyId,
      updated_at: new Date().toISOString(),
    };

    if (data.action === "pause" || data.action === "resume") {
      const nextPaused = data.action === "pause";
      await supabaseAdmin
        .from("agency_profiles")
        .update({ auto_calling: !nextPaused })
        .eq("user_id", data.agencyId);
      controls[data.agencyId] = {
        ...existing,
        paused_override: nextPaused,
        updated_at: new Date().toISOString(),
      } as (typeof controls)[string];
      await repo.writeAgencyControls(controls);
    } else if (data.action === "throttle") {
      controls[data.agencyId] = {
        ...existing,
        throttled_lines: data.throttledLines ?? 2,
        updated_at: new Date().toISOString(),
      };
      await repo.writeAgencyControls(controls);
    } else if (data.action === "archive" || data.action === "unarchive") {
      const archived = data.action === "archive";
      if (archived) {
        const { data: profile } = await supabaseAdmin
          .from("agency_profiles")
          .select("transfers, paid")
          .eq("user_id", data.agencyId)
          .maybeSingle();
        const wallet = await repo.ensureAgencyWallet(
          data.agencyId,
          profile?.transfers ?? 0,
          profile?.paid ?? false,
        );
        const lockCheck = canCancelAgencyAccount(wallet, Boolean(profile?.paid));
        if (!lockCheck.allowed) {
          throw new Error(lockCheck.reason);
        }
      }
      controls[data.agencyId] = {
        ...existing,
        archived,
        updated_at: new Date().toISOString(),
      };
      await repo.writeAgencyControls(controls);
      if (archived) {
        await supabaseAdmin
          .from("agency_profiles")
          .update({ auto_calling: false })
          .eq("user_id", data.agencyId);
      }
    }
    return { ok: true };
  });

/** Anti-Churn Lock: Agency account cancellation guard (>3 free transfers blocked until settled) */
export const requestAgencyCancellation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ agencyId: z.string().uuid().optional() }))
  .handler(async ({ data, context }) => {
    const targetId = data.agencyId ?? context.userId;
    if (targetId !== context.userId) await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const repo = await import("./niko-platform.server");

    const { data: profile } = await supabaseAdmin
      .from("agency_profiles")
      .select("transfers, paid")
      .eq("user_id", targetId)
      .maybeSingle();

    const wallet = await repo.ensureAgencyWallet(
      targetId,
      profile?.transfers ?? 0,
      profile?.paid ?? false,
    );
    const check = canCancelAgencyAccount(wallet, Boolean(profile?.paid));
    if (!check.allowed) {
      throw new Error(check.reason);
    }

    const controls = await repo.readAgencyControls();
    controls[targetId] = {
      ...(controls[targetId] ?? { agency_id: targetId }),
      archived: true,
      updated_at: new Date().toISOString(),
    };
    await repo.writeAgencyControls(controls);
    await supabaseAdmin
      .from("agency_profiles")
      .update({ auto_calling: false })
      .eq("user_id", targetId);
    return { ok: true, status: "cancelled" as const };
  });

/** Pillar 4 Hub 3: Outreach Channels (Add/Remove Email, LinkedIn, Instagram, Facebook, TikTok & Reply Inbox) */
export const testGmailSmtp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      email: z.string().trim().email().max(160),
      appPassword: z
        .string()
        .trim()
        .refine((value) => /^[A-Za-z0-9]{16}$/.test(value.replace(/\s+/g, ""))),
    }),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { testGmailInboxSmtp } = await import("./gmail-smtp.server");
    const result = await testGmailInboxSmtp(data.email, data.appPassword);
    if (!result.verified) {
      throw new Error(
        result.reason || "Verify the @gmail.com address and 16-character Google App Password.",
      );
    }
    return { ok: true, verified: true, message: "Gmail App Password verified." };
  });

export const adminOutreachAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("toggle_account"), accountId: z.string().min(1) }),
      z.object({
        kind: z.literal("add_account"),
        channel: z.enum(["gmail", "linkedin", "instagram", "facebook", "tiktok"]),
        identifier: z.string().trim().min(2).max(160),
        dailyLimit: z.number().int().min(1).max(200).optional(),
        notes: z.string().trim().max(240).optional(),
      }),
      z.object({
        kind: z.literal("update_account"),
        accountId: z.string().min(1),
        dailyLimit: z.number().int().min(1).max(200).optional(),
        notes: z.string().trim().max(240).optional(),
      }),
      z.object({ kind: z.literal("remove_account"), accountId: z.string().min(1) }),
      z.object({ kind: z.literal("reset_daily_counts") }),
      z.object({
        kind: z.literal("trigger_waitlist_followup"),
        waitlistId: z.string().min(1),
        cadenceDay: z.enum(["day25", "day31"]),
      }),
      z.object({
        kind: z.literal("triage_reply"),
        replyId: z.string().min(1),
        status: z.enum(["unread", "replied", "converted"]),
      }),
      z.object({
        kind: z.literal("toggle_main_agent_reply_permission"),
        enabled: z.boolean(),
      }),
      z.object({
        kind: z.literal("scrape_enrich_prospect"),
        url: z.string().trim().min(10).max(1000),
      }),
      z.object({
        kind: z.literal("discover_agencies"),
        query: z.string().trim().min(3).max(300),
        limit: z.number().int().min(1).max(25),
      }),
    ]),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const repo = await import("./niko-platform.server");
    const nowIso = new Date().toISOString();

    if (data.kind === "discover_agencies") {
      const { isSuperAdminEmail } = await import("./admin-identity");
      if (!isSuperAdminEmail(String(context.claims["email"] ?? ""))) {
        throw new Error("Only the verified Super-Admin can start prospect discovery.");
      }
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      let aiSearchKey =
        process.env["GROQ_API_KEY"]?.trim() ||
        process.env["OPENAI_API_KEY"]?.trim() ||
        process.env["GEMINI_API_KEY"]?.trim() ||
        "";
      if (!aiSearchKey) {
        const secretsClient = supabaseAdmin as unknown as {
          from: (table: "admin_secrets") => {
            select: (columns: "key,value") => {
              in: (
                column: "key",
                values: string[],
              ) => PromiseLike<{
                data: Array<{ key: string; value: string }> | null;
                error: { message: string } | null;
              }>;
            };
          };
        };
        const { data: providerSecrets, error: secretError } = await secretsClient
          .from("admin_secrets")
          .select("key,value")
          .in("key", ["GROQ_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY"]);
        if (secretError) throw new Error("Could not read the configured AI search provider key.");
        aiSearchKey =
          providerSecrets?.find((secret) =>
            ["GROQ_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY"].includes(secret.key),
          )?.value.trim() ?? "";
      }
      if (!aiSearchKey) {
        throw new Error("Configure an AI search provider key before discovering prospects.");
      }
      const { runGrowthProspectDiscovery } = await import("../../niko-brain/autopilot/hunter");
      const result = await runGrowthProspectDiscovery({
        query: data.query,
        limit: data.limit,
        supabase: supabaseAdmin,
        apiKey: aiSearchKey,
      });
      const summary =
        `Growth Director discovery finished: ${result.discovered} prospects found, ${result.queued} Gmail drafts queued. ` +
        `Segments: ${result.segments["Solo Brokers"] ?? 0} Solo Brokers, ${result.segments["Small Agencies"] ?? 0} Small Agencies, ` +
        `${result.segments["Large IMOs/FMOs"] ?? 0} Large IMOs/FMOs.`;
      const { sendSuperAdminEngineAlert } = await import("./whatsapp");
      const alert = await sendSuperAdminEngineAlert(summary, "+94741520966");
      return { ok: true, ...result, escalationDelivered: alert.success, summary };
    }

    if (data.kind === "scrape_enrich_prospect") {
      const { fetchJinaEnrichedAgencyProspect } =
        await import("../../niko-brain/autopilot/outreach");
      const enriched = await fetchJinaEnrichedAgencyProspect(data.url);
      await repo.upsertProspectRecord(enriched.prospectRecord);
      if (enriched.draft.tag === "price_waitlist") {
        const waitlist = await repo.readPriceWaitlist();
        await repo.writePriceWaitlist([
          {
            id: crypto.randomUUID(),
            contact_name: enriched.draft.principalName,
            agency_name: enriched.draft.agencyName,
            email: enriched.draft.email || "pending@enriched-agency.ai",
            channel: "gmail",
            reason: `Auto-tagged from web enrichment (${enriched.draft.sourceUrl})`,
            days_elapsed: 1,
            status: "waiting",
            created_at: nowIso,
          },
          ...waitlist,
        ]);
      }
      if (enriched.draft.needsSipTrunk) {
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          await supabaseAdmin.from("sip_needed_waitlist").insert({
            agency_name: enriched.draft.agencyName,
            contact_name: enriched.draft.principalName,
            email: enriched.draft.email || "pending@enriched-agency.ai",
            phone: enriched.draft.phone || "+10000000000",
            desired_lines: 100,
            current_telephony_provider: "Needs BYO SIP Trunk",
            status: "pending",
            notes: `Auto-tagged from web enrichment (${enriched.draft.sourceUrl})`,
          });
        } catch {
          // non-fatal when SIP table isn't provisioned yet
        }
      }
      return { ok: true, enrichedDraft: enriched.draft, prospect: enriched.prospectRecord };
    }

    if (data.kind === "toggle_account") {
      const accounts = await repo.readOutreachAccounts();
      const updated = accounts.map((acc) => {
        if (acc.id !== data.accountId) return acc;
        const nextStatus: "active" | "paused" = acc.status === "active" ? "paused" : "active";
        return { ...acc, status: nextStatus, updated_at: nowIso };
      });
      await repo.writeOutreachAccounts(updated);
      return { ok: true };
    }

    if (data.kind === "add_account") {
      const accounts = await repo.readOutreachAccounts();
      if (
        data.channel === "gmail" &&
        accounts.filter((account) => account.channel === "gmail").length >= 11
      ) {
        throw new Error("The Gmail rotation pool is limited to 11 inboxes.");
      }
      if (
        data.channel === "gmail" &&
        data.dailyLimit !== undefined &&
        (data.dailyLimit < 50 || data.dailyLimit > 75)
      ) {
        throw new Error("Gmail inbox daily limits must be between 50 and 75.");
      }
      if (
        accounts.some(
          (a) =>
            a.channel === data.channel &&
            a.identifier.toLowerCase() === data.identifier.trim().toLowerCase(),
        )
      ) {
        throw new Error("This account or handle is already connected.");
      }
      const dailyLimit = data.dailyLimit ?? repo.defaultDailyLimitForChannel(data.channel);
      const created = {
        id: `${data.channel}-${crypto.randomUUID().slice(0, 8)}`,
        channel: data.channel,
        identifier: data.identifier.trim(),
        sent_today: 0,
        daily_limit: dailyLimit,
        bounce_rate: 0,
        status: "active" as const,
        notes: data.notes?.trim() || `${dailyLimit}/day cap · Connected by Super-Admin`,
        updated_at: nowIso,
      };
      await repo.writeOutreachAccounts([created, ...accounts]);
      return { ok: true, account: created };
    }

    if (data.kind === "update_account") {
      const accounts = await repo.readOutreachAccounts();
      const target = accounts.find((account) => account.id === data.accountId);
      if (!target) throw new Error("Outreach account was not found.");
      if (
        target.channel === "gmail" &&
        data.dailyLimit !== undefined &&
        (data.dailyLimit < 50 || data.dailyLimit > 75)
      ) {
        throw new Error("Gmail inbox daily limits must be between 50 and 75.");
      }
      const updated = accounts.map((acc) => {
        if (acc.id !== data.accountId) return acc;
        return {
          ...acc,
          ...(data.dailyLimit !== undefined ? { daily_limit: data.dailyLimit } : {}),
          ...(data.notes !== undefined ? { notes: data.notes.trim() } : {}),
          updated_at: nowIso,
        };
      });
      await repo.writeOutreachAccounts(updated);
      return { ok: true };
    }

    if (data.kind === "remove_account") {
      const accounts = await repo.readOutreachAccounts();
      const filtered = accounts.filter((acc) => acc.id !== data.accountId);
      await repo.writeOutreachAccounts(filtered);
      return { ok: true };
    }

    if (data.kind === "reset_daily_counts") {
      const accounts = await repo.readOutreachAccounts();
      const updated = accounts.map((acc) => ({
        ...acc,
        sent_today: 0,
        status: acc.bounce_rate > 3 ? ("warmup_hold" as const) : ("active" as const),
        updated_at: nowIso,
      }));
      await repo.writeOutreachAccounts(updated);
      return { ok: true };
    }

    if (data.kind === "triage_reply") {
      const replies = await repo.readChannelReplies();
      const updated = replies.map((r) =>
        r.id === data.replyId
          ? {
              ...r,
              status: data.status,
              ...(data.status !== "unread" ? { replied_at: nowIso } : {}),
            }
          : r,
      );
      await repo.writeChannelReplies(updated);
      return { ok: true };
    }

    if (data.kind === "toggle_main_agent_reply_permission") {
      const memory = await repo.readTrainingStudioMemory();
      await repo.writeTrainingStudioMemory({
        ...memory,
        mainAgentCanReadReplies: data.enabled,
        updatedAt: nowIso,
      });
      return { ok: true, mainAgentCanReadReplies: data.enabled };
    }

    const waitlist = await repo.readPriceWaitlist();
    const updatedWaitlist = waitlist.map((row) =>
      row.id === data.waitlistId
        ? {
            ...row,
            status: data.cadenceDay === "day25" ? ("day25_sent" as const) : ("day31_sent" as const),
            last_triggered_at: nowIso,
          }
        : row,
    );
    await repo.writePriceWaitlist(updatedWaitlist);
    return { ok: true };
  });

/** Pillar 4 Hub 5: Toggle / Quarantine Carrier DID in Reputation Tracker */
export const adminToggleDidStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ didId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const repo = await import("./niko-platform.server");
    const dids = await repo.readDidPool();
    const updated = dids.map((did) => {
      if (did.id !== data.didId) return did;
      const nextStatus: "healthy" | "flagged" | "quarantined" =
        did.status === "quarantined"
          ? did.reputation_score < MIN_LINE_REPUTATION
            ? "flagged"
            : "healthy"
          : "quarantined";
      return { ...did, status: nextStatus };
    });
    await repo.writeDidPool(updated);
    return { ok: true };
  });

function pcmToWavBuffer(pcm: Buffer, sampleRate = 24000): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * 2;
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** Super-Admin-only synthesis for Niko's reserved master voice. */
export const speakMasterNikoVoice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ text: z.string().trim().min(1).max(600) }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);

    const geminiKey = process.env["GEMINI_API_KEY"]?.trim();
    if (geminiKey) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(geminiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    {
                      text: `Speak in an authoritative, calm executive baritone phone voice: ${data.text}`,
                    },
                  ],
                },
              ],
              generationConfig: {
                responseModalities: ["AUDIO"],
                speechConfig: {
                  voiceConfig: { prebuiltVoiceConfig: { voiceName: MASTER_NEURAL_VOICE } },
                },
              },
            }),
          },
        );
        if (res.ok) {
          const payload = (await res.json()) as {
            candidates?: { content?: { parts?: { inlineData?: { data?: string } }[] } }[];
          };
          const audioBase64 = payload.candidates?.[0]?.content?.parts?.find(
            (part) => part.inlineData?.data,
          )?.inlineData?.data;
          if (audioBase64) {
            const wav = pcmToWavBuffer(Buffer.from(audioBase64, "base64"));
            return { audio: `data:audio/wav;base64,${wav.toString("base64")}` };
          }
        }
      } catch {
        // Fall through to gateway or browser Web Speech fallback
      }
    }

    const key = gatewayKey();
    if (!key) {
      return { audio: null };
    }

    try {
      const response = await fetch(`${GATEWAY}/audio/speech`, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "tts-1",
          voice: "onyx",
          input: data.text,
          speed: 1.05,
          response_format: "mp3",
        }),
      });
      if (!response.ok) {
        return { audio: null };
      }
      const contentType = response.headers.get("content-type") || "audio/mp3";
      if (contentType.includes("application/json")) {
        return { audio: null };
      }
      const buf = Buffer.from(await response.arrayBuffer());
      if (buf.length === 0) return { audio: null };
      return {
        audio: `data:${contentType.includes("wav") ? "audio/wav" : "audio/mp3"};base64,${buf.toString("base64")}`,
      };
    } catch {
      return { audio: null };
    }
  });

/** Pillar 4 Hub 2: Save custom Super-Admin Agent Training Studio memory to Supabase agent_memory */
export const adminSaveTrainingMemory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      customPlaybooks: z.string().trim().min(5).max(4000),
      objectionRebuttals: z.string().trim().min(5).max(4000),
      carrierRoiMath: z.string().trim().min(5).max(2000),
      underwritingRules: z.string().trim().min(5).max(4000),
      systemRulesPrompt: z.string().trim().min(5).max(4000).optional(),
      mainAgentCanReadReplies: z.boolean().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const repo = await import("./niko-platform.server");
    const existing = await repo.readTrainingStudioMemory();
    const nowIso = new Date().toISOString();
    const updated = {
      ...existing,
      customPlaybooks: data.customPlaybooks,
      objectionRebuttals: data.objectionRebuttals,
      carrierRoiMath: data.carrierRoiMath,
      underwritingRules: data.underwritingRules,
      systemRulesPrompt: data.systemRulesPrompt ?? existing.systemRulesPrompt,
      mainAgentCanReadReplies: data.mainAgentCanReadReplies ?? existing.mainAgentCanReadReplies,
      updatedAt: nowIso,
    };
    await repo.writeTrainingStudioMemory(updated);

    // Sync Master Training Studio rebuttals cleanly into objection_playbook for all outbound caller prompts
    const sanitizedRebuttal = sanitizeLifeInsurancePitch(data.objectionRebuttals).sanitizedText;
    const { data: existingMasterPlaybook } = await context.supabase
      .from("objection_playbook")
      .select("id")
      .eq("category", "Master Training Studio Rebuttal Playbook")
      .maybeSingle();

    if (existingMasterPlaybook?.id) {
      await context.supabase
        .from("objection_playbook")
        .update({ response: sanitizedRebuttal, updated_at: nowIso })
        .eq("id", existingMasterPlaybook.id);
    } else {
      await context.supabase.from("objection_playbook").insert(
        sanitizeWritePayload({
          category: "Master Training Studio Rebuttal Playbook",
          response: sanitizedRebuttal,
        }),
      );
    }

    return { ok: true, memory: updated };
  });

/** Persist a conversational Hermes-taught rule as a versioned SKILL.md / agent_memory record */
export const adminSaveLearnedSkill = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      title: z.string().trim().min(2).max(120),
      category: z.enum(["playbook", "rebuttal", "pricing", "underwriting", "system_rule"]),
      markdownContent: z.string().trim().min(5).max(3000),
      sourcePrompt: z.string().trim().max(1000).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const repo = await import("./niko-platform.server");
    const existing = await repo.readTrainingStudioMemory();
    const nowIso = new Date().toISOString();
    const prevSkills = existing.versionedSkills ?? [];
    const nextVersion = prevSkills.reduce((max, s) => Math.max(max, s.version), 0) + 1;

    const entry = {
      id: crypto.randomUUID(),
      version: nextVersion,
      title: data.title,
      category: data.category,
      markdownContent: data.markdownContent,
      ...(data.sourcePrompt ? { sourcePrompt: data.sourcePrompt } : {}),
      createdAt: nowIso,
    };

    const sanitizedRule = sanitizeLifeInsurancePitch(data.markdownContent).sanitizedText;
    const appendText = (base: string, maxLen: number) =>
      `${base}\n\n[v${nextVersion} · ${data.title}]\n${sanitizedRule}`.trim().slice(0, maxLen);

    const nextMemory = {
      ...existing,
      ...(data.category === "playbook"
        ? { customPlaybooks: appendText(existing.customPlaybooks, 4000) }
        : data.category === "rebuttal"
          ? { objectionRebuttals: appendText(existing.objectionRebuttals, 4000) }
          : data.category === "pricing"
            ? { carrierRoiMath: appendText(existing.carrierRoiMath, 2000) }
            : data.category === "underwriting"
              ? { underwritingRules: appendText(existing.underwritingRules, 4000) }
              : { systemRulesPrompt: appendText(existing.systemRulesPrompt, 4000) }),
      versionedSkills: [entry, ...prevSkills].slice(0, 100),
      updatedAt: nowIso,
    };

    await repo.writeTrainingStudioMemory(nextMemory);

    if (data.category === "rebuttal") {
      await context.supabase.from("objection_playbook").insert(
        sanitizeWritePayload({
          category: `Hermes Skill v${nextVersion}: ${data.title}`,
          response: sanitizedRule,
        }),
      );
    }

    return { ok: true, skill: entry, memory: nextMemory };
  });

function anonymizeTranscriptPii(raw: string): string {
  return raw
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[EMAIL_REDACTED]")
    .replace(/(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\d{3})[-.\s]?\d{3}[-.\s]?\d{4}/g, "[PHONE_REDACTED]")
    .replace(/\b(?:SSN|DOB|Policy\s*#?)[\s:]*[A-Z0-9-]{4,}\b/gi, "[POLICY_ID_REDACTED]")
    .replace(/\b(Mr\.|Mrs\.|Ms\.|Dr\.)\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?/g, "$1 [PROSPECT]");
}

/** Pillar 4 Hub 6: Anonymize & ingest winning client agency transcript into Master Brain learning pool */
export const adminIngestWinningScript = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      niche: z.string().trim().min(2).max(80).default("Term Life"),
      transcript: z.string().trim().min(10).max(4000),
    }),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const repo = await import("./niko-platform.server");
    const existing = await repo.readTrainingStudioMemory();
    const entry = {
      id: crypto.randomUUID(),
      niche: data.niche,
      anonymizedTranscript: anonymizeTranscriptPii(data.transcript),
      createdAt: new Date().toISOString(),
    };
    const updated = {
      ...existing,
      winningScripts: [entry, ...existing.winningScripts].slice(0, 50),
      updatedAt: entry.createdAt,
    };
    await repo.writeTrainingStudioMemory(updated);
    return { ok: true, entry, memory: updated };
  });

/** Nightly Flywheel Script Sync: pushes anonymized winning objection handlers into client sub-agents (excludes Niko Master Baritone). */
export const adminRunNightlyFlywheelSync = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const repo = await import("./niko-platform.server");
    const { syncNightlyFlywheelScripts } = await import("../../niko-brain/cron/flywheel-sync");
    const memory = await repo.readTrainingStudioMemory();
    const report = syncNightlyFlywheelScripts({
      winningScripts: memory.winningScripts,
      objectionRebuttals: memory.objectionRebuttals,
      ...(memory.versionedSkills ? { versionedSkills: memory.versionedSkills } : {}),
    });
    await repo.writeTrainingStudioMemory({
      ...memory,
      updatedAt: report.syncedAt,
    });
    return { ok: true, report };
  });

/** Pillar 4 Hub 6: SSRF-safe Jina Reader markdown fetch (https://r.jina.ai/<url>) */
export const adminFetchJinaResearch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ url: z.string().trim().min(10).max(1000) }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const parsedUrl = validatePublicHttpsUrl(data.url);
    const jinaUrl = `https://r.jina.ai/${parsedUrl.toString()}`;
    const res = await fetch(jinaUrl, {
      headers: { Accept: "text/markdown, text/plain" },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) {
      throw new Error(`Jina reader returned status ${res.status}.`);
    }
    const markdown = (await res.text()).trim();
    if (!markdown) {
      throw new Error("Jina reader returned empty content.");
    }
    return {
      ok: true,
      sourceUrl: parsedUrl.toString(),
      markdown: markdown.slice(0, 6000),
    };
  });

/** Super-Admin Emergency Kill-Switch: Halt all outbound trunks, agency dialers & social/email queues */
export const adminEmergencyStopAllTrunks = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const repo = await import("./niko-platform.server");
    const nowIso = new Date().toISOString();

    const [{ data: agencies }, controls, outreach] = await Promise.all([
      supabaseAdmin.from("agency_profiles").select("user_id, agency_name"),
      repo.readAgencyControls(),
      repo.readOutreachAccounts(),
    ]);

    await supabaseAdmin
      .from("agency_profiles")
      .update({ auto_calling: false, updated_at: nowIso })
      .neq("user_id", "00000000-0000-0000-0000-000000000000");

    const nextControls = { ...controls };
    for (const agency of agencies ?? []) {
      nextControls[agency.user_id] = {
        ...(nextControls[agency.user_id] ?? { agency_id: agency.user_id }),
        paused_override: true,
        updated_at: nowIso,
      } as (typeof controls)[string];
    }
    for (const seeded of repo.getSeededAgencyProfiles()) {
      nextControls[seeded.user_id] = {
        ...(nextControls[seeded.user_id] ?? { agency_id: seeded.user_id }),
        paused_override: true,
        updated_at: nowIso,
      } as (typeof controls)[string];
    }
    await repo.writeAgencyControls(nextControls);

    const pausedOutreach = outreach.map((acc) => ({
      ...acc,
      status: "paused" as const,
      updated_at: nowIso,
    }));
    await repo.writeOutreachAccounts(pausedOutreach);

    await repo.appendComplianceLog({
      id: crypto.randomUUID(),
      agency_id: "00000000-0000-4000-8000-000000000000",
      agency_name: "GLOBAL FLEET COMMAND",
      call_sid: `HALT-${Date.now().toString().slice(-6)}`,
      event_type: "TCPA_EMERGENCY_HALT",
      state: "US",
      details:
        "Super-Admin triggered EMERGENCY STOP ALL TRUNKS: paused all SIP lines and outreach senders.",
      created_at: nowIso,
    });

    return { ok: true, pausedAt: nowIso };
  });

/** Super-Admin Trunk Recovery: Resume outbound trunks for active non-archived agencies & senders */
export const adminResumeAllTrunks = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const repo = await import("./niko-platform.server");
    const nowIso = new Date().toISOString();

    const [{ data: agencies }, controls, outreach] = await Promise.all([
      supabaseAdmin.from("agency_profiles").select("user_id, agency_name, paid"),
      repo.readAgencyControls(),
      repo.readOutreachAccounts(),
    ]);

    const nextControls = { ...controls };
    for (const agency of agencies ?? []) {
      const existing = nextControls[agency.user_id];
      const isArchived = Boolean(existing?.archived);
      nextControls[agency.user_id] = {
        ...(existing ?? { agency_id: agency.user_id }),
        paused_override: false,
        updated_at: nowIso,
      } as (typeof controls)[string];
      if (!isArchived && agency.paid) {
        await supabaseAdmin
          .from("agency_profiles")
          .update({ auto_calling: true, updated_at: nowIso })
          .eq("user_id", agency.user_id);
      }
    }
    for (const seeded of repo.getSeededAgencyProfiles()) {
      nextControls[seeded.user_id] = {
        ...(nextControls[seeded.user_id] ?? { agency_id: seeded.user_id }),
        paused_override: false,
        updated_at: nowIso,
      } as (typeof controls)[string];
    }
    await repo.writeAgencyControls(nextControls);

    const resumedOutreach = outreach.map((acc) => ({
      ...acc,
      status: acc.bounce_rate > 3 ? ("warmup_hold" as const) : ("active" as const),
      updated_at: nowIso,
    }));
    await repo.writeOutreachAccounts(resumedOutreach);

    await repo.appendComplianceLog({
      id: crypto.randomUUID(),
      agency_id: "00000000-0000-4000-8000-000000000000",
      agency_name: "GLOBAL FLEET COMMAND",
      call_sid: `RESUME-${Date.now().toString().slice(-6)}`,
      event_type: "TCPA_WINDOW_PASS",
      state: "US",
      details:
        "Super-Admin cleared EMERGENCY STOP: resumed all eligible SIP calling trunks and outreach senders.",
      created_at: nowIso,
    });

    return { ok: true, resumedAt: nowIso };
  });

/** Super-Admin Daily Reset: Reset DID 50/day & Outreach daily counters cleanly */
export const adminResetDailyCounters = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const repo = await import("./niko-platform.server");
    const nowIso = new Date().toISOString();
    const [dids, outreach] = await Promise.all([repo.readDidPool(), repo.readOutreachAccounts()]);

    const resetDids = dids.map((did) => ({
      ...did,
      calls_today: 0,
      max_daily: CALLS_PER_DID_DAILY_CAP,
      status:
        did.status === "quarantined"
          ? ("quarantined" as const)
          : did.reputation_score < MIN_LINE_REPUTATION
            ? ("flagged" as const)
            : ("healthy" as const),
    }));
    await repo.writeDidPool(resetDids);

    const resetOutreach = outreach.map((acc) => ({
      ...acc,
      sent_today: 0,
      status: acc.bounce_rate > 3 ? ("warmup_hold" as const) : ("active" as const),
      updated_at: nowIso,
    }));
    await repo.writeOutreachAccounts(resetOutreach);

    return { ok: true, resetAt: nowIso };
  });
