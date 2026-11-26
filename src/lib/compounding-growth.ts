import type { OutreachAccountRecord } from "./niko-platform.types";

export const GMAIL_POOL_CAP = 11;
export const DEFAULT_GMAIL_CAP = 25;
export const MAX_GMAIL_CAP = 75;
export const LINKEDIN_CAP = 25;

export function validateInboxAddition(accounts: OutreachAccountRecord[], channel: string, identifier: string) {
  if (accounts.some(a => a.channel === channel && a.identifier.toLowerCase() === identifier.trim().toLowerCase())) throw new Error("This account is already in the pool.");
  if (channel === "gmail" && accounts.filter(a => a.channel === "gmail").length >= GMAIL_POOL_CAP) throw new Error("The Gmail pool is limited to 11 inboxes.");
  if (channel === "gmail" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier)) throw new Error("Enter a valid Gmail or Workspace email.");
}

export function validatedDailyCap(channel: string, requested?: number) {
  const cap = requested ?? (channel === "gmail" ? DEFAULT_GMAIL_CAP : LINKEDIN_CAP);
  const max = channel === "gmail" ? MAX_GMAIL_CAP : LINKEDIN_CAP;
  if (!Number.isInteger(cap) || cap < 1 || cap > max) throw new Error(`This channel supports 1–${max} actions per day. Provider restrictions may be lower.`);
  return cap;
}

export function nextInbox(accounts: OutreachAccountRecord[], afterId?: string) {
  const eligible = accounts.filter(a => a.channel === "gmail" && a.status === "active" && a.bounce_rate <= 3 && a.sent_today < Math.min(a.daily_limit, MAX_GMAIL_CAP));
  if (!eligible.length) return null;
  const index = eligible.findIndex(a => a.id === afterId);
  return eligible[(index + 1) % eligible.length] ?? null;
}

export function sendJitterMs(random = Math.random()) {
  return Math.round((45 + Math.max(0, Math.min(1, random)) * 135) * 1000);
}

export interface HookMetric { id: string; sent: number; replies: number; createdAt: string; status: "active" | "deprecated" }
export function evaluateDailyHooks(hooks: HookMetric[], now = new Date()) {
  return hooks.map(hook => {
    const mature = now.getTime() - Date.parse(hook.createdAt) >= 86_400_000 && hook.sent >= 100;
    const replyRate = hook.sent > 0 ? hook.replies / hook.sent : 0;
    return { ...hook, replyRate, status: mature && replyRate < 0.02 ? "deprecated" as const : hook.status, variantEligible: mature && replyRate >= 0.02 && hook.status === "active" };
  });
}

export function buildPersonaHookPrompt(persona: "principal" | "solo", niche: string, facts: string, demoUrl: string) {
  return `Write a unique two-sentence permission-respecting outreach hook for a U.S. ${niche} ${persona === "principal" ? "agency principal or IMO; focus on producer idle time and carrier chargebacks" : "independent producer; focus on dialing burnout and warm handoffs"}. Use only verified facts: ${facts}. Describe 8% aged lead recovery as a benchmark, never a guarantee. Mention the $2,500 launch including 10 qualified pilot transfers, not a free service. Invite: ${demoUrl}. No fabricated contact details or savings claims. Include opt-out handling in the campaign.`;
}

export function scaleDirective(settledRevenueCents: number) {
  if (settledRevenueCents < 250_000) return null;
  return { requiresApproval: true as const, title: "Scale to 50 Workspace Domains + Paid Demo Ads", whatsapp: { to: "+94741520966", body: "NIKO: verified settled revenue reached $2,500. Review the scale directive in the admin approvals desk; no domains or ads have been purchased." } };
}