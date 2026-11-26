export type RetentionActionKind =
  | "welcome_concierge"
  | "daily_script_optimization"
  | "transfer_10_upgrade"
  | "carrier_advance_checkin"
  | "second_chance_recovery_48h";

export interface RetentionAction {
  id: string;
  agencyId: string;
  kind: RetentionActionKind;
  dueAt: string;
  status: "queued" | "sent" | "cancelled";
  requiresConsent: true;
  requiresConfiguredDelivery: true;
  requiresOfferApproval: boolean;
  conversionRatePercent?: number;
  recoverySignal?: "Hot Re-Engage" | "Nurture" | "DNC";
}

export function buildOnboardingRetentionSequence(
  agencyId: string,
  settledAt: Date,
): RetentionAction[] {
  if (!agencyId.trim() || !Number.isFinite(settledAt.getTime())) {
    throw new RangeError("A valid agencyId and settledAt are required.");
  }

  return [
    action(agencyId, "welcome_concierge", settledAt, false),
    action(agencyId, "daily_script_optimization", addHours(settledAt, 24), false),
  ];
}

export function buildTransferMilestoneActions(
  agencyId: string,
  transferNumber: number,
  transferredAt: Date,
  conversionRatePercent?: number,
): RetentionAction[] {
  if (!agencyId.trim() || !Number.isInteger(transferNumber) || transferNumber < 1) {
    throw new RangeError("A valid agencyId and positive transferNumber are required.");
  }
  if (!Number.isFinite(transferredAt.getTime())) {
    throw new RangeError("transferredAt must be a valid date.");
  }
  if (
    conversionRatePercent !== undefined &&
    (!Number.isFinite(conversionRatePercent) ||
      conversionRatePercent < 0 ||
      conversionRatePercent > 100)
  ) {
    throw new RangeError("conversionRatePercent must be between 0 and 100.");
  }

  const actions: RetentionAction[] = [
    action(agencyId, "carrier_advance_checkin", addHours(transferredAt, 48), false),
  ];
  if (transferNumber === 10) {
    actions.unshift({
      ...action(agencyId, "transfer_10_upgrade", transferredAt, true),
      ...(conversionRatePercent === undefined ? {} : { conversionRatePercent }),
    });
  }
  return actions;
}

export function getNextDailyOptimization(actionItem: RetentionAction, now: Date): RetentionAction {
  if (actionItem.kind !== "daily_script_optimization") {
    throw new Error("Only daily optimization actions can be rescheduled.");
  }
  if (!Number.isFinite(now.getTime())) throw new RangeError("now must be a valid date.");
  return action(actionItem.agencyId, actionItem.kind, addHours(now, 24), false);
}

function action(
  agencyId: string,
  kind: RetentionActionKind,
  dueAt: Date,
  requiresOfferApproval: boolean,
): RetentionAction {
  return {
    id: crypto.randomUUID(),
    agencyId,
    kind,
    dueAt: dueAt.toISOString(),
    status: "queued",
    requiresConsent: true,
    requiresConfiguredDelivery: true,
    requiresOfferApproval,
  };
}

export function buildSecondChanceRecoveryAction(params: {
  agencyId: string;
  missedAt: Date;
  recoverySignal?: "Hot Re-Engage" | "Nurture" | "DNC";
}): RetentionAction {
  if (!params.agencyId.trim() || !Number.isFinite(params.missedAt.getTime())) {
    throw new RangeError("A valid agencyId and missedAt date are required.");
  }
  const base = action(
    params.agencyId,
    "second_chance_recovery_48h",
    addHours(params.missedAt, 48),
    false,
  );
  return params.recoverySignal ? { ...base, recoverySignal: params.recoverySignal } : base;
}

function addHours(date: Date, hours: number): Date {
  return new Date(date.getTime() + hours * 60 * 60_000);
}
