import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { buildDailyExecutiveReport } from "@/lib/hermes/daily-report";
import { harvestRegulatoryIntel, type IntelHarvestResult } from "@/lib/hermes/intel-harvester";
import { setState, useStore } from "@/lib/store";

export function DailyIntelligenceReport() {
  const state = useStore((current) => current);
  const report = buildDailyExecutiveReport(state);
  const [harvest, setHarvest] = useState<IntelHarvestResult | null>(null);
  const [loading, setLoading] = useState(false);

  const refreshIntel = async () => {
    setLoading(true);
    try {
      const result = await harvestRegulatoryIntel({ data: undefined });
      setHarvest(result);
      if (result.errors.length) {
        toast.warning(`Fetched ${result.items.length} feed entries with source errors.`);
      } else {
        toast.success(`Fetched ${result.items.length} regulatory feed entries.`);
      }
    } catch (error) {
      toast.error(
        `Regulatory intelligence fetch failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      setLoading(false);
    }
  };

  const reviewAll = (approved: boolean) => {
    const pending = state.proposals.filter((proposal) => proposal.status === "pending");
    if (!pending.length) return;
    setState((current) => ({
      ...current,
      proposals: current.proposals.map((proposal) =>
        proposal.status === "pending"
          ? { ...proposal, status: approved ? "approved" : "rejected" }
          : proposal,
      ),
      knowledge: approved
        ? [...pending.map((proposal) => proposal.detail), ...current.knowledge]
        : current.knowledge,
    }));
    toast.success(
      `${pending.length} playbook refinement${pending.length === 1 ? "" : "s"} ${approved ? "approved" : "rejected"}.`,
    );
  };

  const metrics = [
    ["Calls made today", report.callsMade],
    ["Active lines", report.linesUtilized],
    ["Spam-flagged active lines", report.spamFlaggedLines],
    ["Qualified warm transfers", report.warmTransfers],
    ["Pending playbook refinements", report.pendingPlaybookRefinements],
    [
      "Interested-call rate",
      report.dailyConversionRate === null
        ? "No calls recorded"
        : `${(report.dailyConversionRate * 100).toFixed(1)}%`,
    ],
  ] as const;

  return (
    <section className="space-y-5 rounded-xl border bg-card p-5">
      <div>
        <h2 className="text-lg font-semibold">Daily Intelligence &amp; Flywheel Report</h2>
        <p className="text-sm text-muted-foreground">
          {report.reportDate} · Current browser workspace telemetry only. Feed entries are fetched
          on demand and are not represented as a persisted intelligence archive.
        </p>
      </div>

      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {metrics.map(([label, value]) => (
          <div className="rounded-lg border p-3" key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-lg font-semibold">{value}</dd>
          </div>
        ))}
      </dl>

      <p className="text-xs text-muted-foreground">
        Pacing configuration: {report.pacing.nationalWindowHours}-hour national window ·{" "}
        {report.pacing.callsPerLinePerHour} calls per line per hour. This report does not include
        client feedback submissions or conversion-lift attribution; those data sources are not
        configured.
      </p>

      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={loading} onClick={() => void refreshIntel()}>
          {loading ? "Fetching official feeds…" : "Fetch NAIC & FCC updates"}
        </Button>
        <Button
          type="button"
          variant="default"
          disabled={report.pendingPlaybookRefinements === 0}
          onClick={() => reviewAll(true)}
        >
          Approve All Suggested Playbook Refinements
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={report.pendingPlaybookRefinements === 0}
          onClick={() => reviewAll(false)}
        >
          Reject Pending Refinements
        </Button>
      </div>

      {harvest && (
        <div className="space-y-2 rounded-lg border p-4">
          <p className="text-sm font-medium">
            {harvest.items.length} official feed entries fetched at{" "}
            {new Date(harvest.fetchedAt).toLocaleTimeString()}
          </p>
          {harvest.errors.map((error) => (
            <p className="text-sm text-destructive" key={error}>
              {error}
            </p>
          ))}
          {harvest.items.map((item, index) => (
            <article className="border-t pt-2" key={`${item.source}-${item.link}-${index}`}>
              <p className="text-xs text-muted-foreground">
                {item.source}
                {item.publishedAt ? ` · ${item.publishedAt}` : ""}
              </p>
              <p className="text-sm">{item.title}</p>
            </article>
          ))}
          {harvest.items.length === 0 && harvest.errors.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No entries returned by configured feeds.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
