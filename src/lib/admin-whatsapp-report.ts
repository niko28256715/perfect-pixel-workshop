const SUPER_ADMIN_WHATSAPP_DIGITS = "94741520966";

export function isSuperAdminWhatsAppReportRequest(message: string): boolean {
  const digits = message.replace(/\D/g, "");
  return (
    /\bwhats?app\b/i.test(message) &&
    /\b(?:report|summary|briefing|telemetry)\b/i.test(message) &&
    digits.includes(SUPER_ADMIN_WHATSAPP_DIGITS)
  );
}

export function buildSuperAdminWhatsAppReportUrl(report: string): string {
  const url = new URL(`https://wa.me/${SUPER_ADMIN_WHATSAPP_DIGITS}`);
  url.searchParams.set("text", report.slice(0, 1000));
  return url.toString();
}
