import { calculateTransferCharge, NIKO_ENGINE_LIMITS, shouldDropForAmd } from "@/lib/niko-engine";

export interface DidCallerIdLine {
  number: string;
  dialsToday: number;
  maxDailyDials: number;
  status: "active" | "cooldown";
}

export class CallerIdRotationManager {
  selectOptimalCallerId(lines: DidCallerIdLine[]): string | null {
    const available = lines.filter(
      (line) =>
        line.status === "active" &&
        line.dialsToday < Math.min(line.maxDailyDials, NIKO_ENGINE_LIMITS.dialsPerDidPerDay),
    );
    if (available.length === 0) return null;

    // Pick line with lowest dials today
    available.sort((a, b) => a.dialsToday - b.dialsToday);
    return available[0]?.number ?? null;
  }

  evaluateFastAmd(speechDurationMs: number): boolean {
    return shouldDropForAmd(speechDurationMs);
  }

  calculateTransferFee(talkTimeSeconds: number): number {
    return calculateTransferCharge(talkTimeSeconds);
  }
}

export const callerIdRotationManager = new CallerIdRotationManager();
