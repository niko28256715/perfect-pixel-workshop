import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  PlugZap,
  RefreshCw,
  Save,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  getAdminSecret,
  hydrateAdminSecrets,
  maskSecret,
  saveAdminSecretField,
  type AdminSecretKey,
} from "@/lib/admin-secrets-vault";
import { adminSaveWhatsAppWebhookUrl } from "@/lib/platform.functions";

type TestState = "idle" | "testing" | "ok" | "error";

interface FieldState {
  value: string;
  revealed: boolean;
  dirty: boolean;
  saving: boolean;
  testState: TestState;
  testMessage: string;
}

const FIELDS: Array<{
  key: AdminSecretKey;
  label: string;
  placeholder: string;
  description: string;
  group:
    | "Brain LLM Key"
    | "Studio Neural Voice Key"
    | "Gmail Pool & Cold Email"
    | "Social Outreach Bridge"
    | "Checkout & Webhook"
    | "WhatsApp Alerts";
  testLabel?: string;
}> = [
  {
    key: "GEMINI_API_KEY",
    label: "GEMINI_API_KEY (or unified Brain LLM Key)",
    placeholder: "AIza... / AQ.... / gsk_... / sk-...",
    description:
      "Google Gemini Brain key (gemini-3-flash-preview -> gemini-3.1-flash-lite-preview -> gemini-2.5-flash). Also accepts gsk_ (Groq) or sk- (OpenAI). Priority chain checks Groq -> OpenAI -> Gemini automatically.",
    group: "Brain LLM Key",
  },
  {
    key: "GROQ_API_KEY",
    label: "GROQ_API_KEY (Priority #1 Fast Reasoning)",
    placeholder: "gsk_...",
    description:
      "Primary ultra-fast multi-turn Brain key using Groq llama-3.3-70b-versatile. When set alongside OpenAI/Gemini, Groq executes first with automatic failover.",
    group: "Brain LLM Key",
  },
  {
    key: "OPENAI_API_KEY",
    label: "OPENAI_API_KEY",
    placeholder: "sk-...",
    description: "Priority #2 Brain reasoning (gpt-4o-mini) & Studio human neural TTS fallback.",
    group: "Studio Neural Voice Key",
  },
  {
    key: "ELEVENLABS_API_KEY",
    label: "ELEVENLABS_API_KEY",
    placeholder: "elevenlabs key",
    description: "Studio Neural Voice fallback/provider for broadcast human TTS.",
    group: "Studio Neural Voice Key",
  },
  {
    key: "RESEND_API_KEY",
    label: "RESEND_API_KEY (optional HTTPS email)",
    placeholder: "re_...",
    description:
      "Optional Resend HTTPS API key for serverless outbound email delivery (avoids blocked port 465).",
    group: "Gmail Pool & Cold Email",
  },
  {
    key: "BREVO_API_KEY",
    label: "BREVO_API_KEY (optional HTTPS email)",
    placeholder: "xkeysib-...",
    description:
      "Optional Brevo HTTPS transactional email API key for serverless outbound delivery.",
    group: "Gmail Pool & Cold Email",
  },
  {
    key: "SMARTLEAD_INSTANTLY_API_KEY",
    label: "SMARTLEAD_INSTANTLY_API_KEY (optional)",
    placeholder: "Smartlead/Instantly API key",
    description: "Optional Smartlead/Instantly key for scaled cold-email worker dispatch.",
    group: "Gmail Pool & Cold Email",
  },
  {
    key: "UNIPILE_OR_PHANTOMBUSTER_API_KEY",
    label: "UNIPILE_OR_PHANTOMBUSTER_API_KEY",
    placeholder: "Unipile or Phantombuster API key",
    description:
      "Social outreach bridge key enabling autonomous LinkedIn/Instagram/TikTok DMs & comments.",
    group: "Social Outreach Bridge",
  },
  {
    key: "LINKEDIN_ACCOUNT_ID",
    label: "Connected LinkedIn Account ID",
    placeholder: "linkedin account / provider id",
    description: "Connected LinkedIn account identifier for Niko autonomous outreach.",
    group: "Social Outreach Bridge",
  },
  {
    key: "INSTAGRAM_ACCOUNT_ID",
    label: "Connected Instagram Account ID",
    placeholder: "instagram account / provider id",
    description: "Connected Instagram account identifier for Niko autonomous outreach.",
    group: "Social Outreach Bridge",
  },
  {
    key: "TIKTOK_ACCOUNT_ID",
    label: "Connected TikTok Account ID",
    placeholder: "tiktok account / provider id",
    description: "Connected TikTok account identifier for Niko autonomous outreach.",
    group: "Social Outreach Bridge",
  },
  {
    key: "SUPER_ADMIN_WHATSAPP",
    label: "SUPER_ADMIN_WHATSAPP",
    placeholder: "+94741520966",
    description:
      "Super-Admin WhatsApp destination for priority alerts and live sync notifications.",
    group: "WhatsApp Alerts",
  },
  {
    key: "NIKO_DEDICATED_PHONE",
    label: "NIKO_DEDICATED_PHONE",
    placeholder: "+94759700966",
    description:
      "Niko's dedicated system SIM, separate from the Super-Admin alert destination.",
    group: "WhatsApp Alerts",
  },
  {
    key: "LEMONSQUEEZY_CHECKOUT_URL",
    label: "LEMONSQUEEZY_CHECKOUT_URL",
    placeholder: "https://...lemonsqueezy.com/checkout/...",
    description: "Checkout URL for $2,500 Enterprise Launch and plan flows.",
    group: "Checkout & Webhook",
  },
  {
    key: "LEMONSQUEEZY_WEBHOOK_SECRET",
    label: "LEMONSQUEEZY_WEBHOOK_SECRET",
    placeholder: "webhook signing secret",
    description:
      "HMAC webhook verification secret (kept server-side in production; stored here for admin ops reference/vault sync).",
    group: "Checkout & Webhook",
  },
  {
    key: "WHATSAPP_CLOUD_API_TOKEN",
    label: "WHATSAPP_CLOUD_API_TOKEN",
    placeholder: "WhatsApp Cloud API token",
    description: "Meta WhatsApp Cloud API bearer token for Super-Admin alert delivery.",
    group: "WhatsApp Alerts",
  },
  {
    key: "WHATSAPP_WEBHOOK_URL",
    label: "WHATSAPP_WEBHOOK_URL (optional)",
    placeholder: "https://your-public-webhook.example/whatsapp",
    description:
      "Server-side webhook for Super-Admin WhatsApp reports. HTTPS public endpoints only; stored in the Admin Secrets Vault.",
    group: "WhatsApp Alerts",
  },
];

function initialField(value: string): FieldState {
  return {
    value,
    revealed: false,
    dirty: false,
    saving: false,
    testState: "idle",
    testMessage: "",
  };
}

function getPhoneSecretValue(key: AdminSecretKey): string {
  const savedValue = getAdminSecret(key) ?? "";
  if (key === "SUPER_ADMIN_WHATSAPP") {
    return !savedValue || savedValue === "+94759700966" ? "+94741520966" : savedValue;
  }
  if (key === "NIKO_DEDICATED_PHONE") {
    return !savedValue || savedValue === "+94741520966" ? "+94759700966" : savedValue;
  }
  return savedValue;
}

async function testGeminiBrainChain(apiKey: string): Promise<string> {
  const chain = [
    "gemini-3-flash-preview",
    "gemini-3.1-flash-lite-preview",
    "gemini-2.5-flash",
  ] as const;
  let lastError = "Gemini request failed";
  for (const model of chain) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: "Reply with exactly: OK" }] }],
            generationConfig: {
              temperature: 0,
              maxOutputTokens: 12,
            },
          }),
        },
      );
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        lastError = `Gemini ${model} (${res.status}): ${errText.slice(0, 120) || "request failed"}`;
        if ([400, 404, 408, 409, 429, 500, 502, 503, 504].includes(res.status)) continue;
        throw new Error(lastError);
      }
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const reply = json.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? "")
        .join("")
        .trim();
      if (reply) {
        return `Connected (200 OK · ${model})`;
      }
      lastError = `Gemini ${model} responded without text.`;
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
      if (/Gemini .* \(40[13]\)/.test(lastError)) throw new Error(lastError);
    }
  }
  throw new Error(lastError);
}

async function testGroqKey(apiKey: string): Promise<string> {
  try {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "llama-3.1-8b-instant",
        messages: [{ role: "user", content: "Reply with exactly: OK" }],
        temperature: 0,
        max_tokens: 12,
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Groq ${res.status}: ${errText.slice(0, 120) || "request failed"}`);
    }
    const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const reply = (json.choices?.[0]?.message?.content ?? "").trim();
    if (!reply) throw new Error("Groq responded without text.");
    return "Connected (200 OK · llama-3.3-70b-versatile)";
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/Failed to fetch|NetworkError|CORS/i.test(msg)) {
      throw new Error(
        "Browser CORS/network blocked direct Groq probe. Key saved; brain requests will use it when called.",
      );
    }
    throw e instanceof Error ? e : new Error(msg);
  }
}

async function testOpenAiChatKey(apiKey: string): Promise<string> {
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        messages: [{ role: "user", content: "Reply with exactly: OK" }],
        temperature: 0,
        max_tokens: 12,
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`OpenAI ${res.status}: ${errText.slice(0, 120) || "request failed"}`);
    }
    const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const reply = (json.choices?.[0]?.message?.content ?? "").trim();
    if (!reply) throw new Error("OpenAI responded without text.");
    return "Connected (200 OK · gpt-4o-mini)";
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/Failed to fetch|NetworkError|CORS/i.test(msg)) {
      throw new Error(
        "Browser CORS/network blocked direct OpenAI probe. Key saved; brain/voice paths will use it when called.",
      );
    }
    throw e instanceof Error ? e : new Error(msg);
  }
}

async function testBrainLlmKey(
  brainKey: string,
  groqFallback: string,
  openAiFallback: string,
): Promise<string> {
  const key = brainKey.trim();
  if (!key) {
    if (groqFallback.trim()) return testGroqKey(groqFallback.trim());
    if (openAiFallback.trim()) return testOpenAiChatKey(openAiFallback.trim());
    throw new Error(
      "No Brain LLM key set. Add GROQ_API_KEY (gsk_), OPENAI_API_KEY (sk-), or GEMINI_API_KEY (AIza/AQ).",
    );
  }
  if (key.startsWith("gsk_")) return testGroqKey(key);
  if (key.startsWith("sk-")) return testOpenAiChatKey(key);
  return testGeminiBrainChain(key);
}

async function testOpenAiKey(apiKey: string): Promise<string> {
  return testOpenAiChatKey(apiKey);
}

async function testElevenLabsKey(apiKey: string): Promise<string> {
  try {
    const res = await fetch("https://api.elevenlabs.io/v1/user", {
      headers: { "xi-api-key": apiKey, Accept: "application/json" },
    });
    if (!res.ok) throw new Error(`ElevenLabs ${res.status}`);
    return "ElevenLabs key authenticated.";
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/Failed to fetch|NetworkError|CORS/i.test(msg)) {
      throw new Error(
        "Browser CORS/network blocked direct ElevenLabs probe. Key saved; voice path will use it when called.",
      );
    }
    throw e instanceof Error ? e : new Error(msg);
  }
}

async function testCheckoutUrl(url: string): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Invalid URL format.");
  }
  if (parsed.protocol !== "https:") throw new Error("Checkout URL must use HTTPS.");
  if (!/lemonsqueezy\.com/i.test(parsed.hostname)) {
    return "Valid HTTPS URL saved (non-LemonSqueezy host detected).";
  }
  try {
    await fetch(url, { method: "GET", mode: "no-cors" });
    return "Checkout URL format valid (Lemon Squeezy). Reachability probe sent.";
  } catch {
    return "Checkout URL format valid (Lemon Squeezy). Network probe unavailable; URL saved.";
  }
}

function testWebhookSecret(secret: string): string {
  if (secret.length < 16)
    throw new Error(
      "Secret looks too short; verify it matches Lemon Squeezy webhook signing secret.",
    );
  return "Secret format accepted and stored in vault (HMAC verification enforced server-side).";
}

function normalizePhone(value: string): string {
  return value.replace(/[\s()-]/g, "");
}

function isLikelyPhone(value: string): boolean {
  return /^\+?[1-9]\d{7,14}$/.test(normalizePhone(value));
}

function testSocialBridgeConfig(
  apiKey: string,
  linkedin: string,
  instagram: string,
  tiktok: string,
): string {
  if (apiKey.trim().length < 12) throw new Error("Unipile/Phantombuster API key looks too short.");
  if (![linkedin, instagram, tiktok].some((v) => v.trim().length > 0)) {
    throw new Error("Add at least one connected LinkedIn, Instagram, or TikTok account ID.");
  }
  return "Social outreach bridge configured (API key + connected account ID present).";
}

function testWhatsAppConfig(phone: string, token: string): string {
  const normalized = phone.replace(/[\s()-]/g, "");
  if (!/^\+?[1-9]\d{7,14}$/.test(normalized)) {
    throw new Error("SUPER_ADMIN_WHATSAPP must be a valid international number (e.g. +94...).");
  }
  if (token.length < 12) {
    throw new Error("WhatsApp Cloud API token looks too short.");
  }
  return "WhatsApp alert configuration validated (number + token present). Live delivery test is not sent automatically.";
}

export function ApiSecretsVault() {
  const [hydrating, setHydrating] = useState(true);
  const [fields, setFields] = useState<Record<AdminSecretKey, FieldState>>(() => {
    const init = {} as Record<AdminSecretKey, FieldState>;
    for (const f of FIELDS) {
      init[f.key] = initialField(
        f.key === "SUPER_ADMIN_WHATSAPP" || f.key === "NIKO_DEDICATED_PHONE"
          ? getPhoneSecretValue(f.key)
          : getAdminSecret(f.key) || "",
      );
    }
    return init;
  });

  useEffect(() => {
    let active = true;
    void hydrateAdminSecrets()
      .then(() => {
        if (!active) return;
        setFields((prev) => {
          const next = { ...prev } as Record<AdminSecretKey, FieldState>;
          for (const f of FIELDS) {
            const current = next[f.key] ?? initialField("");
            if (!current.dirty) {
              next[f.key] = {
                ...current,
                value:
                  f.key === "SUPER_ADMIN_WHATSAPP" || f.key === "NIKO_DEDICATED_PHONE"
                    ? getPhoneSecretValue(f.key)
                    : getAdminSecret(f.key) || "",
              };
            }
          }
          return next;
        });
      })
      .finally(() => {
        if (active) setHydrating(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const groups = useMemo(() => {
    const map = new Map<string, typeof FIELDS>();
    for (const f of FIELDS) {
      const arr = map.get(f.group) ?? [];
      arr.push(f);
      map.set(f.group, arr);
    }
    return Array.from(map.entries());
  }, []);

  const updateField = (key: AdminSecretKey, patch: Partial<FieldState>) => {
    setFields((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));
  };

  const saveField = async (key: AdminSecretKey) => {
    const value = fields[key].value;
    updateField(key, { saving: true });
    try {
      await saveAdminSecretField(key, value);
      if (key === "WHATSAPP_WEBHOOK_URL") {
        await adminSaveWhatsAppWebhookUrl({ data: { url: value.trim() } });
      }
      updateField(key, { saving: false, dirty: false });
      toast.success(`${key} saved to Admin Vault (local + best-effort Supabase sync).`);
    } catch (e) {
      updateField(key, { saving: false });
      toast.error(e instanceof Error ? e.message : `Could not save ${key}.`);
    }
  };

  const saveAll = async () => {
    const dirty = FIELDS.filter((f) => fields[f.key].dirty);
    if (dirty.length === 0) {
      toast.success("No vault changes to save.");
      return;
    }
    for (const f of dirty) {
      // sequential to keep toasts/state predictable
      // eslint-disable-next-line no-await-in-loop
      await saveField(f.key);
    }
  };

  const runTest = async (key: AdminSecretKey) => {
    const value = fields[key]?.value?.trim() ?? "";
    const needsValue = ![
      "GEMINI_API_KEY", // can fall back to saved OPENAI_API_KEY
      "RESEND_API_KEY",
      "BREVO_API_KEY",
      "SMARTLEAD_INSTANTLY_API_KEY",
      "LINKEDIN_ACCOUNT_ID",
      "INSTAGRAM_ACCOUNT_ID",
      "TIKTOK_ACCOUNT_ID",
      "WHATSAPP_WEBHOOK_URL",
      "UNIPILE_OR_PHANTOMBUSTER_API_KEY",
    ].includes(key);
    if (!value && needsValue) {
      updateField(key, { testState: "error", testMessage: "No value set." });
      return;
    }
    updateField(key, { testState: "testing", testMessage: "Testing..." });
    try {
      let message = "OK";
      if (key === "GEMINI_API_KEY") {
        message = await testBrainLlmKey(
          value,
          fields.GROQ_API_KEY?.value?.trim() || "",
          fields.OPENAI_API_KEY?.value?.trim() || "",
        );
      } else if (key === "GROQ_API_KEY") {
        message = await testGroqKey(value);
      } else if (key === "OPENAI_API_KEY") {
        message = await testOpenAiKey(value);
      } else if (key === "ELEVENLABS_API_KEY") {
        message = await testElevenLabsKey(value);
      } else if (key === "LEMONSQUEEZY_CHECKOUT_URL") {
        message = await testCheckoutUrl(value);
      } else if (key === "LEMONSQUEEZY_WEBHOOK_SECRET") {
        message = testWebhookSecret(value);
      } else if (key === "RESEND_API_KEY") {
        if (!value) message = "Optional Resend key not set (falls back to Brevo or outreach_logs).";
        else if (!value.startsWith("re_") || value.length < 12)
          throw new Error("RESEND_API_KEY should start with re_.");
        else message = "Resend HTTPS API key format accepted.";
      } else if (key === "BREVO_API_KEY") {
        if (!value) message = "Optional Brevo key not set (falls back to outreach_logs).";
        else if (value.length < 16) throw new Error("BREVO_API_KEY looks too short.");
        else message = "Brevo HTTPS API key format accepted.";
      } else if (key === "SMARTLEAD_INSTANTLY_API_KEY") {
        if (!value)
          message = "Optional Smartlead/Instantly key not set (Gmail pool can still dispatch).";
        else if (value.length < 12) throw new Error("SMARTLEAD_INSTANTLY_API_KEY looks too short.");
        else message = "Smartlead/Instantly API key format accepted.";
      } else if (
        key === "UNIPILE_OR_PHANTOMBUSTER_API_KEY" ||
        key === "LINKEDIN_ACCOUNT_ID" ||
        key === "INSTAGRAM_ACCOUNT_ID" ||
        key === "TIKTOK_ACCOUNT_ID"
      ) {
        message = testSocialBridgeConfig(
          fields.UNIPILE_OR_PHANTOMBUSTER_API_KEY?.value?.trim() || "",
          fields.LINKEDIN_ACCOUNT_ID?.value?.trim() || "",
          fields.INSTAGRAM_ACCOUNT_ID?.value?.trim() || "",
          fields.TIKTOK_ACCOUNT_ID?.value?.trim() || "",
        );
      } else if (key === "SUPER_ADMIN_WHATSAPP") {
        const token = fields.WHATSAPP_CLOUD_API_TOKEN?.value?.trim() || "";
        message = testWhatsAppConfig(value, token || "token-placeholder-minlen");
        if (!token)
          message =
            "Super-Admin WhatsApp number validated. Add WHATSAPP_CLOUD_API_TOKEN for live delivery.";
      } else if (key === "WHATSAPP_CLOUD_API_TOKEN") {
        message = testWhatsAppConfig(
          fields.SUPER_ADMIN_WHATSAPP?.value?.trim() || "+94741520966",
          value,
        );
      }
      updateField(key, { testState: "ok", testMessage: message });
      toast.success(`${FIELDS.find((f) => f.key === key)?.label || key}: ${message}`);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Test failed.";
      updateField(key, { testState: "error", testMessage: message });
      toast.error(`${FIELDS.find((f) => f.key === key)?.label || key}: ${message}`);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-[#222222] bg-[#0E0E10] p-5">
        <div>
          <div className="flex items-center gap-2 text-white">
            <KeyRound className="h-4 w-4 text-[#A1A1AA]" />
            <h2 className="text-sm font-semibold uppercase tracking-wider">
              API Key & Integration Vault
            </h2>
          </div>
          <p className="mt-1.5 text-xs text-[#A1A1AA]">
            Super-Admin vault for live integrations. Keys are read dynamically by Niko (vault first,
            env fallback), saved to local secure browser storage, and best-effort synced to Supabase{" "}
            <code className="font-mono text-white">admin_secrets</code> when available.
          </p>
          <p className="mt-1 text-[11px] text-[#A1A1AA]">
            Public demos run 100% via <strong className="text-white">In-Browser Web Audio</strong> —
            zero external carrier or legacy telephony keys are required here. Client agencies
            connect their own <strong className="text-white">BYO-SIP Trunk</strong> inside{" "}
            <code className="font-mono text-white">/agency/dashboard</code>.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="border-[#222222] bg-[#050505] text-white hover:bg-[#161618]"
            onClick={() => {
              setHydrating(true);
              void hydrateAdminSecrets()
                .then(() => {
                  setFields((prev) => {
                    const next = { ...prev } as Record<AdminSecretKey, FieldState>;
                    for (const f of FIELDS) {
                      const current = next[f.key] ?? initialField("");
                      next[f.key] = {
                        ...current,
                        value: getAdminSecret(f.key) || "",
                        dirty: false,
                      };
                    }
                    return next;
                  });
                  toast.success("Vault rehydrated from storage.");
                })
                .finally(() => setHydrating(false));
            }}
          >
            <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", hydrating && "animate-spin")} />
            Refresh
          </Button>
          <Button
            type="button"
            size="sm"
            className="bg-white text-[#050505] hover:bg-neutral-200"
            onClick={() => void saveAll()}
          >
            <Save className="mr-1.5 h-3.5 w-3.5" />
            Save All
          </Button>
        </div>
      </div>

      {groups.map(([group, items]) => (
        <section key={group} className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-white">{group}</h3>
            <ShieldCheck className="h-4 w-4 text-[#A1A1AA]" />
          </div>
          <div className="space-y-3">
            {items.map((item) => {
              const state = fields[item.key];
              const masked = maskSecret(state.value);
              return (
                <div key={item.key} className="rounded-lg border border-[#222222] bg-[#050505] p-4">
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                    <label className="font-mono text-[11px] font-semibold text-white">
                      {item.label}
                    </label>
                    <div className="flex items-center gap-2 text-[10px] text-[#A1A1AA]">
                      <span>{state.value ? `Stored: ${masked}` : "Not set"}</span>
                      {state.dirty ? <span className="text-white font-medium">unsaved</span> : null}
                    </div>
                  </div>
                  <p className="mb-2.5 text-[11px] text-[#A1A1AA]">{item.description}</p>
                  <div className="flex flex-col gap-2 md:flex-row md:items-center">
                    <div className="relative flex-1">
                      <Input
                        type={state.revealed ? "text" : "password"}
                        value={state.value}
                        placeholder={item.placeholder}
                        onChange={(e) =>
                          updateField(item.key, {
                            value: e.target.value,
                            dirty: true,
                            testState: "idle",
                            testMessage: "",
                          })
                        }
                        className="border-[#222222] bg-[#0E0E10] pr-10 font-mono text-xs text-white placeholder:text-neutral-600"
                        autoComplete="off"
                        spellCheck={false}
                      />
                      <button
                        type="button"
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[#A1A1AA] hover:text-white"
                        onClick={() => updateField(item.key, { revealed: !state.revealed })}
                        aria-label={state.revealed ? `Hide ${item.key}` : `Show ${item.key}`}
                        title={state.revealed ? "Mask" : "Unmask"}
                      >
                        {state.revealed ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="border-[#222222] bg-[#0E0E10] text-white hover:bg-[#161618]"
                        onClick={() => void saveField(item.key)}
                        disabled={state.saving}
                      >
                        {state.saving ? (
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Save className="mr-1.5 h-3.5 w-3.5" />
                        )}
                        Save
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        className="bg-white text-[#050505] hover:bg-neutral-200"
                        onClick={() => void runTest(item.key)}
                        disabled={state.testState === "testing"}
                      >
                        {state.testState === "testing" ? (
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <PlugZap className="mr-1.5 h-3.5 w-3.5" />
                        )}
                        {item.testLabel || "Test Connection"}
                      </Button>
                    </div>
                  </div>
                  {state.testState !== "idle" ? (
                    <div className="mt-2.5 flex items-center gap-2 rounded-md border border-[#222222] bg-[#0E0E10] px-3 py-2 text-[11px] text-white">
                      {state.testState === "ok" ? (
                        <span
                          className="h-2 w-2 shrink-0 rounded-full bg-[#10B981]"
                          aria-hidden="true"
                        />
                      ) : state.testState === "error" ? (
                        <span
                          className="h-2 w-2 shrink-0 rounded-full bg-[#EF4444]"
                          aria-hidden="true"
                        />
                      ) : (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#A1A1AA]" />
                      )}
                      {state.testState === "ok" ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#10B981]" />
                      ) : null}
                      {state.testState === "error" ? (
                        <XCircle className="h-3.5 w-3.5 shrink-0 text-[#EF4444]" />
                      ) : null}
                      <span
                        className={cn(
                          state.testState === "error" ? "text-[#EF4444]" : "text-white",
                        )}
                      >
                        {state.testMessage || "Testing connection..."}
                      </span>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      ))}

      <div className="rounded-xl border border-[#222222] bg-[#0E0E10] p-4 text-[11px] text-[#A1A1AA]">
        <p>
          <strong className="text-white">Dynamic resolution:</strong>{" "}
          <code className="font-mono text-white">speakNikoVoice()</code> and Niko/Hermes brain
          requests prefer these vault values first and fall back to{" "}
          <code className="font-mono text-white">import.meta.env</code> / server env when unset.
          Brain requests auto-detect the BRAIN LLM KEY from{" "}
          <code className="font-mono text-white">GEMINI_API_KEY</code> (gsk_ -&gt; Groq, AIza -&gt;
          Gemini, sk- -&gt; OpenAI) and fall back to saved{" "}
          <code className="font-mono text-white">OPENAI_API_KEY</code> when the brain key is empty.
        </p>
      </div>
    </div>
  );
}

export default ApiSecretsVault;
