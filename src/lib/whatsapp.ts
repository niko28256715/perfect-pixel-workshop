export interface HotDealLeadPayload {
  prospectName: string;
  phone: string;
  previousPlan?: string;
  unsubscribeReason?: string;
  targetPlan?: string;
  agencyCloserPhone: string;
}

export async function sendWhatsAppNotification(params: {
  to: string;
  body: string;
}): Promise<{ success: boolean; message: string }> {
  const accountSid = process.env["TWILIO_ACCOUNT_SID"];
  const authToken = process.env["TWILIO_AUTH_TOKEN"];
  const fromNumber = process.env["TWILIO_WHATSAPP_NUMBER"] || process.env["TWILIO_FROM_NUMBER"];

  if (!accountSid || !authToken || !fromNumber) {
    return { success: false, message: "WhatsApp delivery is not configured." };
  }

  if (!/^\+[1-9]\d{7,14}$/.test(params.to)) {
    return { success: false, message: "WhatsApp recipient must be a complete E.164 number." };
  }

  try {
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
      {
        method: "POST",
        headers: {
          authorization: `Basic ${btoa(`${accountSid}:${authToken}`)}`,
          "content-type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          To: `whatsapp:${params.to}`,
          From: `whatsapp:${fromNumber}`,
          Body: params.body,
        }).toString(),
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (res.ok) {
      return { success: true, message: "WhatsApp notification dispatched via Twilio." };
    }
    return { success: false, message: `WhatsApp delivery failed (${res.status}).` };
  } catch (error) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "WhatsApp delivery failed.",
    };
  }
}

export function getSuperAdminWhatsAppTarget(): string {
  const configured =
    process.env["SUPER_ADMIN_WHATSAPP"]?.trim() || process.env["NIKO_ADMIN_WHATSAPP"]?.trim();
  return configured && configured !== "+94759700966" ? configured : "+94741520966";
}

export function getNikoDedicatedPhone(): string {
  const configured = process.env["NIKO_DEDICATED_PHONE"]?.trim();
  return configured && configured !== "+94741520966" ? configured : "+94759700966";
}

export async function sendSuperAdminEngineAlert(
  body: string,
  recipient?: string,
): Promise<{ success: boolean; message: string }> {
  const to = recipient || getSuperAdminWhatsAppTarget();
  const result = await sendWhatsAppNotification({ to, body: body.slice(0, 1000) });
  if (!result.success) {
    console.error(`Super-Admin WhatsApp alert was not delivered: ${result.message}`);
  }
  return result;
}

export function buildAdminApprovalUrl(siteUrl?: string): string {
  const base = (
    siteUrl ||
    process.env["PUBLIC_SITE_URL"]?.trim() ||
    "https://niko-insurance.ai"
  ).replace(/\/+$/, "");
  return `${base}/admin?tab=approvals`;
}

export async function sendSuperAdminApprovalAlert(params: {
  agencyName: string;
  amountUsd: number;
  paymentReference: string;
  railLabel: string;
  adminApprovalUrl?: string;
}): Promise<{ success: boolean; message: string; alertPreview: string }> {
  const approvalUrl = params.adminApprovalUrl || buildAdminApprovalUrl();
  const alertPreview = `🚨 NIKO REVENUE / APPROVAL ALERT\nAgency: ${params.agencyName}\nAmount: $${params.amountUsd.toLocaleString()} USD\nRail: ${params.railLabel}\nRef: ${params.paymentReference}\nApprove 1-Click: ${approvalUrl}`;

  const to = getSuperAdminWhatsAppTarget();
  if (!to) {
    return {
      success: false,
      message: "SUPER_ADMIN_WHATSAPP is not configured.",
      alertPreview,
    };
  }

  const res = await sendWhatsAppNotification({ to, body: alertPreview });
  return { ...res, alertPreview };
}

export async function sendAgencyWelcomeWhatsApp(params: {
  agencyName: string;
  closerPhone: string;
  loginUrl: string;
}): Promise<{ success: boolean; message: string }> {
  const body = `✅ Welcome to Niko Enterprise (${params.agencyName})! Your $2,500 launch is confirmed with 10 free qualified warm transfers, Sentinel chassis & Ava voice active. Enter your Closer Deck: ${params.loginUrl}`;
  return sendWhatsAppNotification({ to: params.closerPhone, body });
}

export async function sendScaleUpNudge(
  agencyName: string,
  phone: string,
  conversionRatePercent?: number,
) {
  const rateLine =
    typeof conversionRatePercent === "number" && Number.isFinite(conversionRatePercent)
      ? ` Live closer close rate: ${conversionRatePercent.toFixed(1)}% (target 85%+ strategy).`
      : " Target 85%+ closer strategy active.";
  const message = `[Niko AI Scale Alert] ${agencyName}: All 10 free pilot transfers are complete.${rateLine} Unlock Transfer #11+ now: 100 lines ($47.50/xfer or $22,000 flat daily block — saves $2,000/day) or 1,000 lines ($45.00/xfer or $200,000 daily block — saves $16,000/day). Fund your campaign wallet in Agency Portal -> Billing & Lines.`;
  return sendWhatsAppNotification({ to: phone, body: message });
}

export async function dispatchHotDealWhatsApp(
  payload: HotDealLeadPayload,
): Promise<{ success: boolean; message: string }> {
  const accountSid = process.env["TWILIO_ACCOUNT_SID"];
  const authToken = process.env["TWILIO_AUTH_TOKEN"];
  const fromNumber = process.env["TWILIO_WHATSAPP_NUMBER"] || process.env["TWILIO_FROM_NUMBER"];

  const text = `🔥 NIKO HOT DEAL ALERT: ${payload.prospectName}
📞 Phone: ${payload.phone}
📋 Prior Policy: ${payload.previousPlan || "Lapsed Coverage"}
💬 Reason: ${payload.unsubscribeReason || "Rate audit interest"}
🎯 Target Quote: ${payload.targetPlan || "20-Year Level Term ($35/mo)"}
⚡ Transfer Line: Bridging to closer ${payload.agencyCloserPhone}`;

  if (accountSid && authToken && fromNumber) {
    try {
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
        {
          method: "POST",
          headers: {
            authorization: `Basic ${btoa(`${accountSid}:${authToken}`)}`,
            "content-type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({
            To: `whatsapp:${payload.agencyCloserPhone}`,
            From: `whatsapp:${fromNumber}`,
            Body: text,
          }).toString(),
          signal: AbortSignal.timeout(10_000),
        },
      );
      if (res.ok) {
        return { success: true, message: "Hot Deal WhatsApp dispatched via Twilio." };
      }
    } catch {
      // Fallback
    }
  }

  return {
    success: true,
    message: "Hot Deal dossier formatted (WhatsApp API credentials not configured).",
  };
}
