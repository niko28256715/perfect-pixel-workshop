import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-signature, x-event-name",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: corsHeaders });
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyLemonSqueezySignature(
  rawBody: string,
  signatureHeader: string,
  secret: string,
): Promise<boolean> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
  const computedHex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return timingSafeHexEqual(computedHex.toLowerCase(), signatureHeader.trim().toLowerCase());
}

function resolveTransferRate(activeLines: number): number {
  if (activeLines >= 1_000) return 45;
  if (activeLines >= 100) return 47.5;
  return 50;
}

async function dispatchWhatsAppAlert(to: string, body: string): Promise<boolean> {
  const sid = Deno.env.get("TWILIO_ACCOUNT_SID")?.trim();
  const token = Deno.env.get("TWILIO_AUTH_TOKEN")?.trim();
  const from = (
    Deno.env.get("TWILIO_WHATSAPP_NUMBER") || Deno.env.get("TWILIO_FROM_NUMBER")
  )?.trim();
  if (!sid || !token || !from || !/^\+[1-9]\d{7,14}$/.test(to)) return false;

  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(`${sid}:${token}`)}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        To: `whatsapp:${to}`,
        From: `whatsapp:${from}`,
        Body: body,
      }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

interface WalletEntry {
  id: string;
  agency_id: string;
  cleared_balance: number;
  pending_balance: number;
  free_transfers_total: number;
  free_transfers_used: number;
  is_locked: boolean;
  subscription_renews_at?: string;
  updated_at: string;
}

interface LockedLeadEntry {
  id: string;
  agency_id: string;
  lead_data: {
    name: string;
    phone: string;
    state: string;
    previous_plan?: string;
    unsubscribe_reason?: string;
  };
  is_unlocked: boolean;
  unlocked_at: string | null;
  created_at: string;
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  const secret = Deno.env.get("LEMONSQUEEZY_WEBHOOK_SECRET")?.trim();
  if (!secret) {
    return jsonResponse({ error: "LEMONSQUEEZY_WEBHOOK_SECRET is not configured." }, 503);
  }

  const signature = request.headers.get("X-Signature") ?? "";
  const rawBody = await request.text();
  if (!signature || !(await verifyLemonSqueezySignature(rawBody, signature, secret))) {
    return jsonResponse({ error: "Invalid Lemon Squeezy webhook signature." }, 401);
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "Invalid JSON payload." }, 400);
  }

  const meta = (payload["meta"] ?? {}) as Record<string, unknown>;
  const data = (payload["data"] ?? {}) as Record<string, unknown>;
  const attrs = (data["attributes"] ?? {}) as Record<string, unknown>;
  const custom = (meta["custom_data"] ?? {}) as Record<string, unknown>;
  const eventName = String(
    meta["event_name"] ?? request.headers.get("X-Event-Name") ?? "",
  ).toLowerCase();

  if (eventName && eventName !== "order_created") {
    return jsonResponse({ received: true, ignored: true, eventName });
  }

  const orderStatus = String(attrs["status"] ?? "paid").toLowerCase();
  if (orderStatus !== "paid") {
    return jsonResponse({ received: true, ignored: true, orderStatus });
  }

  const totalCents = Number(attrs["total"] ?? 0);
  const amountUsd = Number((totalCents / 100).toFixed(2));
  if (!Number.isFinite(amountUsd) || amountUsd < 500) {
    return jsonResponse({ error: "Order amount below minimum $500 settlement." }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim();
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim();
  if (!supabaseUrl || !serviceKey) {
    return jsonResponse({ error: "Supabase service credentials missing." }, 503);
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const customerEmail = String(custom["email"] ?? attrs["user_email"] ?? "")
    .trim()
    .toLowerCase();
  let tenantId = typeof custom["tenant_id"] === "string" ? custom["tenant_id"].trim() : "";

  if (!tenantId && customerEmail) {
    const { data: usersData } = await supabaseAdmin.auth.admin.listUsers();
    const matched = usersData?.users?.find((u) => u.email?.toLowerCase() === customerEmail);
    if (matched) tenantId = matched.id;
  }

  if (!tenantId) {
    return jsonResponse({ error: "Unable to resolve tenant_id or customer email." }, 400);
  }

  const orderIdentifier = String(
    attrs["identifier"] ?? attrs["order_number"] ?? data["id"] ?? `LS-${Date.now()}`,
  );
  const nowIso = new Date().toISOString();

  const [
    { data: profile },
    { data: extSetting },
    { data: walletsRow },
    { data: lockedRow },
    { data: settleRow },
  ] = await Promise.all([
    supabaseAdmin
      .from("agency_profiles")
      .select("user_id, agency_name, paid, transfers, whatsapp_closer")
      .eq("user_id", tenantId)
      .maybeSingle(),
    supabaseAdmin
      .from("app_settings")
      .select("value")
      .eq("key", `agency_ext:${tenantId}`)
      .maybeSingle(),
    supabaseAdmin.from("app_settings").select("value").eq("key", "niko_wallets_v1").maybeSingle(),
    supabaseAdmin
      .from("app_settings")
      .select("value")
      .eq("key", "niko_locked_leads_queue_v1")
      .maybeSingle(),
    supabaseAdmin
      .from("app_settings")
      .select("value")
      .eq("key", "niko_settlement_requests_v1")
      .maybeSingle(),
  ]);

  const agencyName =
    (typeof custom["agency_name"] === "string" && custom["agency_name"].trim()) ||
    profile?.agency_name ||
    "Enterprise Agency Partner";
  const extVal = (extSetting?.value ?? {}) as { activeLines?: number };
  const activeLines = Math.max(10, Number(extVal.activeLines ?? 100));
  const unitRate = resolveTransferRate(activeLines);

  const wallets = Array.isArray(walletsRow?.value) ? ([...walletsRow.value] as WalletEntry[]) : [];
  const existingWalletIdx = wallets.findIndex((w) => w.agency_id === tenantId);
  const currentWallet: WalletEntry =
    existingWalletIdx >= 0
      ? wallets[existingWalletIdx]!
      : {
          id: crypto.randomUUID(),
          agency_id: tenantId,
          cleared_balance: 0,
          pending_balance: 0,
          free_transfers_total: 10,
          free_transfers_used: Math.min(10, profile?.transfers ?? 0),
          is_locked: false,
          subscription_renews_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
          updated_at: nowIso,
        };

  const isSetupOrder = custom["payment_type"] === "setup" || (amountUsd >= 2500 && !profile?.paid);

  let unlockedCount = 0;
  let loginUrl = `${(Deno.env.get("PUBLIC_SITE_URL") || "https://niko-insurance.ai").replace(/\/+$/, "")}/agency/dashboard`;

  if (isSetupOrder) {
    // Provision isolated client workspace with Sentinel chassis and Ava outbound voice (strictly excluding Niko Master Baritone)
    if (profile) {
      await supabaseAdmin
        .from("agency_profiles")
        .update({
          paid: true,
          plan: "enterprise",
          free_quota: 10,
          avatar: "sentinel",
          agent_voice: "Ava",
          agent_name: "Ava",
          caller_voices: ["ava"],
          auto_calling: true,
          updated_at: nowIso,
        })
        .eq("user_id", tenantId);
    } else {
      await supabaseAdmin.from("agency_profiles").insert({
        user_id: tenantId,
        agency_name: agencyName,
        paid: true,
        plan: "enterprise",
        free_quota: 10,
        avatar: "sentinel",
        agent_voice: "Ava",
        agent_name: "Ava",
        caller_voices: ["ava"],
        auto_calling: true,
        updated_at: nowIso,
      });
    }

    currentWallet.free_transfers_total = 10;
    currentWallet.is_locked = false;
    currentWallet.updated_at = nowIso;

    if (customerEmail) {
      const { data: linkData } = await supabaseAdmin.auth.admin.generateLink({
        type: "magiclink",
        email: customerEmail,
        options: { redirectTo: loginUrl },
      });
      if (linkData?.properties?.action_link) {
        loginUrl = linkData.properties.action_link;
      }
    }

    if (profile?.whatsapp_closer) {
      await dispatchWhatsAppAlert(
        profile.whatsapp_closer,
        `✅ Welcome to Niko Enterprise (${agencyName})! Your $2,500 launch settled via Lemon Squeezy (10 free warm transfers, Sentinel + Ava armed). Access your Closer Deck: ${loginUrl}`,
      );
    }
  } else {
    // Prepaid wallet top-up (>= $500): credit balance, unlock Math.floor(deposit / tierRate) locked leads, clear Transfer #11 lock
    currentWallet.cleared_balance = Number((currentWallet.cleared_balance + amountUsd).toFixed(2));
    currentWallet.pending_balance = Number(
      Math.max(0, currentWallet.pending_balance - amountUsd).toFixed(2),
    );

    const queue = Array.isArray(lockedRow?.value)
      ? ([...lockedRow.value] as LockedLeadEntry[])
      : [];
    const pendingForAgency = queue
      .filter((row) => row.agency_id === tenantId && !row.is_unlocked)
      .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
    const maxUnlock = Math.floor(amountUsd / unitRate);
    const toUnlock = pendingForAgency.slice(0, maxUnlock);
    const unlockIds = new Set(toUnlock.map((r) => r.id));

    if (toUnlock.length > 0) {
      unlockedCount = toUnlock.length;
      const updatedQueue = queue.map((row) =>
        unlockIds.has(row.id) ? { ...row, is_unlocked: true, unlocked_at: nowIso } : row,
      );
      await supabaseAdmin.from("app_settings").upsert({
        key: "niko_locked_leads_queue_v1",
        value: updatedQueue as never,
        updated_at: nowIso,
      });

      const inserts = toUnlock.map((row) => ({
        agency_id: tenantId,
        user_id: tenantId,
        name: row.lead_data.name,
        phone: row.lead_data.phone,
        state: (row.lead_data.state || "TX").toUpperCase(),
        previous_plan: row.lead_data.previous_plan || null,
        unsubscribe_reason: row.lead_data.unsubscribe_reason || null,
        status: "queued",
        tcpa_consent_confirmed: true,
      }));
      await supabaseAdmin.from("agency_leads").insert(inserts);
    }

    const freeRemaining = Math.max(
      0,
      currentWallet.free_transfers_total - currentWallet.free_transfers_used,
    );
    currentWallet.is_locked = freeRemaining === 0 && currentWallet.cleared_balance < unitRate;
    currentWallet.updated_at = nowIso;

    if (!currentWallet.is_locked) {
      await supabaseAdmin
        .from("agency_profiles")
        .update({ auto_calling: true, updated_at: nowIso })
        .eq("user_id", tenantId);
    }
  }

  if (existingWalletIdx >= 0) {
    wallets[existingWalletIdx] = currentWallet;
  } else {
    wallets.unshift(currentWallet);
  }
  await supabaseAdmin.from("app_settings").upsert({
    key: "niko_wallets_v1",
    value: wallets as never,
    updated_at: nowIso,
  });

  const existingSettlements = Array.isArray(settleRow?.value)
    ? (settleRow.value as Array<Record<string, unknown>>)
    : [];
  const nextSettlements = [
    {
      id: crypto.randomUUID(),
      agency_id: tenantId,
      agency_name: agencyName,
      amount: amountUsd,
      rail: "stripe",
      reference_code: `LS-${orderIdentifier}`,
      status: "settled",
      created_at: nowIso,
      settled_at: nowIso,
      unlocked_leads_count: unlockedCount,
      whatsapp_notified: true,
    },
    ...existingSettlements,
  ].slice(0, 200);
  await supabaseAdmin.from("app_settings").upsert({
    key: "niko_settlement_requests_v1",
    value: nextSettlements as never,
    updated_at: nowIso,
  });

  // Notify SUPER_ADMIN_WHATSAPP (+94...) immediately on settled revenue
  const superAdminPhone = (
    Deno.env.get("SUPER_ADMIN_WHATSAPP") || Deno.env.get("NIKO_ADMIN_WHATSAPP")
  )?.trim();
  const baseSite = (Deno.env.get("PUBLIC_SITE_URL") || "https://niko-insurance.ai").replace(
    /\/+$/,
    "",
  );
  if (superAdminPhone) {
    await dispatchWhatsAppAlert(
      superAdminPhone,
      `💰 NIKO LEMON SQUEEZY SETTLED\nAgency: ${agencyName}\nAmount: $${amountUsd.toLocaleString()} USD (${isSetupOrder ? "Enterprise Setup" : "Prepaid Wallet Top-Up"})\nRef: LS-${orderIdentifier}\nUnlocked Leads: ${unlockedCount}\nDeck: ${baseSite}/admin?tab=approvals`,
    );
  }

  return jsonResponse({
    ok: true,
    tenantId,
    mode: isSetupOrder ? "setup_provisioned" : "wallet_credited",
    amountUsd,
    free_transfers_cap: 10,
    unlockedCount,
    workspace: isSetupOrder
      ? { chassis: "sentinel", outboundVoice: "Ava", masterBaritoneExcluded: true }
      : undefined,
  });
});
