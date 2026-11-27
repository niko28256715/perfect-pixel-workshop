import { decryptGmailPassword, sendGmailPoolEmail } from "./gmail-smtp.server";
import { createHash } from "node:crypto";

export type PendingSetupPayment = {
  event_id: string;
  agency_id: string;
  amount_cents: number;
  payment_type: "setup";
  provider: "lemonsqueezy" | "elevate";
  status: "pending_approval" | "approved";
  created_at: string;
  receipt_email_status?: string;
  activation_email_status?: string;
};

export function pendingSetupPaymentKey(agencyId: string, eventId: string): string {
  const digest = createHash("sha256").update(eventId).digest("hex");
  return `niko_pending_setup_payment_${agencyId}_${digest}`;
}

export async function recordPendingSetupPayment(
  payment: Omit<PendingSetupPayment, "status" | "created_at">,
): Promise<{ key: string; duplicate: boolean }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const key = pendingSetupPaymentKey(payment.agency_id, payment.event_id);
  const { error } = await supabaseAdmin.from("app_settings").insert({
    key,
    value: {
      ...payment,
      status: "pending_approval",
      created_at: new Date().toISOString(),
    },
    updated_at: new Date().toISOString(),
  });
  if (error?.code === "23505") return { key, duplicate: true };
  if (error) throw new Error("Could not save the pending setup payment for admin approval.");
  return { key, duplicate: false };
}

type SetupEmail = {
  agencyId: string;
  subject: string;
  text: string;
  html: string;
};

export async function sendSetupLifecycleEmail({
  agencyId,
  subject,
  text,
  html,
}: SetupEmail): Promise<void> {
  const encryptionKey = process.env["GMAIL_POOL_ENCRYPTION_KEY"]?.trim();
  if (!encryptionKey) throw new Error("Gmail pool encryption is not configured.");

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const [{ data: userResult, error: userError }, { data: inboxes, error: inboxError }] =
    await Promise.all([
      supabaseAdmin.auth.admin.getUserById(agencyId),
      supabaseAdmin
        .from("gmail_rotation_inboxes")
        .select(
          "id,email,daily_limit,sent_today,count_date,status,smtp_status,bounce_rate,password_ciphertext",
        )
        .eq("status", "active")
        .eq("smtp_status", "passed")
        .lte("bounce_rate", 3)
        .order("id", { ascending: true }),
    ]);
  if (userError) throw new Error("Could not resolve the agency email address.");
  if (inboxError) throw new Error("Could not load a transactional Gmail sender.");
  const recipient = userResult.user.email?.trim().toLowerCase();
  if (!recipient) throw new Error("The agency account has no email address.");

  const today = new Date().toISOString().slice(0, 10);
  let sender: { id: string; email: string; password: string; sentToday: number } | undefined;
  for (const inbox of inboxes ?? []) {
    if (!inbox.password_ciphertext) continue;
    const sentToday = inbox.count_date === today ? inbox.sent_today : 0;
    if (sentToday >= inbox.daily_limit) continue;
    const { data: reserved, error: reserveError } = await supabaseAdmin
      .from("gmail_rotation_inboxes")
      .update({
        count_date: today,
        sent_today: sentToday + 1,
        updated_at: new Date().toISOString(),
      })
      .eq("id", inbox.id)
      .eq("count_date", inbox.count_date)
      .eq("sent_today", inbox.sent_today)
      .select("id")
      .maybeSingle();
    if (reserveError) throw new Error("Could not reserve a transactional Gmail send slot.");
    if (reserved) {
      sender = {
        id: inbox.id,
        email: inbox.email,
        password: await decryptGmailPassword(inbox.password_ciphertext, encryptionKey),
        sentToday: sentToday + 1,
      };
      break;
    }
  }
  if (!sender) throw new Error("No active, tested Gmail sender has transactional capacity.");

  try {
    await sendGmailPoolEmail({
      from: sender.email,
      password: sender.password,
      to: recipient,
      subject,
      text,
      html,
    });
  } catch (error) {
    await supabaseAdmin
      .from("gmail_rotation_inboxes")
      .update({ sent_today: Math.max(0, sender.sentToday - 1) })
      .eq("id", sender.id)
      .eq("count_date", today)
      .eq("sent_today", sender.sentToday);
    throw error;
  }
}
