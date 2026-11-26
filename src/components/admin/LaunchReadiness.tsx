import { useEffect, useState } from "react";
import { CheckCircle2, CircleAlert, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getLaunchReadiness } from "@/lib/launch-readiness.functions";

export function LaunchReadiness() {
  const [report, setReport] = useState<Awaited<ReturnType<typeof getLaunchReadiness>> | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const refresh = async () => {
    setBusy(true); setError("");
    try { setReport(await getLaunchReadiness()); }
    catch { setError("Launch checks could not be loaded. Retry when your session is available."); }
    finally { setBusy(false); }
  };
  useEffect(() => { void refresh(); }, []);
  const blockers = report?.checks.filter(check => !check.configured).length;
  return <section className="border-b border-border py-5" aria-label="Launch readiness">
    <div className="flex items-center justify-between gap-3">
      <div><h2 className="text-base font-semibold">Launch Readiness</h2><p className="text-xs text-muted-foreground">{report ? `${blockers} unresolved gates · $${(report.settledRevenueCents / 100).toLocaleString()} verified receipts` : "Checking launch gates…"}</p></div>
      <Button variant="outline" size="icon" disabled={busy} onClick={() => void refresh()} aria-label="Refresh launch checks" title="Refresh launch checks"><RefreshCw className={busy ? "size-4 animate-spin" : "size-4"} /></Button>
    </div>
    {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
    <div className="mt-4 grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">{report?.checks.map(check => <div key={check.id} className="flex gap-3 border-t border-border py-3">
      {check.configured ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
      <div><h3 className="text-sm font-medium">{check.name}</h3><p className="text-xs text-muted-foreground">{check.configured ? "Configured · live verification required" : check.detail}</p></div>
    </div>)}</div>
    {report?.scaleDirective && <div className="mt-3 border-t border-border pt-3"><p className="text-sm font-semibold">{report.scaleDirective.title}</p><p className="text-xs text-muted-foreground">Awaiting admin approval. No ads or domains have been purchased.</p></div>}
  </section>;
}