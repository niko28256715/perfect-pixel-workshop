import type { CallRecord } from "./store";

export type ObjectionKey =
  | "rate_creep"
  | "price_too_high" // Trigger for downsell to essential tier
  | "benefit_not_enough" // Trigger for upsell to platinum umbrella
  | "cancel_subscription" // Trigger for retention restructuring
  | "happy_with_carrier"
  | "just_send_email"
  | "how_did_you_get_number";

export interface ObjectionHeatEntry {
  key: ObjectionKey;
  label: string;
  count: number;
  percentage: number;
  approvedRule: string | undefined;
  updateEligible: boolean;
}

const OBJECTION_DEFINITIONS: {
  key: ObjectionKey;
  label: string;
  seedText: string;
  tagPattern: RegExp;
  rulePattern: RegExp;
}[] = [
  {
    key: "rate_creep",
    label: "Rate / premium concern",
    seedText: "rate premium renewal increase price cost expensive monthly bill went up",
    tagPattern: /rate.?creep|premium|renewal|rate increase/i,
    rulePattern: /rate|premium|price|cost|renewal/i,
  },
  {
    key: "price_too_high",
    label: "Price Shock / Too Expensive",
    seedText:
      "too expensive price is high can't afford lower price cheaper cost too much budget downsell essential shield",
    tagPattern: /too expensive|can't afford|price is high|lower price|cheaper/i,
    rulePattern: /price shock|too expensive|can't afford|downsell|essential shield/i,
  },
  {
    key: "benefit_not_enough",
    label: "Coverage Gap / Low Benefits",
    seedText:
      "not enough coverage need more higher limits better benefits full coverage low limit umbrella platinum umbrella",
    tagPattern: /not enough coverage|need more|higher limits|better benefits|full coverage/i,
    rulePattern:
      /coverage gap|low benefits|need more|higher limits|better benefits|platinum umbrella/i,
  },
  {
    key: "cancel_subscription",
    label: "Cancellation / Unsubscribe Intent",
    seedText:
      "cancel unsubscribe stop my policy drop my plan terminate walk away drop coverage restructure tenure discount",
    tagPattern: /cancel|unsubscribe|stop my policy|drop my plan|terminate/i,
    rulePattern: /cancellation|unsubscribe|stop policy|drop plan|tenure discount|restructure/i,
  },
  {
    key: "happy_with_carrier",
    label: "Happy with current carrier",
    seedText: "happy with current carrier loyal existing insurer staying with provider",
    tagPattern: /happy.?with.?carrier|carrier.?loyalty/i,
    rulePattern: /happy with (their|current|the) carrier|carrier loyalty|side.by.side/i,
  },
  {
    key: "just_send_email",
    label: "Email / quote request",
    seedText: "send email quote write it down just email me message quote request",
    tagPattern: /just.?send.?email|email.?request|quote.?request/i,
    rulePattern: /email|quote request|mileage|quote/i,
  },
  {
    key: "how_did_you_get_number",
    label: "Lead source / phone number",
    seedText: "how did you get my phone number lead source where did you find my contact",
    tagPattern: /how.?did.?you.?get.?number|lead.?source/i,
    rulePattern: /number was obtained|lead source|phone number/i,
  },
];

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "did",
  "do",
  "for",
  "get",
  "got",
  "i",
  "is",
  "it",
  "me",
  "my",
  "of",
  "the",
  "to",
  "you",
  "your",
  "with",
  "we",
  "they",
  "them",
  "this",
  "that",
]);

function objectionText(call: CallRecord): string {
  const customerLines = call.transcript
    .split("\n")
    .filter((line) => /^\s*(customer|prospect|caller)\s*:/i.test(line));
  return [call.objectionCategory, call.rejectionReason, call.summary, ...customerLines]
    .filter(Boolean)
    .join(" ");
}

function semanticFeatures(text: string): Map<string, number> {
  const normalized = text
    .toLowerCase()
    .replace(/state\s+farm/g, "statefarm")
    .replace(/progressive|geico|allstate/g, "insurer")
    .replace(/premium|monthly bill/g, "price")
    .replace(/phone number/g, "contact number")
    .replace(/\b(?:\d+|\$[\d,.]+)\b/g, "number");
  const words = normalized.match(/[a-z][a-z0-9]+/g) ?? [];
  const meaningful = words.filter((word) => !STOP_WORDS.has(word));
  const features = new Map<string, number>();
  const add = (feature: string) => features.set(feature, (features.get(feature) ?? 0) + 1);
  for (const word of meaningful) add(`w:${word}`);
  for (let index = 0; index < meaningful.length - 1; index++) {
    add(`b:${meaningful[index]}_${meaningful[index + 1]}`);
  }
  for (const definition of OBJECTION_DEFINITIONS) {
    if (definition.tagPattern.test(normalized)) add(`tag:${definition.key}`);
  }
  return features;
}

function cosineSimilarity(left: Map<string, number>, right: Map<string, number>): number {
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (const value of left.values()) leftNorm += value * value;
  for (const value of right.values()) rightNorm += value * value;
  for (const [feature, value] of left) dot += value * (right.get(feature) ?? 0);
  return leftNorm && rightNorm ? dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm)) : 0;
}

export function getObjectionHeatMap(
  calls: CallRecord[],
  approvedKnowledge: string[],
): ObjectionHeatEntry[] {
  const counts = new Map<ObjectionKey, number>();
  const ruleByKey = new Map<ObjectionKey, string>();
  const prototypes = new Map(
    OBJECTION_DEFINITIONS.map((definition) => [
      definition.key,
      semanticFeatures(definition.seedText),
    ]),
  );
  for (const definition of OBJECTION_DEFINITIONS) {
    const rule = approvedKnowledge.find((item) => definition.rulePattern.test(item));
    if (rule) ruleByKey.set(definition.key, rule);
  }

  let objectionTotal = 0;
  for (const call of calls) {
    const details = objectionText(call);
    const hasTag = OBJECTION_DEFINITIONS.some((definition) => definition.tagPattern.test(details));
    if (call.outcome !== "rejected" && !hasTag) continue;
    objectionTotal++;

    const features = semanticFeatures(details);
    let bestKey: ObjectionKey | undefined;
    let bestScore = 0;
    for (const definition of OBJECTION_DEFINITIONS) {
      const prototype = prototypes.get(definition.key);
      const score = prototype ? cosineSimilarity(features, prototype) : 0;
      if (score > bestScore) {
        bestScore = score;
        bestKey = definition.key;
      }
    }
    if (bestKey && bestScore >= 0.12) counts.set(bestKey, (counts.get(bestKey) ?? 0) + 1);
  }

  return OBJECTION_DEFINITIONS.map((definition) => {
    const count = counts.get(definition.key) ?? 0;
    const percentage = objectionTotal ? (count / objectionTotal) * 100 : 0;
    return {
      key: definition.key,
      label: definition.label,
      count,
      percentage,
      approvedRule: ruleByKey.get(definition.key),
      updateEligible: percentage > 5,
    };
  })
    .filter((entry) => entry.count > 0)
    .sort((left, right) => right.count - left.count)
    .slice(0, 3);
}

export function formatApprovedCounterPlays(entries: ObjectionHeatEntry[]): string[] {
  return entries.flatMap((entry) =>
    entry.updateEligible && entry.approvedRule
      ? [
          `When prospect says "${entry.label}": Use approved counter-play: "${entry.approvedRule}"`.slice(
            0,
            1200,
          ),
        ]
      : [],
  );
}

export function getApprovedCounterPlays(
  calls: CallRecord[],
  approvedKnowledge: string[],
): string[] {
  return formatApprovedCounterPlays(getObjectionHeatMap(calls, approvedKnowledge));
}
