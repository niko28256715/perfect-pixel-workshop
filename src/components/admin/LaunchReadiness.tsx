import { useEffect, useState } from "react";
import { CheckCircle2, Info, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getLaunchReadiness } from "@/lib/launch-readiness.functions";

export function LaunchReadiness() {
  const [report, setReport] = useState<Awaited<ReturnType<typeof getLaunchReadiness>> | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    setBusy(true);
    setError("");
    try {
      setReport(await getLaunchReadiness());
    } catch {
      setError("Launch checks could not be loaded. Retry when your session is available.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const advisoryCount = report?.checks.filter((check) => check.status === "advisory").length ?? 0;

  return (
    <section
      className="rounded-2xl border border-[#27272A] bg-[#0E0E10] p-5 text-white"
      aria-label="Launch readiness"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-white">Launch Readiness</h2>
            {report ? (
              <span className="rounded-full border border-white bg-white px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#050505]">
                {report.readinessScore}% Deployment Ready
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-xs text-[#A1A1AA]">
            {report
              ? `${report.blockingFailures} deployment blockers · ${advisoryCount} optional API advisories · $${(report.settledRevenueCents / 100).toLocaleString()} verified receipts`
              : "Checking launch gates…"}
          </p>
        </div>
        <Button
          variant="outline"
          size="icon"
          disabled={busy}
          onClick={() => void refresh()}
          aria-label="Refresh launch checks"
          title="Refresh launch checks"
          className="border-[#27272A] bg-[#050505] text-white hover:bg-[#161618]"
        >
          <RefreshCw className={busy ? "size-4 animate-spin" : "size-4"} />
        </Button>
      </div>

      {error && (
        <p role="alert" className="mt-3 text-xs text-red-400">
          {error}
        </p>
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {report?.checks.map((check) => (
          <div
            key={check.id}
            className="flex gap-3 rounded-xl border border-[#27272A] bg-[#050505] p-3"
          >
            {check.status === "ready" ? (
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[#10B981]" />
            ) : (
              <Info className="mt-0.5 size-4 shrink-0 text-[#A1A1AA]" />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-semibold text-white">{check.name}</h3>
                <span className="rounded border border-[#27272A] bg-[#0E0E10] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-[#A1A1AA]">
                  {check.status}
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-[#A1A1AA]">{check.detail}</p>
            </div>
          </div>
        ))}
      </div>

      {report?.scaleDirective && (
        <div className="mt-4 border-t border-[#27272A] pt-3">
          <p className="text-xs font-semibold text-white">{report.scaleDirective.title}</p>
          <p className="text-[11px] text-[#A1A1AA]">
            Awaiting admin approval. No ads or domains have been purchased.
          </p>
        </div>
      )}
    </section>
  );
}
