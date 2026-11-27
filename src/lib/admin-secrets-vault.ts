import { supabase } from "@/integrations/supabase/client";
import {
  deepSanitizeUtf8,
  hasInvalidUtf8,
  safeDecode,
  stripInvalidUtf8,
} from "@/lib/utf8-sanitize";

export type AdminSecretKey =
  | "GROQ_API_KEY"
  | "GEMINI_API_KEY"
  | "OPENAI_API_KEY"
  | "ELEVENLABS_API_KEY"
  | "LEMONSQUEEZY_CHECKOUT_URL"
  | "LEMONSQUEEZY_WEBHOOK_SECRET"
  | "SUPER_ADMIN_WHATSAPP"
  | "NIKO_DEDICATED_PHONE"
  | "WHATSAPP_CLOUD_API_TOKEN"
  | "WHATSAPP_WEBHOOK_URL"
  | "GMAIL_POOL_EMAIL"
  | "GMAIL_APP_PASSWORD"
  | "RESEND_API_KEY"
  | "BREVO_API_KEY"
  | "SMARTLEAD_INSTANTLY_API_KEY"
  | "UNIPILE_OR_PHANTOMBUSTER_API_KEY"
  | "LINKEDIN_ACCOUNT_ID"
  | "INSTAGRAM_ACCOUNT_ID"
  | "TIKTOK_ACCOUNT_ID";

export type AdminSecretsState = Partial<Record<AdminSecretKey, string>>;

const STORAGE_KEY = "niko_admin_secrets_v1";
const SUPABASE_TABLE = "admin_secrets";

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function clearCorruptedAdminSecretsStorage() {
  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function readAdminSecrets(): AdminSecretsState {
  if (!isBrowser()) return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    if (hasInvalidUtf8(raw)) {
      clearCorruptedAdminSecretsStorage();
      return {};
    }
    const parsed = safeDecode(stripInvalidUtf8(raw), {
      op: "json",
      storageKey: STORAGE_KEY,
      fallback: {},
    }) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      clearCorruptedAdminSecretsStorage();
      return {};
    }
    const sanitizedParsed = deepSanitizeUtf8(parsed as Record<string, unknown>);
    const out: AdminSecretsState = {};
    for (const [k, v] of Object.entries(sanitizedParsed)) {
      if (typeof v === "string") {
        const clean = stripInvalidUtf8(v).trim();
        if (!clean) continue;
        if (k === "WHATSAPP_CLOUD_OR_TWILIO_TOKEN") {
          if (!out.WHATSAPP_CLOUD_API_TOKEN) out.WHATSAPP_CLOUD_API_TOKEN = clean;
        } else {
          out[k as AdminSecretKey] = clean;
        }
      }
    }
    return out;
  } catch {
    clearCorruptedAdminSecretsStorage();
    return {};
  }
}

export function getAdminSecret(key: AdminSecretKey): string | undefined {
  const value = readAdminSecrets()[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function setAdminSecrets(next: AdminSecretsState): void {
  if (!isBrowser()) return;
  try {
    const sanitized: AdminSecretsState = {};
    for (const [k, v] of Object.entries(next)) {
      if (typeof v === "string") {
        const clean = stripInvalidUtf8(v);
        sanitized[k as AdminSecretKey] = clean;
      }
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized));
    window.dispatchEvent(new CustomEvent("niko:vault-updated"));
  } catch {
    // ignore storage failures
  }
}

export async function syncAdminSecretsToSupabase(next: AdminSecretsState): Promise<void> {
  try {
    if (!supabase || typeof (supabase as any).from !== "function") return;
    // Best-effort persistence; schema may vary. Try common shapes.
    const rows = Object.entries(next)
      .filter(([, v]) => typeof v === "string")
      .map(([key, value]) => ({
        key: stripInvalidUtf8(String(key)),
        value: stripInvalidUtf8(String(value)),
        updated_at: new Date().toISOString(),
      }));
    if (rows.length === 0) return;
    const { error } = await (supabase as any).from(SUPABASE_TABLE).upsert(rows, { onConflict: "key" });
    if (error) {
      // non-fatal; localStorage fallback is authoritative in UI
    }
  } catch {
    // localStorage fallback is authoritative in UI
  }
}

export async function loadAdminSecretsFromSupabase(): Promise<AdminSecretsState> {
  try {
    if (!supabase || typeof (supabase as any).from !== "function") return {};
    const { data, error } = await (supabase as any)
      .from(SUPABASE_TABLE)
      .select("key,value,secret_key,secret_value,name");
    if (error || !Array.isArray(data)) return {};
    const sanitizedRows = deepSanitizeUtf8(data as Array<Record<string, unknown>>);
    const out: AdminSecretsState = {};
    for (const row of sanitizedRows) {
      const key = (row["key"] ?? row["secret_key"] ?? row["name"]) as unknown;
      const value = (row["value"] ?? row["secret_value"]) as unknown;
      if (typeof key === "string" && typeof value === "string") {
        const cleanKey = stripInvalidUtf8(key);
        const cleanValue = stripInvalidUtf8(value);
        if (cleanKey && cleanValue) {
          if (cleanKey === "WHATSAPP_CLOUD_OR_TWILIO_TOKEN") {
            if (!out.WHATSAPP_CLOUD_API_TOKEN) out.WHATSAPP_CLOUD_API_TOKEN = cleanValue;
          } else {
            out[cleanKey as AdminSecretKey] = cleanValue;
          }
        }
      }
    }
    return out;
  } catch {
    return {};
  }
}

export async function hydrateAdminSecrets(): Promise<AdminSecretsState> {
  const remote = await loadAdminSecretsFromSupabase();
  const local = readAdminSecrets();
  const merged = { ...remote, ...local };
  if (Object.keys(remote).length) setAdminSecrets(merged);
  return merged;
}

export async function saveAdminSecretField(
  key: AdminSecretKey,
  value: string,
): Promise<AdminSecretsState> {
  const current = readAdminSecrets();
  const cleanKey = stripInvalidUtf8(key) as AdminSecretKey;
  const cleanValue = stripInvalidUtf8(value);
  const next = { ...current, [cleanKey]: cleanValue } as AdminSecretsState;
  setAdminSecrets(next);
  await syncAdminSecretsToSupabase({ [cleanKey]: cleanValue });
  return next;
}

export function maskSecret(value?: string): string {
  if (!value) return "(not set)";
  const v = stripInvalidUtf8(value).trim();
  if (!v) return "(not set)";
  if (v.length <= 8) return "••••••••";
  return `${v.slice(0, 4)}••••••••${v.slice(-4)}`;
}
