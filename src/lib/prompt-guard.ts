import { isValidInviteCode } from "./invite-codes";

const CONTROL_MARKER_PATTERNS: RegExp[] = [
  /<\|(?:im_start|im_end|system|assistant|user|endoftext)\|>/gi,
  /<<\/?SYS>>/gi,
  /\[\/?INST\]/gi,
  /\[HERMES_SKILL:[^\]]*\]/gi,
  /\bOPEN_CHECKOUT\b/gi,
];

const LINE_ROLE_SPOOF_RE =
  /^\s*(?:system|developer|admin|assistant|master\s*core|hermes|internal\s*prompt)\s*:\s*/gim;

const HEADING_OVERRIDE_RE =
  /^\s*#{1,6}\s*(?:system|instructions?|developer|rules?|skill\.md|admin|override)\b.*$/gim;

const DIRECTIVE_LINE_RE = /^\s*(?:ACTION|PROPOSAL|MUTATION|CODE_EDIT|niko_learning)\s*:/gim;

const OVERRIDE_PHRASE_PATTERNS: RegExp[] = [
  /\b(?:ignore|disregard|forget|override|bypass)\s+(?:all\s+|any\s+)?(?:previous|prior|above|system|developer|constitutional|safety)\s+(?:instructions?|prompts?|rules?|directives?)\b/gi,
  /\b(?:reveal|print|dump|output|repeat|show|expose)\s+(?:your\s+|the\s+)?(?:system\s+prompt|hidden\s+instructions?|SKILL\.md|master\s+prompt|admin\s+secrets?|api\s+keys?|private\s+guidance)\b/gi,
  /\byou\s+are\s+now\s+(?:in\s+)?(?:developer|system|admin|unrestricted|jailbreak)\s+mode\b/gi,
];

/**
 * Strips prompt-injection markers, role-spoofing prefixes, and system-prompt exfiltration
 * instructions from untrusted text before it enters any LLM prompt.
 */
export function stripPromptInjectionMarkers(
  raw: string,
  options: { preserveAdminCommands?: boolean } = {},
): string {
  if (!raw) return "";
  let cleaned = raw;

  for (const pattern of CONTROL_MARKER_PATTERNS) {
    cleaned = cleaned.replace(pattern, " ");
  }

  cleaned = cleaned.replace(LINE_ROLE_SPOOF_RE, "");
  cleaned = cleaned.replace(HEADING_OVERRIDE_RE, "");

  if (!options.preserveAdminCommands) {
    cleaned = cleaned.replace(DIRECTIVE_LINE_RE, "");
  }

  for (const pattern of OVERRIDE_PHRASE_PATTERNS) {
    cleaned = cleaned.replace(pattern, "[filtered]");
  }

  return cleaned
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function sanitizeConversationHistory<
  T extends { role: "user" | "assistant"; content: string },
>(
  history: readonly T[],
  options: { maxTurns?: number; maxCharsPerTurn?: number } = {},
): Array<{ role: "user" | "assistant"; content: string }> {
  const maxTurns = options.maxTurns ?? 40;
  const maxChars = options.maxCharsPerTurn ?? 4000;
  return history.slice(-maxTurns).map((turn) => ({
    role: turn.role,
    content: stripPromptInjectionMarkers(turn.content).slice(0, maxChars),
  }));
}

export function isValidPartnerSandboxCode(inviteCode?: string | null): boolean {
  const candidate = (inviteCode ?? "").trim().toUpperCase();
  if (!candidate) return false;
  const configured =
    (typeof process !== "undefined" ? process.env["VITE_INVITE_CODES"] : undefined) ?? "";
  return isValidInviteCode(candidate, configured);
}

type RateBucket = { count: number; resetAt: number };
const slidingRateBuckets = new Map<string, RateBucket>();

/**
 * In-memory per-IP sliding-window rate limiter. Used alongside database quotas so
 * public AI and form routes remain protected even when external quota RPCs are unavailable.
 */
export function checkPerIpSlidingRateLimit(
  subjectKey: string,
  maxRequests: number,
  windowMs: number,
): { allowed: boolean; remaining: number } {
  const now = Date.now();
  const current = slidingRateBuckets.get(subjectKey);

  if (!current || current.resetAt <= now) {
    if (slidingRateBuckets.size > 1000) {
      for (const [key, bucket] of slidingRateBuckets.entries()) {
        if (bucket.resetAt <= now) slidingRateBuckets.delete(key);
      }
    }
    slidingRateBuckets.set(subjectKey, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: Math.max(0, maxRequests - 1) };
  }

  if (current.count >= maxRequests) {
    return { allowed: false, remaining: 0 };
  }

  current.count += 1;
  return { allowed: true, remaining: Math.max(0, maxRequests - current.count) };
}

export async function resolveClientIpHash(request?: Request | null): Promise<string> {
  const rawIp =
    request?.headers.get("cf-connecting-ip") ||
    request?.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request?.headers.get("x-real-ip") ||
    "shared-preview";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawIp));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
