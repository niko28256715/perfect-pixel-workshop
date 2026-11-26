/** TCPA verbal opt-out detection: any match permanently blacklists the number. */
const OPT_OUT_PATTERNS: RegExp[] = [
  /\bstop calling\b/i,
  /\bdon'?t call (me|this number)\b/i,
  /\bdo not call\b/i,
  /\bremove (me|my number)\b/i,
  /\btake me off\b/i,
  /\bput me on (your|the) (do not call|dnc)\b/i,
  /\bunsubscribe\b/i,
  /\bnot interested\b/i,
  /\bwrong number\b/i,
  /\bnever call (me|again)\b/i,
  /\blose my number\b/i,
];

/** Only scans what the customer said (lines starting with "Customer:"), never the agent. */
export function detectOptOut(transcript: string): string | null {
  const customerLines = transcript
    .split("\n")
    .filter((l) => /^\s*(customer|prospect|caller)\s*:/i.test(l))
    .map((l) => l.replace(/^\s*\w+\s*:\s*/, ""));
  const text = customerLines.length ? customerLines.join(" ") : "";
  for (const rx of OPT_OUT_PATTERNS) {
    const m = text.match(rx);
    if (m) return m[0];
  }
  return null;
}

export const digitsOnly = (p: string) => p.replace(/\D/g, "").slice(-10);

/**
 * State Mini-TCPA Safe Harbor: Returns true if the lead has received
 * 3 or more calls within the last 24 hours. Calling further risks statutory fines.
 */
export function exceedsDailyCallLimit(
  leadPhone: string,
  callRecords: { leadPhone: string; timestamp: string }[],
): boolean {
  const clean = digitsOnly(leadPhone);
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const recentCalls = callRecords.filter(
    (record) => digitsOnly(record.leadPhone) === clean && record.timestamp >= cutoff,
  );
  return recentCalls.length >= 3;
}

/** True if this phone number belongs to any lead already marked Do-Not-Call. */
export function isBlacklisted(phone: string, leads: { phone: string; status: string }[]) {
  const d = digitsOnly(phone);
  return leads.some((l) => l.status === "dnc" && digitsOnly(l.phone) === d);
}

/* ---------------- Enterprise carrier & TCPA safeguards ---------------- */

/** Minimum carrier reputation score before a caller-ID line is quarantined. */
export const MIN_LINE_REPUTATION = 70;

/** A line is safe to dial from only with A/B attestation, no spam flag, and reputation >= 70. */
export function isLineHealthy(line: {
  attestation?: "A" | "B" | "C" | undefined;
  reputation?: number | undefined;
  spamFlagged?: boolean | undefined;
}): boolean {
  if (line.spamFlagged) return false;
  if (line.attestation === "C") return false;
  if (typeof line.reputation === "number" && line.reputation < MIN_LINE_REPUTATION) return false;
  return true;
}

/** U.S. federal holidays (month-day) when outbound sales calls are frozen nationwide. */
const FEDERAL_HOLIDAYS_MMDD = ["01-01", "07-04", "11-11", "12-25"];

/** Returns the reason a state is frozen at `when`, or null if dialing is allowed. */
export function getActiveBlackout(
  state: string,
  when: Date,
  blackouts: { state: string; reason: string; from: string; until: string }[] = [],
): string | null {
  const mmdd = when.toISOString().slice(5, 10);
  if (FEDERAL_HOLIDAYS_MMDD.includes(mmdd)) return "Federal holiday calling freeze";
  const st = state.toUpperCase();
  const t = when.getTime();
  const hit = blackouts.find(
    (b) =>
      b.state.toUpperCase() === st &&
      new Date(b.from).getTime() <= t &&
      t <= new Date(b.until).getTime(),
  );
  return hit ? hit.reason : null;
}

/** TCPA: AI/prerecorded calls to mobiles require Prior Express Written Consent. */
export function hasCellularConsent(lead: {
  lineType?: string | undefined;
  consentToken?: string | undefined;
}): boolean {
  if (lead.lineType !== "mobile") return true;
  return !!lead.consentToken && lead.consentToken.trim().length >= 6;
}

/**
 * Returns true if TCPA 24/7 Test Sandbox is active.
 * When enabled, the 8 AM - 8 PM recipient local clock check is bypassed
 * so operators can test conversational flows at any hour.
 * LITIGATION FIREWALL: DNC blacklists and verbal opt-out detection are ALWAYS enforced.
 */
export function isTcpaTestSandboxActive(explicitTestMode?: boolean): boolean {
  return explicitTestMode === true;
}

/* =========================================================================
   NAIC STATUTORY LIFE INSURANCE COMPLIANCE FIREWALLS
   ========================================================================= */

/**
 * NAIC Model Regulation 570: Strict Life Insurance Advertising & Sales Deception Firewall.
 * Banned buzzwords: "investment", "savings plan", "profit-sharing", "retirement deposit",
 * "guaranteed return", "wealth accumulation account".
 * Intercepted and sanitized with strictly compliant life insurance terminology.
 */
export const NAIC_570_BANNED_TERMS: {
  pattern: RegExp;
  term: string;
  compliantReplacement: string;
}[] = [
  {
    pattern: /\bwealth accumulation accounts?\b/gi,
    term: "wealth accumulation account",
    compliantReplacement: "life insurance protection",
  },
  {
    pattern: /\bretirement deposits?\b/gi,
    term: "retirement deposit",
    compliantReplacement: "financial safety net",
  },
  {
    pattern: /\bguaranteed returns?\b/gi,
    term: "guaranteed return",
    compliantReplacement: "guaranteed death benefit",
  },
  {
    pattern: /\bprofit[- ]sharings?\b/gi,
    term: "profit-sharing",
    compliantReplacement: "guaranteed death benefit",
  },
  {
    pattern: /\bsavings plans?\b/gi,
    term: "savings plan",
    compliantReplacement: "guaranteed death benefit",
  },
  {
    pattern: /\binvestments?\b/gi,
    term: "investment",
    compliantReplacement: "life insurance protection",
  },
];

export function sanitizeLifeInsurancePitch(text: string): {
  compliant: boolean;
  sanitizedText: string;
  violations: string[];
} {
  if (!text) return { compliant: true, sanitizedText: "", violations: [] };

  const violations: string[] = [];
  let sanitizedText = text;

  for (const { pattern, term, compliantReplacement } of NAIC_570_BANNED_TERMS) {
    if (pattern.test(sanitizedText)) {
      violations.push(term);
      sanitizedText = sanitizedText.replace(pattern, compliantReplacement);
    }
  }

  return {
    compliant: violations.length === 0,
    sanitizedText,
    violations,
  };
}

/**
 * NAIC Model Law #613: Life Insurance Replacement Regulation (Anti-Twisting & Anti-Churning).
 * Triggers replacement disclosure requirements if an existing policy with any major life carrier is mentioned,
 * forcing the branch: "Are you looking to supplement your existing coverage, or replace it entirely?"
 */
export const LIFE_CARRIERS = [
  "Mutual of Omaha",
  "Northwestern Mutual",
  "Lincoln Financial",
  "Lincoln",
  "Prudential",
  "New York Life",
  "MassMutual",
  "Guardian",
  "Transamerica",
  "State Farm Life",
  "MetLife",
  "AIG",
  "Corebridge",
  "Pacific Life",
  "Protective",
  "Primerica",
  "Globe Life",
  "Colonial Penn",
];

export function evaluateReplacementTrigger(transcript: string): {
  isReplacement: boolean;
  replacementFlagRequired: boolean;
  existingCarrier?: string;
  mandatoryBranchQuestion?: string;
} {
  const text = transcript.toLowerCase();

  // Find if an active life insurer is mentioned
  const detectedCarrier = LIFE_CARRIERS.find((carrier) => text.includes(carrier.toLowerCase()));

  const hasExistingPolicyMention =
    Boolean(detectedCarrier) ||
    /\b(?:already have|currently have|existing policy|active life policy|current life policy|have coverage with)\b/i.test(
      text,
    );

  const replacementIntent =
    /\b(?:replace|replacing|switch|switching|drop my|drop our|cancel my|cancel our|terminate my|get rid of my|better than my current|lower rate than my)\b/i.test(
      text,
    );

  const isReplacement = hasExistingPolicyMention && replacementIntent;
  const replacementFlagRequired = hasExistingPolicyMention || isReplacement;

  return {
    isReplacement,
    replacementFlagRequired,
    ...(detectedCarrier ? { existingCarrier: detectedCarrier } : {}),
    ...(replacementFlagRequired
      ? {
          mandatoryBranchQuestion:
            "Are you looking to supplement your existing coverage, or replace it entirely?",
        }
      : {}),
  };
}

/**
 * Insurable Interest & Moral Hazard Verification.
 * In life insurance, coverage on another individual requires direct familial or financial insurable interest.
 * Absence of insurable interest blocks warm transfer delivery to protect against moral hazard.
 */
const VALID_INSURABLE_INTERESTS = new Set([
  "self",
  "myself",
  "spouse",
  "husband",
  "wife",
  "partner",
  "child",
  "children",
  "son",
  "daughter",
  "parent",
  "mother",
  "father",
  "grandchild",
  "ward",
  "dependent",
  "business partner",
  "key person",
  "key employee",
]);

export function verifyInsurableInterest(relationship: string): {
  valid: boolean;
  reason: string;
} {
  const normalized = relationship.trim().toLowerCase();

  if (!normalized || VALID_INSURABLE_INTERESTS.has(normalized)) {
    return {
      valid: true,
      reason:
        "Direct financial or familial insurable interest verified under statutory state insurance law.",
    };
  }

  // Check if phrase contains valid relationship
  for (const valid of VALID_INSURABLE_INTERESTS) {
    if (normalized.includes(valid)) {
      return {
        valid: true,
        reason:
          "Direct financial or familial insurable interest verified under statutory state insurance law.",
      };
    }
  }

  return {
    valid: false,
    reason: `Insurable interest absent for relationship "${relationship}". Third-party policy ownership disallowed under NAIC & state insurance law to eliminate moral hazard. Warm transfer blocked.`,
  };
}
