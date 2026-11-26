import type { OperationMode } from "./acquisition";
import { isPriceWaitlistObjection } from "@/lib/niko-engine";
import type { OutreachAccountRecord, ProspectRecordDb } from "@/lib/niko-platform.types";
import { withSelfHealing } from "@/lib/self-healing-watchdog";

export const AGGRESSIVE_TOUCH_TARGETS = {
  minDailyTouches: 2_500,
  maxDailyTouches: 10_000,
  retargetingDelayMs: 2 * 60 * 60 * 1_000, // 2 hours
} as const;

export const HYPER_AGGRESSIVE_TOUCH_TARGETS = {
  minDailyTouches: 5_000,
  maxDailyTouches: 25_000,
  retargetingDelayMs: 30 * 60 * 1_000, // 30 minutes
  concurrencyMultiplier: 2.5,
} as const;

export interface ExternalSenderPoolInput {
  provider: "smartlead" | "instantly" | "google_workspace";
  accountCount: number;
  dailyLimitPerAccount: number;
}

export interface OutreachCapacityReport {
  operationMode: OperationMode;
  activeEmailInboxes: number;
  activeSocialWorkers: number;
  nativeDailyCapacity: number;
  externalPoolCapacity: number;
  combinedDailyTouchCapacity: number;
  concurrencyMultiplier: number;
  acceleratedTouchCapacity: number;
  retargetingDelayMinutes: number;
  callingHoursLocal: "08:00-20:00";
  meetsAggressiveScaleTarget: boolean;
  sundayPhoneBlackoutActive: boolean;
  phoneCallsAllowed: boolean;
  emailAndSocialBlitzAllowed: boolean;
}

export interface BehavioralTouchEvent {
  prospectId: string;
  contactName: string;
  agencyName: string;
  email: string;
  linkedinHandle?: string;
  socialHandle?: string;
  openedEmailAt?: string;
  visitedInviteAt?: string;
  demoCallStarted: boolean;
  optedOut?: boolean;
  inPriceWaitlist?: boolean;
}

export interface BehavioralRetargetingAction {
  prospectId: string;
  contactName: string;
  agencyName: string;
  email: string;
  linkedinHandle?: string;
  socialHandle?: string;
  triggerReason:
    | "invite_visit_no_call_2h"
    | "email_open_no_call_2h"
    | "invite_visit_no_call_30m"
    | "email_open_no_call_30m";
  channels: ["email", "linkedin"] | ["email", "linkedin", "social_dm"];
  sequenceSteps?: string[];
  subject: string;
  emailBody: string;
  linkedinDmBody: string;
  socialDmBody?: string;
  inviteUrl: string;
}

export interface EnrichedAgencyProspectDraft {
  sourceUrl: string;
  agencyName: string;
  principalName: string;
  organizationType: "IMO" | "FMO" | "Life/Health Agency";
  niche: string;
  email?: string;
  phone?: string;
  states: string[];
  tag: "warm" | "price_waitlist";
  needsSipTrunk?: boolean;
  outcomeSummary: string;
}

function buildInviteUrl(baseUrl: string): string {
  const url = new URL(baseUrl.trim() || "https://niko-insurance.ai/");
  url.pathname = "/";
  url.searchParams.set("invite", "NIKO2026");
  return url.toString();
}

/** Validates public HTTPS URL strictly to block loopback, link-local, or private network SSRF targets. */
export function assertPublicHttpsProspectUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Prospect URL must be a valid public HTTPS URL.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("Only public HTTPS prospect URLs are allowed.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Embedded URL credentials are not permitted.");
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "::1" ||
    host.startsWith("fe80:") ||
    host.startsWith("fc") ||
    host.startsWith("fd") ||
    /^(?:127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host)
  ) {
    throw new Error("Private, loopback, or internal network URLs are blocked.");
  }
  return parsed;
}

/** Rotates across unlimited active N-Gmail / Google Workspace / sending accounts with lowest send load first. */
export function rotateUnlimitedSendingPool(
  accounts: OutreachAccountRecord[],
): OutreachAccountRecord | null {
  const eligible = accounts
    .filter(
      (acc) =>
        acc.channel === "gmail" &&
        acc.status === "active" &&
        acc.bounce_rate <= 3 &&
        acc.sent_today < acc.daily_limit,
    )
    .sort((a, b) => a.sent_today - b.sent_today);
  return eligible[0] ?? null;
}

/** Computes total daily multi-channel capacity across unlimited N-Gmail, Social, and Smartlead/Instantly pools. */
export function buildOutreachSchedule(input: {
  dayOfWeek: number;
  operationMode: OperationMode;
  accounts: OutreachAccountRecord[];
  externalPools?: ExternalSenderPoolInput[];
}): OutreachCapacityReport {
  if (!Number.isInteger(input.dayOfWeek) || input.dayOfWeek < 0 || input.dayOfWeek > 6) {
    throw new RangeError("dayOfWeek must be an integer between 0 (Sunday) and 6 (Saturday).");
  }

  const activeEmail = input.accounts.filter(
    (acc) => acc.channel === "gmail" && acc.status === "active" && acc.bounce_rate <= 3,
  );
  const activeSocial = input.accounts.filter(
    (acc) => acc.channel !== "gmail" && acc.status === "active",
  );

  const nativeDailyCapacity = [...activeEmail, ...activeSocial].reduce(
    (sum, acc) => sum + Math.max(0, acc.daily_limit),
    0,
  );

  const externalPoolCapacity = (input.externalPools ?? []).reduce(
    (sum, pool) => sum + Math.max(0, pool.accountCount) * Math.max(0, pool.dailyLimitPerAccount),
    0,
  );

  const combinedDailyTouchCapacity = nativeDailyCapacity + externalPoolCapacity;
  const sundayPhoneBlackoutActive = input.dayOfWeek === 0;
  const isHyper = input.operationMode === "hyper_aggressive";
  const concurrencyMultiplier = isHyper
    ? HYPER_AGGRESSIVE_TOUCH_TARGETS.concurrencyMultiplier
    : input.operationMode === "aggressive_scale"
      ? 1.5
      : 1;
  const acceleratedTouchCapacity = isHyper
    ? Math.round(combinedDailyTouchCapacity * concurrencyMultiplier)
    : combinedDailyTouchCapacity;

  return {
    operationMode: input.operationMode,
    activeEmailInboxes: activeEmail.length,
    activeSocialWorkers: activeSocial.length,
    nativeDailyCapacity,
    externalPoolCapacity,
    combinedDailyTouchCapacity,
    concurrencyMultiplier,
    acceleratedTouchCapacity,
    retargetingDelayMinutes: isHyper ? 30 : 120,
    callingHoursLocal: "08:00-20:00",
    meetsAggressiveScaleTarget:
      (input.operationMode === "aggressive_scale" &&
        combinedDailyTouchCapacity >= AGGRESSIVE_TOUCH_TARGETS.minDailyTouches) ||
      (isHyper && acceleratedTouchCapacity >= AGGRESSIVE_TOUCH_TARGETS.minDailyTouches),
    sundayPhoneBlackoutActive,
    phoneCallsAllowed: !sundayPhoneBlackoutActive,
    // Email & Social blitz continues cleanly 7 days/week whenever accounts are active
    emailAndSocialBlitzAllowed:
      activeEmail.length + activeSocial.length > 0 || externalPoolCapacity > 0,
  };
}

/**
 * Behavioral Retargeting Webhook Evaluator:
 * - Standard Aggressive Scale: queues Email + LinkedIn after 2 hours without launching the live closer call.
 * - HYPER-AGGRESSIVE Mode: triggers 30-minute multi-touch sequence (Email -> LinkedIn DM -> Social Comment/DM).
 */
export function evaluateBehavioralRetargeting(
  events: BehavioralTouchEvent[],
  now = new Date(),
  baseUrl = "https://niko-insurance.ai/",
  options?: { operationMode?: OperationMode },
): BehavioralRetargetingAction[] {
  const inviteUrl = buildInviteUrl(baseUrl);
  const nowMs = now.getTime();
  const actions: BehavioralRetargetingAction[] = [];
  const isHyper = options?.operationMode === "hyper_aggressive";
  const delayMs = isHyper
    ? HYPER_AGGRESSIVE_TOUCH_TARGETS.retargetingDelayMs
    : AGGRESSIVE_TOUCH_TARGETS.retargetingDelayMs;

  for (const ev of events) {
    if (ev.demoCallStarted || ev.optedOut || ev.inPriceWaitlist) continue;
    const visitMs = ev.visitedInviteAt ? Date.parse(ev.visitedInviteAt) : Number.NaN;
    const openMs = ev.openedEmailAt ? Date.parse(ev.openedEmailAt) : Number.NaN;

    const visitStale = Number.isFinite(visitMs) && nowMs - visitMs >= delayMs;
    const openStale = Number.isFinite(openMs) && nowMs - openMs >= delayMs;

    if (!visitStale && !openStale) continue;

    const triggerReason = isHyper
      ? visitStale
        ? "invite_visit_no_call_30m"
        : "email_open_no_call_30m"
      : visitStale
        ? "invite_visit_no_call_2h"
        : "email_open_no_call_2h";
    const firstName = ev.contactName.trim().split(/\s+/)[0] || "there";

    actions.push({
      prospectId: ev.prospectId,
      contactName: ev.contactName,
      agencyName: ev.agencyName,
      email: ev.email,
      ...(ev.linkedinHandle ? { linkedinHandle: ev.linkedinHandle } : {}),
      ...(ev.socialHandle ? { socialHandle: ev.socialHandle } : {}),
      triggerReason,
      channels: isHyper ? ["email", "linkedin", "social_dm"] : ["email", "linkedin"],
      ...(isHyper
        ? {
            sequenceSteps: ["Email (0m)", "LinkedIn DM (+10m)", "Social Comment/DM (+20m)"],
            socialDmBody: `Hey ${firstName}, dropped your private 10-free-transfer link for ${ev.agencyName} — hear the live closer calculate your daily transfer ROI in 3 min: ${inviteUrl}`,
          }
        : {}),
      subject: `${ev.agencyName}: 10 free live warm transfers waiting on Niko`,
      emailBody: `Hi ${firstName} — noticed ${ev.agencyName} checked out our private partner invite earlier but hasn't tested the live AI closer call yet. It takes 3 minutes in the browser to calculate your exact daily transfer volume (100 lines = $47.50/xfer, 1,000 lines = $45/xfer) before unlocking $2,500 Month-1 Launch: ${inviteUrl}`,
      linkedinDmBody: `Hey ${firstName}, saw you opened our Niko overview for ${ev.agencyName}. Test the live closer call directly here (takes 3 min, zero setup needed): ${inviteUrl}`,
      inviteUrl,
    });
  }

  return actions;
}

const US_STATE_CODES = new Set([
  "AL",
  "AK",
  "AZ",
  "AR",
  "CA",
  "CO",
  "CT",
  "DE",
  "FL",
  "GA",
  "HI",
  "ID",
  "IL",
  "IN",
  "IA",
  "KS",
  "KY",
  "LA",
  "ME",
  "MD",
  "MA",
  "MI",
  "MN",
  "MS",
  "MO",
  "MT",
  "NE",
  "NV",
  "NH",
  "NJ",
  "NM",
  "NY",
  "NC",
  "ND",
  "OH",
  "OK",
  "OR",
  "PA",
  "RI",
  "SC",
  "SD",
  "TN",
  "TX",
  "UT",
  "VT",
  "VA",
  "WA",
  "WV",
  "WI",
  "WY",
]);

const JINA_COOKIE_BANNER_RE =
  /(?:we use cookies|cookie policy|cookie settings|accept all cookies|manage consent|privacy preference center|do not sell my personal information|gdpr)[\s\S]{0,600}?(?:accept|decline|save preferences|user id|continue|$)/gi;

const MISSING_SIP_SIGNAL_RE =
  /\b(?:no sip|need(?:s| a)? sip|don't have(?: a)? sip|without sip|ringcentral|five9|no twilio|no telnyx|lend sip|sip waitlist)\b/i;

/** Parses fetched r.jina.ai markdown from an IMO/FMO/Insurance agency page into a clean prospect draft. */
export function parseJinaEnrichedProspect(
  markdown: string,
  sourceUrl: string,
): EnrichedAgencyProspectDraft {
  const safeUrl = assertPublicHttpsProspectUrl(sourceUrl);
  const text = markdown.replace(JINA_COOKIE_BANNER_RE, "\n").trim();
  const titleMatch = text.match(/^\s*(?:Title:\s*|#\s+)(.+)$/m);
  const rawHeadline = (titleMatch?.[1] ?? safeUrl.hostname.replace(/^www\./, "")).trim();
  const agencyName =
    rawHeadline
      .split(/[|\-–—]/)[0]
      ?.trim()
      .slice(0, 140) || safeUrl.hostname;

  const emailMatch = text.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i);
  const phoneMatch = text.match(/(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/);
  const principalMatch = text.match(
    /(?:Founder|CEO|Principal|President|Managing Partner|Director)[: \t-]+([A-Z][a-z]+(?:[ \t]+[A-Z][a-z]+){1,2})/,
  );

  const orgType: EnrichedAgencyProspectDraft["organizationType"] = /\bIMO\b/i.test(text)
    ? "IMO"
    : /\bFMO\b/i.test(text)
      ? "FMO"
      : "Life/Health Agency";

  const niche = /final expense/i.test(text)
    ? "Final Expense"
    : /iul|indexed universal/i.test(text)
      ? "IUL"
      : /mortgage protection/i.test(text)
        ? "Mortgage Protection"
        : /health|medicare/i.test(text)
          ? "Health & Medicare"
          : "Term Life";

  const stateMatches = text.match(/\b[A-Z]{2}\b/g) ?? [];
  const states = [...new Set(stateMatches.filter((s) => US_STATE_CODES.has(s)))].slice(0, 12);

  const hitBudgetWaitlist = isPriceWaitlistObjection(text);
  const needsSipTrunk = MISSING_SIP_SIGNAL_RE.test(text);

  return {
    sourceUrl: safeUrl.toString(),
    agencyName,
    principalName: principalMatch?.[1]?.trim() || `${agencyName} Principal`,
    organizationType: orgType,
    niche,
    ...(emailMatch?.[0] ? { email: emailMatch[0].toLowerCase() } : {}),
    ...(phoneMatch?.[0] ? { phone: phoneMatch[0] } : {}),
    states: states.length > 0 ? states : ["TX", "FL"],
    tag: hitBudgetWaitlist ? "price_waitlist" : "warm",
    ...(needsSipTrunk ? { needsSipTrunk: true } : {}),
    outcomeSummary: `Enriched ${orgType} via r.jina.ai (${safeUrl.hostname}) · Niche: ${niche} · States: ${(states.length ? states : ["TX"]).join(", ")}`,
  };
}

/** Fetches markdown via https://r.jina.ai/<public-https-url> and converts into a ProspectRecordDb entry. */
export async function fetchJinaEnrichedAgencyProspect(targetUrl: string): Promise<{
  draft: EnrichedAgencyProspectDraft;
  prospectRecord: ProspectRecordDb;
  markdownExcerpt: string;
}> {
  const safeUrl = assertPublicHttpsProspectUrl(targetUrl);
  const markdown = await withSelfHealing(
    {
      scope: "scraper",
      operation: "jina_enrich",
      maxAttempts: 2,
      baseDelayMs: 300,
    },
    async () => {
      const res = await fetch(`https://r.jina.ai/${safeUrl.toString()}`, {
        headers: { Accept: "text/markdown, text/plain" },
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) {
        throw new Error(`r.jina.ai enricher returned HTTP ${res.status}.`);
      }
      const body = (await res.text()).trim();
      if (!body) {
        throw new Error("r.jina.ai returned empty page content.");
      }
      return body;
    },
  );

  const draft = parseJinaEnrichedProspect(markdown, safeUrl.toString());
  const prospectRecord: ProspectRecordDb = {
    id: crypto.randomUUID(),
    visitor_name: draft.principalName,
    agency_name: draft.agencyName,
    niche: draft.niche,
    ...(draft.phone ? { phone_number: draft.phone } : {}),
    ...(draft.email ? { email: draft.email } : {}),
    source: "outreach",
    tag: draft.tag,
    outcome_summary: draft.outcomeSummary,
    duration_seconds: 0,
    created_at: new Date().toISOString(),
  };

  return {
    draft,
    prospectRecord,
    markdownExcerpt: markdown.slice(0, 2000),
  };
}

/** Normalizes Smartlead / Instantly external campaign webhook payloads for unified monitoring. */
export function normalizeExternalCampaignWebhook(payload: {
  provider: "smartlead" | "instantly";
  eventType: string;
  leadEmail: string;
  agencyName?: string;
  leadName?: string;
  replyText?: string;
}): {
  provider: "smartlead" | "instantly";
  leadEmail: string;
  agencyName: string;
  leadName: string;
  routeToPriceWaitlist: boolean;
  routeToSipWaitlist: boolean;
  retargetingCandidate: boolean;
} {
  const replyText = payload.replyText?.trim() ?? "";
  const routeToPriceWaitlist = replyText ? isPriceWaitlistObjection(replyText) : false;
  const routeToSipWaitlist = replyText ? MISSING_SIP_SIGNAL_RE.test(replyText) : false;
  const normalizedEvent = payload.eventType.trim().toLowerCase();
  const retargetingCandidate =
    normalizedEvent === "email_opened" ||
    normalizedEvent === "link_clicked" ||
    normalizedEvent === "opened";

  return {
    provider: payload.provider,
    leadEmail: payload.leadEmail.trim().toLowerCase(),
    agencyName: payload.agencyName?.trim() || "Insurance Agency Prospect",
    leadName: payload.leadName?.trim() || payload.leadEmail.split("@")[0] || "Principal",
    routeToPriceWaitlist,
    routeToSipWaitlist,
    retargetingCandidate,
  };
}
