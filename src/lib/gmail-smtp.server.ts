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

/** Fixed-host implicit TLS, AUTH only: no test email is sent or counted. */
export async function testGmailSmtp(email: string, password: string): Promise<boolean> {
  const { connect } = await import("node:tls");
  const { Buffer } = await import("node:buffer");
  return new Promise<boolean>((resolve) => {
    const socket = connect({ host: "smtp.gmail.com", port: 465, servername: "smtp.gmail.com", rejectUnauthorized: true });
    let stage = 0;
    let buffer = "";
    let finished = false;
    const finish = (passed: boolean) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(passed);
    };
    const timer = setTimeout(() => finish(false), 12000);
    socket.on("error", () => finish(false));
    socket.on("close", () => finish(false));
    socket.on("data", (chunk) => {
      buffer += chunk.toString();
      if (buffer.length > 16384) return finish(false);
      while (buffer.includes("\r\n")) {
        const end = buffer.indexOf("\r\n");
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (!/^\d{3} /.test(line)) continue;
        const code = Number(line.slice(0, 3));
        if (stage === 0 && code === 220) { stage = 1; socket.write("EHLO niko.local\r\n"); }
        else if (stage === 1 && code === 250) { stage = 2; socket.write("AUTH LOGIN\r\n"); }
        else if (stage === 2 && code === 334) { stage = 3; socket.write(`${Buffer.from(email).toString("base64")}\r\n`); }
        else if (stage === 3 && code === 334) { stage = 4; socket.write(`${Buffer.from(password).toString("base64")}\r\n`); }
        else if (stage === 4 && code === 235) { finish(true); }
        else { finish(false); }
      }
    });
  });
}

export function emailSuppressionKey(email: string): string {
  const digest = createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
  return `niko_email_suppression_${digest}`;
}

export function createEmailUnsubscribeToken(email: string, secret: string): string {
  return createHmac("sha256", secret).update(email.trim().toLowerCase()).digest("hex");
}

export function verifyEmailUnsubscribeToken(
  email: string,
  token: string,
  secret: string,
): boolean {
  if (!/^[a-f0-9]{64}$/i.test(token)) return false;
  const expected = Buffer.from(createEmailUnsubscribeToken(email, secret), "hex");
  const actual = Buffer.from(token, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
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
}): Promise<void> {
  const nodemailer = await import("nodemailer");
  const transporter = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: params.from, pass: params.password },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  try {
    const result = await transporter.sendMail({
      from: { name: "Niko Technologies LLC", address: params.from },
      to: params.to,
      subject: params.subject,
      text: params.text,
      html: params.html,
      ...(params.unsubscribeUrl && params.unsubscribeMailto
        ? {
            headers: {
              "List-Unsubscribe": `<${params.unsubscribeMailto}>, <${params.unsubscribeUrl}>`,
              "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            },
          }
        : {}),
    });
    const accepted = result.accepted.some(
      (address: unknown) => {
        const normalized =
          typeof address === "string"
            ? address
            : address &&
                typeof address === "object" &&
                "address" in address &&
                typeof address.address === "string"
              ? address.address
              : "";
        return normalized.toLowerCase() === params.to.toLowerCase();
      },
    );
    if (!accepted) throw new Error("SMTP did not accept the recipient address.");
  } finally {
    transporter.close();
  }
}

export async function encryptGmailPassword(password: string, secret: string) {
  const key = await crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(password));
  return `${btoa(String.fromCharCode(...iv))}.${btoa(String.fromCharCode(...new Uint8Array(ciphertext)))}`;
}

export async function decryptGmailPassword(ciphertext: string, secret: string) {
  const [encodedIv, encodedData] = ciphertext.split(".");
  if (!encodedIv || !encodedData) throw new Error("Saved Gmail credentials are unavailable.");
  const key = await crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)), "AES-GCM", false, ["decrypt"]);
  const bytes = (value: string) => Uint8Array.from(atob(value), char => char.charCodeAt(0));
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(encodedIv) }, key, bytes(encodedData));
  return new TextDecoder().decode(plaintext);
}