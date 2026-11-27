import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isSuperAdminEmail } from "./admin-identity";
import {
  createEmailUnsubscribeToken,
  decryptGmailPassword,
  emailSuppressionKey,
  getEmailUnsubscribeSigningSecret,
  sendGmailPoolEmail,
} from "./gmail-smtp.server";
import { sendSuperAdminEngineAlert } from "./whatsapp";

const inputSchema = z.object({
  recipient: z.string().trim().email().max(254),
});

export const sendGrowthDirectorEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => inputSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { data: isAdmin, error: roleError } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    const email = String(context.claims["email"] ?? "");
    if (roleError || isAdmin !== true || !isSuperAdminEmail(email)) {
      throw new Error("Only the verified Super-Admin can dispatch Growth Director email.");
    }

    const encryptionKey = process.env["GMAIL_POOL_ENCRYPTION_KEY"]?.trim();
    if (!encryptionKey) throw new Error("Gmail pool encryption is not configured.");
    const unsubscribeSecret = await getEmailUnsubscribeSigningSecret();

    const recipient = data.recipient.toLowerCase();
    const token = createEmailUnsubscribeToken(recipient, unsubscribeSecret);
    const siteUrl = (process.env["PUBLIC_SITE_URL"] || "https://niko-insurance.ai").replace(
      /\/+$/,
      "",
    );
    const unsubscribeUrl = new URL("/api/public/email-unsubscribe", siteUrl);
    if (unsubscribeUrl.protocol !== "https:") {
      throw new Error("The public site URL must use HTTPS before email can be sent.");
    }
    unsubscribeUrl.searchParams.set("email", recipient);
    unsubscribeUrl.searchParams.set("token", token);
    const unsubscribeMailto = "mailto:unsubscribe@niko-winback.ai?subject=Unsubscribe";

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: suppressed, error: suppressionError } = await supabaseAdmin
      .from("app_settings")
      .select("key")
      .eq("key", emailSuppressionKey(recipient))
      .maybeSingle();
    if (suppressionError)
      throw new Error("Could not verify the email suppression list; no email was sent.");
    if (suppressed)
      throw new Error("This address has opted out and is suppressed; no email was sent.");

    const { data: inboxes, error: inboxError } = await supabaseAdmin
      .from("gmail_rotation_inboxes")
      .select(
        "id,email,daily_limit,sent_today,count_date,status,smtp_status,bounce_rate,password_ciphertext",
      )
      .order("id", { ascending: true });
    if (inboxError) throw new Error("Could not load saved Gmail accounts.");
    const savedInboxes = inboxes ?? [];
    const firstSavedInbox = savedInboxes[0];
    if (!firstSavedInbox) {
      throw new Error(
        "No Gmail account is saved. Add an inbox in Gmail Rotation Pool before sending.",
      );
    }
    if (firstSavedInbox.status !== "active") {
      throw new Error(
        `First saved Gmail account ${firstSavedInbox.email} is paused; unpause it in Gmail Rotation Pool before sending.`,
      );
    }
    if (firstSavedInbox.smtp_status !== "passed" || firstSavedInbox.bounce_rate > 3) {
      throw new Error(
        `First saved Gmail account ${firstSavedInbox.email} must pass SMTP testing and have a bounce rate at or below 3% before sending.`,
      );
    }
    if (!firstSavedInbox.password_ciphertext) {
      throw new Error(
        `First saved Gmail account ${firstSavedInbox.email} has no saved App Password. Update its credentials in Gmail Rotation Pool before sending.`,
      );
    }

    const today = new Date().toISOString().slice(0, 10);
    let reservation:
      { id: string; email: string; password_ciphertext: string; reservedCount: number } | undefined;
    for (const inbox of savedInboxes) {
      if (inbox.status !== "active" || inbox.smtp_status !== "passed" || inbox.bounce_rate > 3) {
        continue;
      }
      if (!inbox.password_ciphertext) continue;
      const currentCount = inbox.count_date === today ? inbox.sent_today : 0;
      if (currentCount >= inbox.daily_limit) continue;
      const { data: reserved, error: reserveError } = await supabaseAdmin
        .from("gmail_rotation_inboxes")
        .update({
          count_date: today,
          sent_today: currentCount + 1,
          updated_at: new Date().toISOString(),
        })
        .eq("id", inbox.id)
        .eq("count_date", inbox.count_date)
        .eq("sent_today", inbox.sent_today)
        .select("id")
        .maybeSingle();
      if (reserveError) throw new Error("Could not reserve a Gmail pool daily send slot.");
      if (reserved) {
        reservation = {
          id: inbox.id,
          email: inbox.email,
          password_ciphertext: inbox.password_ciphertext,
          reservedCount: currentCount + 1,
        };
        break;
      }
    }
    if (!reservation) {
      throw new Error("No active, tested Gmail inbox has daily capacity; no email was sent.");
    }

    const text = [
      "Hello,",
      "",
      "I’m reaching out from Niko Technologies LLC. We offer a voice AI platform for U.S. insurance agencies to review aged-lead follow-up workflows and route interested people to their licensed team.",
      "",
      "Would a brief overview be useful?",
      "",
      "Niko Growth & Outreach Director",
      "Niko Technologies LLC",
      "1111B S Governors Ave STE 2026",
      "Dover, DE 19904, USA",
      "",
      `To stop future commercial email, unsubscribe here: ${unsubscribeUrl.toString()}`,
      `Or email ${unsubscribeMailto}.`,
    ].join("\n");
    const html = `<p>Hello,</p><p>I’m reaching out from Niko Technologies LLC. We offer a voice AI platform for U.S. insurance agencies to review aged-lead follow-up workflows and route interested people to their licensed team.</p><p>Would a brief overview be useful?</p><p>Niko Growth &amp; Outreach Director<br>Niko Technologies LLC<br>1111B S Governors Ave STE 2026<br>Dover, DE 19904, USA</p><p>To stop future commercial email, <a href="${unsubscribeUrl.toString()}">unsubscribe here</a> or email <a href="${unsubscribeMailto}">unsubscribe@niko-winback.ai</a>.</p>`;

    let dispatchResult: { status: "dispatched"; provider: string; messageId: string };
    try {
      dispatchResult = await sendGmailPoolEmail({
        from: reservation.email,
        password: await decryptGmailPassword(reservation.password_ciphertext, encryptionKey),
        to: recipient,
        subject: "A brief introduction from Niko Technologies",
        text,
        html,
        unsubscribeUrl: unsubscribeUrl.toString(),
        unsubscribeMailto,
      });
    } catch (error) {
      await supabaseAdmin
        .from("gmail_rotation_inboxes")
        .update({ sent_today: Math.max(0, reservation.reservedCount - 1) })
        .eq("id", reservation.id)
        .eq("count_date", today)
        .eq("sent_today", reservation.reservedCount);
      throw new Error(
        `Gmail delivery failed: ${error instanceof Error ? error.message : "unknown HTTPS dispatch error"}`,
      );
    }

    const alert = await sendSuperAdminEngineAlert(
      `Growth Director email dispatched (${dispatchResult.provider}) to ${recipient} via ${reservation.email}.`,
      "+94741520966",
    );
    return {
      ok: true as const,
      sender: reservation.email,
      recipient,
      status: dispatchResult.status,
      provider: dispatchResult.provider,
      alertDelivered: alert.success,
    };
  });
