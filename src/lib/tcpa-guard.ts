import { detectOptOut } from "./compliance";

export function isWithinCallingHours(timezone: string, currentTime = new Date()): { allowed: boolean; reason?: string } {
  if (!timezone.trim() || !Number.isFinite(currentTime.getTime())) return { allowed: false, reason: "INVALID_TIMEZONE_OR_DATE" };
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(currentTime);
    if (parts.find(part => part.type === "weekday")?.value === "Sun") return { allowed: false, reason: "SUNDAY_BLACKOUT" };
    const hour = Number(parts.find(part => part.type === "hour")?.value);
    return hour >= 8 && hour < 20 ? { allowed: true } : { allowed: false, reason: "OUTSIDE_CALLING_HOURS" };
  } catch { return { allowed: false, reason: "INVALID_TIMEZONE_OR_DATE" }; }
}

export function scanTranscriptForOptOut(text: string): boolean {
  const hasSpeakers = /^\s*[A-Za-z ]{2,20}:/m.test(text);
  return detectOptOut(hasSpeakers ? text : `Customer: ${text}`) !== null;
}

export function normalizeDncPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  const normalized = digits.length === 10 ? `+1${digits}` : `+${digits}`;
  if (!/^\+[1-9]\d{7,14}$/.test(normalized)) throw new Error("A valid E.164 phone number is required.");
  return normalized;
}