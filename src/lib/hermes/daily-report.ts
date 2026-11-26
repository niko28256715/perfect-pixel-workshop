import { HOURLY_CALL_RATE_PER_LINE, NATIONAL_ROLLING_WINDOW_HOURS } from "@/lib/cadence";
import type { State } from "@/lib/store";

export function buildDailyExecutiveReport(state: State, now = new Date()) {
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);
  const callsToday = state.calls.filter(
    (call) => !call.isSimulation && new Date(call.at).getTime() >= dayStart.getTime(),
  );
  const handoffsToday = state.agencyHandoffs.filter(
    (handoff) => new Date(handoff.qualifiedAt ?? "").getTime() >= dayStart.getTime(),
  );
  const activeLines = state.didPool.filter((line) => line.status === "active");

  return {
    reportDate: now.toLocaleDateString(),
    callsMade: callsToday.length,
    linesUtilized: activeLines.length,
    spamFlaggedLines: activeLines.filter((line) => line.spamFlagged).length,
    warmTransfers: handoffsToday.length,
    pendingPlaybookRefinements: state.proposals.filter((proposal) => proposal.status === "pending")
      .length,
    dailyConversionRate:
      callsToday.length === 0
        ? null
        : callsToday.filter((call) => call.outcome === "interested").length / callsToday.length,
    pacing: {
      nationalWindowHours: NATIONAL_ROLLING_WINDOW_HOURS,
      callsPerLinePerHour: HOURLY_CALL_RATE_PER_LINE,
    },
  };
}
