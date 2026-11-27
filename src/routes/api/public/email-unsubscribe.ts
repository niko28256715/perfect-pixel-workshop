import { createFileRoute } from "@tanstack/react-router";
import {
  emailSuppressionKey,
  getEmailUnsubscribeSigningSecret,
  verifyEmailUnsubscribeToken,
} from "@/lib/gmail-smtp.server";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[char] ?? char;
  });
}

function htmlResponse(body: string, status = 200): Response {
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Email preferences</title><body style="font:16px sans-serif;max-width:38rem;margin:4rem auto;padding:0 1rem">${body}</body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  );
}

export const Route = createFileRoute("/api/public/email-unsubscribe")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const email = (url.searchParams.get("email") ?? "").trim().toLowerCase();
        const token = url.searchParams.get("token") ?? "";
        let secret: string;
        try {
          secret = await getEmailUnsubscribeSigningSecret();
        } catch (error) {
          console.error("Could not load the email unsubscribe signing key:", error);
          return htmlResponse("<h1>Unsubscribe unavailable</h1><p>Please email unsubscribe@niko-winback.ai to opt out.</p>", 503);
        }
        if (!EMAIL_PATTERN.test(email) || !verifyEmailUnsubscribeToken(email, token, secret)) {
          return htmlResponse("<h1>Invalid unsubscribe link</h1><p>Please email unsubscribe@niko-winback.ai to opt out.</p>", 400);
        }
        const safeEmail = escapeHtml(email);
        const safeToken = escapeHtml(token);
        return htmlResponse(
          `<h1>Confirm unsubscribe</h1><p>Select the button to stop future commercial email from Niko Technologies LLC.</p><form method="post"><input type="hidden" name="email" value="${safeEmail}"><input type="hidden" name="token" value="${safeToken}"><button type="submit">Unsubscribe</button></form>`,
        );
      },
      POST: async ({ request }) => {
        const rawBody = await request.text();
        if (rawBody.length > 4096) return htmlResponse("<h1>Invalid request</h1>", 413);
        const fields = new URLSearchParams(rawBody);
        const requestUrl = new URL(request.url);
        const email = (fields.get("email") ?? requestUrl.searchParams.get("email") ?? "")
          .trim()
          .toLowerCase();
        const token = fields.get("token") ?? requestUrl.searchParams.get("token") ?? "";
        let secret: string;
        try {
          secret = await getEmailUnsubscribeSigningSecret();
        } catch (error) {
          console.error("Could not load the email unsubscribe signing key:", error);
          return htmlResponse("<h1>Unsubscribe unavailable</h1><p>Please email unsubscribe@niko-winback.ai to opt out.</p>", 503);
        }
        if (!EMAIL_PATTERN.test(email) || !verifyEmailUnsubscribeToken(email, token, secret)) {
          return htmlResponse("<h1>Invalid unsubscribe request</h1>", 400);
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const key = emailSuppressionKey(email);
        const now = new Date().toISOString();
        const { error } = await supabaseAdmin.from("app_settings").upsert(
          {
            key,
            value: { email, reason: "commercial_email_opt_out", created_at: now },
            updated_at: now,
          },
          { onConflict: "key" },
        );
        if (error) return htmlResponse("<h1>We could not save your request</h1><p>Please email unsubscribe@niko-winback.ai so we can process it.</p>", 503);
        return htmlResponse("<h1>You are unsubscribed</h1><p>This email address has been added to our suppression list.</p>");
      },
    },
  },
});
