export type PlanId = "basic" | "enterprise" | "custom";

export const PLAN_LIMITS: Record<PlanId, { states: number; voices: number; label: string }> = {
  basic: { states: 5, voices: 3, label: "Basic" },
  enterprise: { states: 50, voices: 5, label: "Enterprise" },
  custom: { states: 50, voices: 5, label: "Custom" },
};

export const CALLER_VOICES = ["Ava", "James", "Sophia", "Marcus", "Elena"] as const;
export const AVATARS = ["emerald", "cobalt", "frost", "cyan", "amber", "stealth"] as const;
export const NICHES = ["Life", "Final Expense", "Medicare", "Auto & Home", "Health", "Commercial"];
export const US_STATES =
  "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(
    " ",
  );

/** Keeps a selection within the plan's limit (drops oldest picks). */
export function clampSelection(list: string[], plan: PlanId, kind: "states" | "voices") {
  const max = PLAN_LIMITS[plan][kind];
  return list.length > max ? list.slice(list.length - max) : list;
}
