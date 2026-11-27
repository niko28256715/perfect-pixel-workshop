import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isSuperAdminEmail } from "./admin-identity";
import { validateGmailDailyLimit, type GmailInboxView } from "./gmail-pool";

const schema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("save"),
    id: z.string().optional(),
    email: z.string().trim().email().max(160),
    password: z
      .string()
      .transform((value) => value.replace(/\s/g, ""))
      .refine(
        (value) => !value || /^[a-zA-Z0-9]{16}$/.test(value),
        "Use a 16-character Google App Password.",
      ),
    dailyLimit: z.number().int().min(50).max(75),
  }),
  z.object({ kind: z.literal("test"), id: z.string().min(1) }),
  z.object({ kind: z.literal("toggle"), id: z.string().min(1) }),
  z.object({ kind: z.literal("remove"), id: z.string().min(1) }),
]);

const adminMiddleware = requireSupabaseAuth;

export const getGmailPool = createServerFn({ method: "GET" })
  .middleware([adminMiddleware])
  .handler(async ({ context }): Promise<GmailInboxView[]> => {
    const { data: allowed, error: roleError } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (roleError || !allowed || !isSuperAdminEmail(String(context.claims["email"] ?? "")))
      throw new Error("Admin access required.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("gmail_rotation_inboxes")
      .select(
        "id,email,daily_limit,sent_today,count_date,status,smtp_status,tested_at,password_ciphertext",
      )
      .order("id");
    if (error) throw new Error("Could not load the Gmail pool.");
    const today = new Date().toISOString().slice(0, 10);
    return (data ?? []).map((inbox) => ({
      id: inbox.id,
      email: inbox.email,
      dailyLimit: inbox.daily_limit,
      sentToday: inbox.count_date === today ? inbox.sent_today : 0,
      status: inbox.status as GmailInboxView["status"],
      smtpStatus: inbox.smtp_status as GmailInboxView["smtpStatus"],
      hasPassword: Boolean(inbox.password_ciphertext),
      testedAt: inbox.tested_at,
    }));
  });

export const manageGmailInbox = createServerFn({ method: "POST" })
  .middleware([adminMiddleware])
  .inputValidator((data: unknown) => schema.parse(data))
  .handler(async ({ data, context }) => {
    const { data: allowed, error: roleError } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (roleError || !allowed || !isSuperAdminEmail(String(context.claims["email"] ?? "")))
      throw new Error("Admin access required.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const now = new Date().toISOString();
    const encryptionKey = process.env["GMAIL_POOL_ENCRYPTION_KEY"];
    if (data.kind === "save") {
      validateGmailDailyLimit(data.dailyLimit);
      const existing = data.id
        ? await supabaseAdmin
            .from("gmail_rotation_inboxes")
            .select("id,email,password_ciphertext,status,smtp_status")
            .eq("id", data.id)
            .single()
        : null;
      if (existing?.error) throw new Error("Inbox not found.");
      if (!data.password && !existing?.data?.password_ciphertext)
        throw new Error("Enter a Google App Password for this inbox.");
      if (!encryptionKey) throw new Error("Secure Gmail storage is not available yet.");
      const { encryptGmailPassword } = await import("./gmail-smtp.server");
      const changed = Boolean(data.password) || existing?.data?.email !== data.email.toLowerCase();
      const payload = {
        email: data.email.toLowerCase(),
        daily_limit: data.dailyLimit,
        updated_at: now,
        ...(data.password
          ? { password_ciphertext: await encryptGmailPassword(data.password, encryptionKey) }
          : {}),
        ...(changed ? { smtp_status: "untested", status: "paused", tested_at: null } : {}),
      };
      const result = data.id
        ? await supabaseAdmin.from("gmail_rotation_inboxes").update(payload).eq("id", data.id)
        : await supabaseAdmin
            .from("gmail_rotation_inboxes")
            .insert({ ...payload, id: `gmail-${crypto.randomUUID()}` });
      if (result.error)
        throw new Error(
          result.error.code === "23505"
            ? "This inbox is already in the pool."
            : result.error.message.includes("11 inboxes")
              ? "The Gmail pool is limited to 11 inboxes."
              : "Could not save the inbox.",
        );
      return { ok: true, message: "Inbox saved. Test SMTP before activating it." };
    }
    const { data: inbox, error } = await supabaseAdmin
      .from("gmail_rotation_inboxes")
      .select("*")
      .eq("id", data.id)
      .single();
    if (error || !inbox) throw new Error("Inbox not found.");
    if (data.kind === "remove") {
      const { error: removeError } = await supabaseAdmin
        .from("gmail_rotation_inboxes")
        .delete()
        .eq("id", inbox.id);
      if (removeError) throw new Error("Could not remove the inbox.");
      return { ok: true, message: "Inbox removed." };
    }
    if (data.kind === "toggle") {
      if (
        inbox.status !== "active" &&
        (!inbox.password_ciphertext || inbox.smtp_status !== "passed" || inbox.bounce_rate > 3)
      )
        throw new Error(
          "Pass SMTP testing and resolve any delivery hold before activating this inbox.",
        );
      const { error: toggleError } = await supabaseAdmin
        .from("gmail_rotation_inboxes")
        .update({ status: inbox.status === "active" ? "paused" : "active", updated_at: now })
        .eq("id", inbox.id);
      if (toggleError) throw new Error("Could not update inbox status.");
      return { ok: true, message: inbox.status === "active" ? "Inbox paused." : "Inbox active." };
    }
    if (!inbox.password_ciphertext || !encryptionKey)
      throw new Error("Save an App Password before testing SMTP.");
    const { decryptGmailPassword, testGmailInboxSmtp: verifyGmailInbox } =
      await import("./gmail-smtp.server");
    const check = await verifyGmailInbox(
      inbox.email,
      await decryptGmailPassword(inbox.password_ciphertext, encryptionKey),
    );
    const nextStatus = check.verified ? "active" : "paused";
    const { error: testError } = await supabaseAdmin
      .from("gmail_rotation_inboxes")
      .update({
        smtp_status: check.verified ? "passed" : "failed",
        status: nextStatus,
        tested_at: now,
        updated_at: now,
      })
      .eq("id", inbox.id);
    if (testError) throw new Error("Could not save the SMTP test result.");
    return {
      ok: check.verified,
      verified: check.verified,
      status: nextStatus,
      message: check.verified
        ? "Gmail App Password verified. Inbox marked Active."
        : check.reason ||
          "Check the @gmail.com address and 16-character App Password; the inbox remains paused.",
    };
  });

export const testGmailInboxSmtp = createServerFn({ method: "POST" })
  .middleware([adminMiddleware])
  .inputValidator((data: unknown) => z.object({ id: z.string().min(1) }).parse(data))
  .handler(async ({ data, context }) => {
    const { data: allowed, error: roleError } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (roleError || !allowed || !isSuperAdminEmail(String(context.claims["email"] ?? ""))) {
      throw new Error("Admin access required.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const encryptionKey = process.env["GMAIL_POOL_ENCRYPTION_KEY"];
    const { data: inbox, error } = await supabaseAdmin
      .from("gmail_rotation_inboxes")
      .select("*")
      .eq("id", data.id)
      .single();
    if (error || !inbox) throw new Error("Inbox not found.");
    if (!inbox.password_ciphertext || !encryptionKey) {
      throw new Error("Save an App Password before testing SMTP.");
    }
    const { decryptGmailPassword, testGmailInboxSmtp: verifyGmailInbox } =
      await import("./gmail-smtp.server");
    const check = await verifyGmailInbox(
      inbox.email,
      await decryptGmailPassword(inbox.password_ciphertext, encryptionKey),
    );
    const now = new Date().toISOString();
    const nextStatus = check.verified ? "active" : "paused";
    const { error: testError } = await supabaseAdmin
      .from("gmail_rotation_inboxes")
      .update({
        smtp_status: check.verified ? "passed" : "failed",
        status: nextStatus,
        tested_at: now,
        updated_at: now,
      })
      .eq("id", inbox.id);
    if (testError) throw new Error("Could not save the SMTP test result.");
    return {
      ok: check.verified,
      verified: check.verified,
      status: nextStatus,
      message: check.verified
        ? "Gmail App Password verified. Inbox marked Active."
        : check.reason ||
          "Check the @gmail.com address and 16-character App Password; the inbox remains paused.",
    };
  });
