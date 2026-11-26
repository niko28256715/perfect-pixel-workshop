import { NIKO_ENGINE_LIMITS } from "@/lib/niko-engine";

export const CALLS_PER_LINE_PER_DAY = NIKO_ENGINE_LIMITS.callsPerLinePerDay;
export const BASE_WARM_TRANSFER_RATE = NIKO_ENGINE_LIMITS.baselineTransferRate;
export const DAILY_LEARNING_COMPOUND_RATE = 0.0015;
export const ACTIVE_CALLING_DAYS_PER_MONTH = 26;
export const ESTIMATED_ANNUAL_PREMIUM_PER_TRANSFER = 1800;

export interface WinbackFlywheelMetrics {
  dailyCalls: number;
  firstDayTransfers: number;
  finalActiveDayTransfers: number;
  monthlyTransfers: number;
  reclaimedPipelineVolume: number;
  protectedBookValue: number;
}

export function calculateWinbackFlywheel(lines: number): WinbackFlywheelMetrics {
  const normalizedLines = Math.max(10, Math.floor(lines));
  const dailyCalls = normalizedLines * CALLS_PER_LINE_PER_DAY;
  const dailyTransferCounts = Array.from({ length: ACTIVE_CALLING_DAYS_PER_MONTH }, (_, dayIndex) =>
    Math.round(
      dailyCalls * BASE_WARM_TRANSFER_RATE * (1 + DAILY_LEARNING_COMPOUND_RATE) ** dayIndex,
    ),
  );
  const monthlyTransfers = dailyTransferCounts.reduce((total, count) => total + count, 0);

  return {
    dailyCalls,
    firstDayTransfers: dailyTransferCounts[0] ?? 0,
    finalActiveDayTransfers: dailyTransferCounts.at(-1) ?? 0,
    monthlyTransfers,
    reclaimedPipelineVolume: monthlyTransfers,
    protectedBookValue: monthlyTransfers * ESTIMATED_ANNUAL_PREMIUM_PER_TRANSFER,
  };
}
