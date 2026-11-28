import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const UNSUBSCRIBE_SECRET_KEY = "niko_email_unsubscribe_signing_secret_v1";

export async function getEmailUnsubscribeSigningSecret(): Promise<string> {
  const configured = process.env["EMAIL_UNSUBSCRIBE_SECRET"]?.trim();
  if (configured) return configured;

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: existing, error: readError } = await supabaseAdmin
    .from("app_settings")
    .select("value")
    .eq("key", UNSUBSCRIBE_SECRET_KEY)
    .maybeSingle();
  if (readError) throw new Error("Could not load the persistent unsubscribe signing key.");
  if (existing) {
    const secret =
      typeof existing.value === "object" &&
      existing.value !== null &&
      "secret" in existing.value &&
      typeof existing.value.secret === "string"
        ? existing.value.secret
        : "";
    if (!/^[a-f0-9]{64}$/i.test(secret)) {
      throw new Error("The persistent unsubscribe signing key is invalid.");
    }
    return secret;
  }

  const secret = randomBytes(32).toString("hex");
  const { error: insertError } = await supabaseAdmin.from("app_settings").insert({
    key: UNSUBSCRIBE_SECRET_KEY,
    value: { secret },
    updated_at: new Date().toISOString(),
  });
  if (insertError && insertError.code !== "23505") {
    throw new Error("Could not persist the unsubscribe signing key.");
  }

  const { data: saved, error: savedError } = await supabaseAdmin
    .from("app_settings")
    .select("value")
    .eq("key", UNSUBSCRIBE_SECRET_KEY)
    .single();
  const savedSecret =
    saved?.value &&
    typeof saved.value === "object" &&
    "secret" in saved.value &&
    typeof saved.value.secret === "string"
      ? saved.value.secret
      : "";
  if (savedError || !/^[a-f0-9]{64}$/i.test(savedSecret)) {
    throw new Error("Could not initialize the persistent unsubscribe signing key.");
  }
  return savedSecret;
}

const GMAIL_ADDRESS_RE = /^[^\s@]+@gmail\.com$/i;
const GOOGLE_APP_PASSWORD_RE = /^[A-Za-z0-9]{16}$/;

export function validateGmailInboxCredentials(
  email: string,
  password: string,
): {
  verified: boolean;
  normalizedEmail: string;
  normalizedPassword: string;
  reason?: string;
} {
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedPassword = password.replace(/\s+/g, "");
  if (!GMAIL_ADDRESS_RE.test(normalizedEmail)) {
    return {
      verified: false,
      normalizedEmail,
      normalizedPassword,
      reason: "Use a valid @gmail.com address.",
    };
  }
  if (!GOOGLE_APP_PASSWORD_RE.test(normalizedPassword)) {
    return {
      verified: false,
      normalizedEmail,
      normalizedPassword,
      reason: "Use a 16-character alphanumeric Google App Password.",
    };
  }
  return {
    verified: true,
    normalizedEmail,
    normalizedPassword,
  };
}

/**
 * Serverless/Edge runtimes block outbound raw TCP port 465 (SMTP).
 * Validates @gmail.com + 16-character alphanumeric Google App Password format
 * instead of opening a blocked TCP socket on port 465.
 */
export async function testGmailInboxSmtp(
  email: string,
  password: string,
): Promise<{ verified: boolean; reason?: string }> {
  const check = validateGmailInboxCredentials(email, password);
  return check.verified ? { verified: true } : { verified: false, reason: check.reason };
}

/** Backwards-compatible boolean wrapper for inbox format verification. */
export async function testGmailSmtp(email: string, password: string): Promise<boolean> {
  const result = await testGmailInboxSmtp(email, password);
  return result.verified;
}

export function emailSuppressionKey(email: string): string {
  const digest = createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
  return `niko_email_suppression_${digest}`;
}

export function createEmailUnsubscribeToken(email: string, secret: string): string {
  return createHmac("sha256", secret).update(email.trim().toLowerCase()).digest("hex");
}

export function verifyEmailUnsubscribeToken(email: string, token: string, secret: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(token)) return false;
  const expected = Buffer.from(createEmailUnsubscribeToken(email, secret), "hex");
  const actual = Buffer.from(token, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function resolveHttpsEmailVaultKeys(): Promise<{
  resendApiKey: string;
  brevoApiKey: string;
}> {
  let resendApiKey = process.env["RESEND_API_KEY"]?.trim() || "";
  let brevoApiKey = process.env["BREVO_API_KEY"]?.trim() || "";
  if (resendApiKey && brevoApiKey) {
    return { resendApiKey, brevoApiKey };
  }
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const secretsClient = supabaseAdmin as unknown as {
      from: (table: string) => {
        select: (columns: string) => {
          in: (
            column: string,
            values: string[],
          ) => PromiseLike<{
            data: Array<{
              key?: string;
              secret_key?: string;
              value?: string;
              secret_value?: string;
            }> | null;
            error: { message?: string } | null;
          }>;
        };
      };
    };
    const { data, error } = await secretsClient
      .from("admin_secrets")
      .select("key,value")
      .in("key", ["RESEND_API_KEY", "BREVO_API_KEY"]);
    if (!error && Array.isArray(data)) {
      for (const row of data) {
        const k = (row.key ?? row.secret_key ?? "").trim();
        const v = (row.value ?? row.secret_value ?? "").trim();
        if (!v) continue;
        if (k === "RESEND_API_KEY" && !resendApiKey) resendApiKey = v;
        if (k === "BREVO_API_KEY" && !brevoApiKey) brevoApiKey = v;
      }
    }
  } catch {
    // Non-fatal if admin_secrets table is unavailable
  }
  return { resendApiKey, brevoApiKey };
}

/** Splits a comma/newline-separated BREVO_API_KEY value into unique keys. */
export function parseBrevoApiKeys(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,\n]/)
        .map((k) => k.trim())
        .filter((k) => k.length >= 20),
    ),
  );
}

/** Rotation order starting at a random offset so free-tier quotas are spread across keys. */
export function brevoKeyRotationOrder(keys: string[], offset: number): string[] {
  if (keys.length === 0) return [];
  const start = ((offset % keys.length) + keys.length) % keys.length;
  return [...keys.slice(start), ...keys.slice(0, start)];
}

async function recordOutreachDispatchLog(entry: {
  channel: "gmail";
  from_email: string;
  to_email: string;
  subject: string;
  text_body: string;
  html_body: string;
  provider: "resend" | "brevo" | "outreach_logs";
  status: "dispatched";
  message_id: string;
  unsubscribe_url: string | null;
  created_at: string;
}): Promise<void> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const outreachLogsClient = supabaseAdmin as unknown as {
    from: (table: string) => {
      insert: (
        row: Record<string, unknown>,
      ) => PromiseLike<{ error: { code?: string; message?: string } | null }>;
    };
  };
  try {
    const { error } = await outreachLogsClient.from("outreach_logs").insert(entry);
    if (!error) return;
  } catch {
    // Fallback to app_settings if outreach_logs table is unavailable
  }
  const { data: existing } = await supabaseAdmin
    .from("app_settings")
    .select("value")
    .eq("key", "niko_outreach_logs_v1")
    .maybeSingle();
  const list = Array.isArray(existing?.value) ? existing.value : [];
  await supabaseAdmin.from("app_settings").upsert(
    {
      key: "niko_outreach_logs_v1",
      value: [entry, ...list].slice(0, 250),
      updated_at: entry.created_at,
    },
    { onConflict: "key" },
  );
}

export const CAN_SPAM_POSTAL_FOOTER =
  "Niko Technologies LLC, 1111B S Governors Ave STE 2026, Dover, DE 19904, USA";
export const DEFAULT_UNSUBSCRIBE_MAILTO = "mailto:unsubscribe@niko-winback.ai?subject=Unsubscribe";

async function resolveDefaultUnsubscribeUrl(recipient: string): Promise<string> {
  const siteUrl = (process.env["PUBLIC_SITE_URL"] || "https://niko-insurance.ai").replace(
    /\/+$/,
    "",
  );
  const url = new URL("/api/public/email-unsubscribe", siteUrl);
  url.searchParams.set("email", recipient);
  try {
    const secret = await getEmailUnsubscribeSigningSecret();
    url.searchParams.set("token", createEmailUnsubscribeToken(recipient, secret));
  } catch {
    // Non-fatal fallback URL when persistent signing key is unavailable in test/offline mode
  }
  return url.toString();
}

function appendCanSpamAndUnsubscribe(params: {
  text: string;
  html: string;
  unsubscribeUrl: string;
  unsubscribeMailto: string;
}): { text: string; html: string } {
  let text = params.text;
  let html = params.html;
  const hasPostalAddress = /1111B S Governors Ave/i.test(text);
  const hasUnsubscribeText = /unsubscribe/i.test(text);
  if (!hasPostalAddress || !hasUnsubscribeText) {
    const footerLines: string[] = [];
    if (!hasPostalAddress) {
      footerLines.push("", CAN_SPAM_POSTAL_FOOTER);
    }
    if (!hasUnsubscribeText) {
      footerLines.push(
        `To stop future commercial email, unsubscribe here: ${params.unsubscribeUrl}`,
        `Or email ${params.unsubscribeMailto}.`,
      );
    }
    text = `${text.trimEnd()}${footerLines.join("\n")}`;
  }

  const hasHtmlPostal = /1111B S Governors Ave/i.test(html);
  const hasHtmlUnsubscribe = /unsubscribe/i.test(html);
  if (!hasHtmlPostal || !hasHtmlUnsubscribe) {
    const htmlParts: string[] = [];
    if (!hasHtmlPostal) {
      htmlParts.push(`<p>${CAN_SPAM_POSTAL_FOOTER}</p>`);
    }
    if (!hasHtmlUnsubscribe) {
      htmlParts.push(
        `<p>To stop future commercial email, <a href="${params.unsubscribeUrl}">unsubscribe here</a> or email <a href="${params.unsubscribeMailto}">unsubscribe@niko-winback.ai</a>.</p>`,
      );
    }
    html = `${html}${htmlParts.join("")}`;
  }
  return { text, html };
}

export async function sendGmailPoolEmail(params: {
  from: string;
  password: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  unsubscribeUrl?: string;
  unsubscribeMailto?: string;
}): Promise<{
  status: "dispatched";
  provider: "resend" | "brevo";
  messageId: string;
}> {
  const from = params.from.trim().toLowerCase();
  const to = params.to.trim().toLowerCase();
  if (!from || !to) {
    throw new Error("Both sender and recipient email addresses are required.");
  }

  const effectiveUnsubscribeUrl =
    params.unsubscribeUrl?.trim() || (await resolveDefaultUnsubscribeUrl(to));
  const effectiveUnsubscribeMailto = params.unsubscribeMailto?.trim() || DEFAULT_UNSUBSCRIBE_MAILTO;
  const compliantBody = appendCanSpamAndUnsubscribe({
    text: params.text,
    html: params.html,
    unsubscribeUrl: effectiveUnsubscribeUrl,
    unsubscribeMailto: effectiveUnsubscribeMailto,
  });

  const headers = {
    "List-Unsubscribe": `<${effectiveUnsubscribeMailto}>, <${effectiveUnsubscribeUrl}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };

  const { resendApiKey, brevoApiKey } = await resolveHttpsEmailVaultKeys();
  const createdAt = new Date().toISOString();

  if (resendApiKey) {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: `Niko Technologies LLC <${from}>`,
        to: [to],
        reply_to: from,
        subject: params.subject,
        text: compliantBody.text,
        html: compliantBody.html,
        headers,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) {
      const payload = (await response.json().catch(() => null)) as { id?: string } | null;
      const messageId = payload?.id?.trim() || `resend-${crypto.randomUUID()}`;
      try {
        await recordOutreachDispatchLog({
          channel: "gmail",
          from_email: from,
          to_email: to,
          subject: params.subject,
          text_body: compliantBody.text,
          html_body: compliantBody.html,
          provider: "resend",
          status: "dispatched",
          message_id: messageId,
          unsubscribe_url: effectiveUnsubscribeUrl,
          created_at: createdAt,
        });
      } catch {
        // Best-effort audit log after confirmed HTTPS dispatch
      }
      return { status: "dispatched", provider: "resend", messageId };
    }
    if (!brevoApiKey) {
      const errText = await response.text().catch(() => "");
      throw new Error(
        `Resend HTTPS delivery failed (HTTP ${response.status})${errText ? `: ${errText.slice(0, 140)}` : "."}`,
      );
    }
  }

  const brevoKeys = brevoKeyRotationOrder(
    parseBrevoApiKeys(brevoApiKey),
    Math.floor(Math.random() * 1_000_000),
  );
  if (brevoKeys.length === 0) {
    throw new Error(
      "No email delivery key is configured. Add BREVO_API_KEY in the Admin Vault; nothing was sent.",
    );
  }

  let lastError = "";
  for (const key of brevoKeys) {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": key,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        sender: { name: "Niko Technologies LLC", email: from },
        replyTo: { email: from },
        to: [{ email: to }],
        subject: params.subject,
        textContent: compliantBody.text,
        htmlContent: compliantBody.html,
        headers,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) {
      const payload = (await response.json().catch(() => null)) as { messageId?: string } | null;
      const messageId = payload?.messageId?.trim();
      if (!messageId) {
        lastError = "Brevo accepted the request without a message ID.";
        continue;
      }
      try {
        await recordOutreachDispatchLog({
          channel: "gmail",
          from_email: from,
          to_email: to,
          subject: params.subject,
          text_body: compliantBody.text,
          html_body: compliantBody.html,
          provider: "brevo",
          status: "dispatched",
          message_id: messageId,
          unsubscribe_url: effectiveUnsubscribeUrl,
          created_at: createdAt,
        });
      } catch {
        // Best-effort audit log after confirmed HTTPS dispatch
      }
      return { status: "dispatched", provider: "brevo", messageId };
    }
    const errText = await response.text().catch(() => "");
    lastError = `HTTP ${response.status}${errText ? `: ${errText.slice(0, 140)}` : ""}`;
    // Quota, auth or plan errors: rotate to the next key. Content errors: stop.
    if (![401, 402, 403, 429].includes(response.status) && response.status < 500) break;
  }
  throw new Error(`Brevo HTTPS delivery failed (${lastError || "unknown error"}).`);
}

export async function encryptGmailPassword(password: string, secret: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)),
    "AES-GCM",
    false,
    ["encrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(password),
  );
  return `${btoa(String.fromCharCode(...iv))}.${btoa(String.fromCharCode(...new Uint8Array(ciphertext)))}`;
}

export async function decryptGmailPassword(ciphertext: string, secret: string) {
  const [encodedIv, encodedData] = ciphertext.split(".");
  if (!encodedIv || !encodedData) throw new Error("Saved Gmail credentials are unavailable.");
  const key = await crypto.subtle.importKey(
    "raw",
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)),
    "AES-GCM",
    false,
    ["decrypt"],
  );
  const bytes = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: bytes(encodedIv) },
    key,
    bytes(encodedData),
  );
  return new TextDecoder().decode(plaintext);
}
