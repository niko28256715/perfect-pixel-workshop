import { useEffect, useMemo, useState } from "react";
import { getAgencyCallingWindowStatus } from "@/lib/cadence";
import { NIKO_ENGINE_LIMITS } from "@/lib/niko-engine";

export function NikoAlgorithmStatus({ states }: { states: string[] }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const windowStatus = useMemo(() => getAgencyCallingWindowStatus(states, now), [states, now]);
  const badges = [
    `Wave Pacer · ${NIKO_ENGINE_LIMITS.callsPerLinePerDay} calls/line/day`,
    `${(NIKO_ENGINE_LIMITS.baselineTransferRate * 100).toFixed(1)}%+ transfer target`,
    `AMD · ${NIKO_ENGINE_LIMITS.amdDropWindowMs / 1000}s`,
    "Closer Governor · pauses at seat capacity",
    `Local DID · max ${NIKO_ENGINE_LIMITS.dialsPerDidPerDay}/day`,
    "TCPA/DNC · fail-closed",
    "NAIC · 570 / 613 review",
    `Recipient 8 AM–8 PM · ${windowStatus.anyOpen ? "OPEN" : "PAUSED"}`,
    `Sunday blackout · ${windowStatus.isSunday ? "ACTIVE" : "CLEAR"}`,
    `#10 upgrade · #11 paywall / PII mask · $${NIKO_ENGINE_LIMITS.minimumDepositUsd} min`,
    "Day-31 · Basic / Enterprise / Custom",
    "Nightly flywheel · anonymized script sync",
  ];

  return (
    <div
      aria-label="Niko core algorithm status"
      className="flex flex-wrap gap-1.5"
      title="Calling hours are evaluated in each configured recipient state. Consent, DNC, policy-script, caller-capacity, and payment gates remain enforced."
    >
      {badges.map((badge) => (
        <span
          key={badge}
          className="rounded-full border border-[#222222] bg-[#050505] px-2.5 py-1 font-mono text-[9px] text-[#D4D4D8]"
        >
          {badge}
        </span>
      ))}
    </div>
  );
}
