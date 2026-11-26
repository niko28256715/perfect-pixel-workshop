import type { OperationMode } from "./acquisition";
import { isPriceWaitlistObjection } from "@/lib/niko-engine";
import type { OutreachAccountRecord, OutreachChannelKind } from "@/lib/niko-platform.types";

export const AUTONOMOUS_SOCIAL_PLATFORMS = ["linkedin", "instagram", "facebook", "tiktok"] as const;

export type AutonomousSocialPlatform = (typeof AUTONOMOUS_SOCIAL_PLATFORMS)[number];

export const SOCIAL_TRIGGER_KEYWORDS = ["DEMO", "NIKO", "LINES", "PRICE"] as const;

export interface SocialProofPostDraft {
  id: string;
  platform: AutonomousSocialPlatform;
  accountIdentifier: string;
  headline: string;
  caption: string;
  ctaUrl: string;
  triggerKeyword: (typeof SOCIAL_TRIGGER_KEYWORDS)[number];
}

export interface AutonomousSocialPlan {
  enabled: boolean;
  operationMode: OperationMode;
  dayOfWeek: number;
  dailyDmsAllowed: boolean;
  connectedSocialAccounts: number;
  dailyPosts: SocialProofPostDraft[];
  monitoredKeywords: readonly string[];
  inviteDemoUrl: string;
  plansCheckoutUrl: string;
}

export interface SocialInboundEvent {
  platform: AutonomousSocialPlatform;
  senderHandle: string;
  senderName?: string;
  email?: string;
  messageText: string;
  timestamp?: string;
  baseUrl?: string;
}

export interface SocialInboundResolution {
  received: boolean;
  platform: AutonomousSocialPlatform;
  matchedKeyword: (typeof SOCIAL_TRIGGER_KEYWORDS)[number] | null;
  action:
    | "invite_demo_call"
    | "route_plans_checkout"
    | "price_waitlist_day31"
    | "objection_handled"
    | "opt_out_suppressed";
  autoReply: string;
  targetUrl: string;
  tagPriceWaitlist: boolean;
}

function normalizeInviteUrls(baseUrl: string): { inviteDemoUrl: string; plansCheckoutUrl: string } {
  const safeBase = baseUrl.trim() || "https://niko-insurance.ai";
  const inviteUrl = new URL(safeBase);
  inviteUrl.pathname = "/";
  inviteUrl.searchParams.set("invite", "NIKO2026");

  const plansUrl = new URL(safeBase);
  plansUrl.pathname = "/plans";
  plansUrl.search = "";

  return {
    inviteDemoUrl: inviteUrl.toString(),
    plansCheckoutUrl: plansUrl.toString(),
  };
}

function isSocialPlatform(channel: OutreachChannelKind): channel is AutonomousSocialPlatform {
  return (
    channel === "linkedin" ||
    channel === "instagram" ||
    channel === "facebook" ||
    channel === "tiktok"
  );
}

const DAILY_PROOF_TEMPLATES: Record<
  AutonomousSocialPlatform,
  {
    headline: string;
    buildCaption: (inviteUrl: string) => string;
    keyword: "DEMO" | "LINES" | "NIKO" | "PRICE";
  }
> = {
  linkedin: {
    headline: "How IMOs convert 2-year aged term life CSVs into live transfers",
    keyword: "DEMO",
    buildCaption: (inviteUrl) =>
      `Most life agencies sit on 5,000+ lapsed policies while closers wait for inbound transfers. At 60 dials/line/day with <1.5s AMD drop and 8 AM–8 PM Mon–Sat TCPA fencing, 100 lines recover ~480 warm transfers/day. Comment DEMO or test the 3–5 min live AI closer call: ${inviteUrl}`,
  },
  instagram: {
    headline: "10 Free Qualified Warm Transfers Proof Reel",
    keyword: "NIKO",
    buildCaption: (inviteUrl) =>
      `Only pay when a warm prospect talks >20s with your closer ($50 standard, $47.50 at 100 lines, $45 at 1,000 lines). Comment NIKO for our private invite link (${inviteUrl}) + 10 free live transfers.`,
  },
  facebook: {
    headline: "Zero wasted dialing hours · Automated DNC & NAIC 570 scrub",
    keyword: "LINES",
    buildCaption: (inviteUrl) =>
      `Drop any aged policyholder CSV, scrub Federal DNC + NAIC 570 automatically, and dial across 10–1,000 self-serve lines. Comment LINES to test the live browser closer: ${inviteUrl}`,
  },
  tiktok: {
    headline: "Live AI Closer Roleplay: Turning 'We Already Got Covered' into a Warm Transfer",
    keyword: "PRICE",
    buildCaption: (inviteUrl) =>
      `Watch how Niko handles real life insurance objections in <2 seconds and bridges ready buyers straight to licensed closers. Comment PRICE or tap ${inviteUrl} to run the live closer call.`,
  },
};

/** Builds the daily autonomous LinkedIn, Instagram, Facebook & TikTok operating plan for aggressive scale mode. */
export function buildAutonomousSocialPlan(input: {
  operationMode: OperationMode;
  accounts: OutreachAccountRecord[];
  baseUrl: string;
  dayOfWeek: number;
}): AutonomousSocialPlan {
  const { inviteDemoUrl, plansCheckoutUrl } = normalizeInviteUrls(input.baseUrl);
  const activeSocial = input.accounts.filter(
    (acc) => acc.status === "active" && isSocialPlatform(acc.channel),
  );
  const enabled =
    input.operationMode === "aggressive_scale" || input.operationMode === "hyper_aggressive";

  const seenPlatforms = new Set<AutonomousSocialPlatform>();
  const dailyPosts: SocialProofPostDraft[] = [];

  if (enabled) {
    for (const acc of activeSocial) {
      if (!isSocialPlatform(acc.channel) || seenPlatforms.has(acc.channel)) continue;
      seenPlatforms.add(acc.channel);
      const tpl = DAILY_PROOF_TEMPLATES[acc.channel];
      dailyPosts.push({
        id: `post-${acc.channel}`,
        platform: acc.channel,
        accountIdentifier: acc.identifier,
        headline: tpl.headline,
        caption: tpl.buildCaption(inviteDemoUrl),
        ctaUrl: inviteDemoUrl,
        triggerKeyword: tpl.keyword,
      });
    }
  }

  return {
    enabled,
    operationMode: input.operationMode,
    dayOfWeek: input.dayOfWeek,
    // Social DMs & proof posts run 7 days/week while Sunday blocks phone dials strictly
    dailyDmsAllowed: enabled && activeSocial.length > 0,
    connectedSocialAccounts: activeSocial.length,
    dailyPosts,
    monitoredKeywords: SOCIAL_TRIGGER_KEYWORDS,
    inviteDemoUrl,
    plansCheckoutUrl,
  };
}

const BUYER_READY_PATTERN =
  /\b(?:ready to start|sign me up|send checkout|checkout link|activate|let'?s do it|buy now|start now|2,?500 setup|launch now)\b/i;

const ROBOTIC_OR_TCPA_PATTERN =
  /\b(?:robotic|sound like ai|tcpa|dnc|compliance|legal|recording|sunday)\b/i;
const SOCIAL_OPT_OUT_PATTERN =
  /\b(?:stop|unsubscribe|remove me|do not contact|don't contact|opt out)\b/i;

/** Processes inbound LinkedIn/Instagram/Facebook/TikTok DM or comment keyword triggers (DEMO, NIKO, LINES, PRICE). */
export function processSocialInboundEvent(event: SocialInboundEvent): SocialInboundResolution {
  const { inviteDemoUrl, plansCheckoutUrl } = normalizeInviteUrls(
    event.baseUrl ?? "https://niko-insurance.ai",
  );
  const upper = event.messageText.trim().toUpperCase();
  const handle = event.senderHandle.startsWith("@") ? event.senderHandle : `@${event.senderHandle}`;

  const matchedKeyword =
    SOCIAL_TRIGGER_KEYWORDS.find((kw) => new RegExp(`\\b${kw}\\b`, "i").test(upper)) ?? null;

  if (SOCIAL_OPT_OUT_PATTERN.test(event.messageText)) {
    return {
      received: true,
      platform: event.platform,
      matchedKeyword: null,
      action: "opt_out_suppressed",
      autoReply: "",
      targetUrl: "",
      tagPriceWaitlist: false,
    };
  }

  if (isPriceWaitlistObjection(event.messageText)) {
    return {
      received: true,
      platform: event.platform,
      matchedKeyword,
      action: "price_waitlist_day31",
      autoReply: `Got it ${handle} — if $2,500 Month-1 doesn't fit right now, I've tagged your agency for our Day-31 Basic tier ($50/transfer at 10 lines). Whenever you want to calculate ROI live, run the 3–5 min closer briefing here: ${inviteDemoUrl}`,
      targetUrl: inviteDemoUrl,
      tagPriceWaitlist: true,
    };
  }

  if (BUYER_READY_PATTERN.test(event.messageText)) {
    return {
      received: true,
      platform: event.platform,
      matchedKeyword,
      action: "route_plans_checkout",
      autoReply: `Awesome ${handle} — lock in your $2,500 Month-1 Enterprise Launch (up to 1,000 lines, 10 Free Warm Transfers, 14-Day Guarantee) directly here: ${plansCheckoutUrl}`,
      targetUrl: plansCheckoutUrl,
      tagPriceWaitlist: false,
    };
  }

  if (ROBOTIC_OR_TCPA_PATTERN.test(event.messageText)) {
    return {
      received: true,
      platform: event.platform,
      matchedKeyword,
      action: "objection_handled",
      autoReply: `${handle}, every outbound call enforces strict 8 AM–8 PM recipient local time (0 dials on Sunday), Federal DNC + instant verbal opt-out scrub, and <2s natural voice latency. Hear it handle a live objection yourself: ${inviteDemoUrl}`,
      targetUrl: inviteDemoUrl,
      tagPriceWaitlist: false,
    };
  }

  return {
    received: true,
    platform: event.platform,
    matchedKeyword: matchedKeyword ?? "DEMO",
    action: "invite_demo_call",
    autoReply: `Hey ${handle}! Here's your private invite to speak with Niko live for 3–5 minutes and run your agency's transfer math (100 lines = $47.50/xfer, 1,000 lines = $45/xfer): ${inviteDemoUrl} — ready to activate now? ${plansCheckoutUrl}`,
    targetUrl: inviteDemoUrl,
    tagPriceWaitlist: false,
  };
}
