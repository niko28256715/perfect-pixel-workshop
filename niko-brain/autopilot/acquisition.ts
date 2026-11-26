export type OperationMode = "comfort" | "aggressive_scale" | "hyper_aggressive";
export type AcquisitionTier = "free" | "paid";

export interface AcquisitionCycle {
  operationMode: OperationMode;
  targetProspects: number;
  dayOfWeek: number;
  outboundCallsAllowed: boolean;
  retargetingWindowMinutes: number;
  channels: ("email" | "linkedin" | "social" | "discovery")[];
  demoUrl: string;
  requiresContactPermission: true;
  requiresConnectedChannel: true;
}

export function buildAcquisitionCycle(input: {
  operationMode: OperationMode;
  tier: AcquisitionTier;
  dayOfWeek: number;
  demoBaseUrl: string;
}): AcquisitionCycle {
  if (!Number.isInteger(input.dayOfWeek) || input.dayOfWeek < 0 || input.dayOfWeek > 6) {
    throw new RangeError("dayOfWeek must be an integer from 0 (Sunday) to 6 (Saturday).");
  }

  const demoUrl = new URL(input.demoBaseUrl);
  demoUrl.searchParams.set("invite", "NIKO2026");

  const hyper = input.operationMode === "hyper_aggressive";
  const aggressive = input.operationMode === "aggressive_scale" || hyper;
  return {
    operationMode: input.operationMode,
    targetProspects: hyper
      ? input.tier === "paid"
        ? 250
        : 120
      : aggressive
        ? input.tier === "paid"
          ? 100
          : 50
        : 0,
    dayOfWeek: input.dayOfWeek,
    outboundCallsAllowed: input.dayOfWeek !== 0,
    retargetingWindowMinutes: hyper ? 30 : 120,
    channels: aggressive ? ["email", "linkedin", "social", "discovery"] : [],
    demoUrl: demoUrl.toString(),
    requiresContactPermission: true,
    requiresConnectedChannel: true,
  };
}

export function getDemoFollowUpDueAt(completedAt: Date): Date {
  if (!Number.isFinite(completedAt.getTime())) {
    throw new RangeError("completedAt must be a valid date.");
  }
  return new Date(completedAt.getTime() + 15 * 60_000);
}
