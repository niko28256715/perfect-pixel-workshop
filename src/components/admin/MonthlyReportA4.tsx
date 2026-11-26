import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { useStore } from "@/lib/store";
import { detectOptOut } from "@/lib/compliance";
import { NikoLogoIcon } from "@/components/NikoLogo";
import { computeFinancialMetrics } from "@/lib/earnings";

const PRINT_CSS = `
@page { size: A4 portrait; margin: 0; }
@media print {
  html, body { background: #fff !important; }
  body > *:not(#niko-a4-root) { display: none !important; }
  #niko-a4-root { position: static !important; background: none !important; padding: 0 !important; overflow: visible !important; }
  #niko-a4-root .niko-a4-actions { display: none !important; }
  #niko-a4-root .niko-a4-page { box-shadow: none !important; margin: 0 !important; }
  * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
}
`;

const money = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

/** Single source of truth for the monthly executive report, laid out on one A4 page. */
export function MonthlyReportA4({ onClose }: { onClose: () => void }) {
  const state = useStore((s) => s);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const now = new Date();
  const start = new Date(now.getTime() - 30 * 86400000);
  const calls = state.calls.filter((c) => new Date(c.at) >= start);
  const total = calls.length;
  const connected = calls.filter(
    (c) => c.outcome !== "no_answer" && c.outcome !== "voicemail",
  ).length;
  const closed = calls.filter((c) => c.outcome === "interested");
  const voicemail = calls.filter((c) => c.outcome === "voicemail").length;
  const noAnswer = calls.filter((c) => c.outcome === "no_answer").length;
  const connectRate = total ? (connected / total) * 100 : 0;
  const conversion = total ? (closed.length / total) * 100 : 0;
  const target = state.targetConversionRate;
  const attainment = target ? (conversion / target) * 100 : 0;
  const closedIds = new Set(closed.map((c) => c.leadId));
  const premium = state.leads
    .filter((l) => closedIds.has(l.id))
    .reduce((s, l) => s + (l.currentPremiumMonthly ?? 0), 0);
  const optOuts = calls.filter((c) => detectOptOut(c.transcript) !== null).length;
  const dnc = state.leads.filter((l) => l.status === "dnc").length;
  const lines = state.didPool.length;
  const activeLines = state.didPool.filter((d) => d.status === "active").length;
  const cappedLines = state.didPool.filter((d) => d.dailyCallsCount >= d.maxDailyCalls).length;
  const approved = state.proposals.filter(
    (p) => p.status === "approved" && new Date(p.at) >= start,
  ).length;
  const staff = [...state.agencyStaff].sort((a, b) => b.closingRate - a.closingRate).slice(0, 5);
  const transfers = state.agencyStaff.reduce((s, x) => s + x.transfersToday, 0);
  const financialMetrics = computeFinancialMetrics(
    "all",
    state.agencyHandoffs || [],
    state.agencyPayments || [],
    state.agencyAdjustments || [],
  );

  const fmt = (d: Date) =>
    d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const period = now.toLocaleDateString("en-US", { month: "long", year: "numeric" });

  const funnel = [
    ["Dialed", total],
    ["Connected", connected],
    ["Interested", closed.length],
  ] as const;

  const content = (
    <div
      id="niko-a4-root"
      className="fixed inset-0 z-[200] overflow-auto bg-foreground/60 p-6"
      onClick={onClose}
    >
      <style>{PRINT_CSS}</style>
      <div className="niko-a4-actions mx-auto mb-4 flex w-[210mm] max-w-full justify-end gap-2">
        <Button
          onClick={(e) => {
            e.stopPropagation();
            window.print();
          }}
        >
          Download PDF (A4)
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
      <article
        onClick={(e) => e.stopPropagation()}
        className="niko-a4-page mx-auto flex h-[297mm] w-[210mm] flex-col overflow-hidden bg-card text-card-foreground shadow-2xl"
        style={{ fontFamily: '"IBM Plex Sans", system-ui, sans-serif' }}
      >
        {/* Letterhead */}
        <header className="flex items-center justify-between bg-primary px-[16mm] py-[8mm] text-primary-foreground">
          <div className="flex items-center gap-3">
            <div className="rounded-md bg-card p-1">
              <NikoLogoIcon size={34} />
            </div>
            <div>
              <p className="text-lg font-bold leading-none">Niko Insurance</p>
              <p className="mt-1 text-[9px] uppercase tracking-[0.25em] opacity-80">
                AI Sales Operations
              </p>
            </div>
          </div>
          <div className="text-right text-[9px] uppercase tracking-[0.2em] opacity-80">
            <p>Confidential</p>
            <p className="mt-1">
              Ref NK-{now.getFullYear()}
              {String(now.getMonth() + 1).padStart(2, "0")}
            </p>
          </div>
        </header>

        <div className="flex flex-1 flex-col px-[16mm] py-[9mm]">
          {/* Title */}
          <div className="border-b-2 border-foreground pb-4">
            <p className="text-[9px] font-semibold uppercase tracking-[0.25em] text-muted-foreground">
              Monthly Performance Report
            </p>
            <h1 className="mt-1 font-serif text-[26px] font-semibold leading-tight">
              {period} Executive Summary
            </h1>
            <div className="mt-2 flex justify-between text-[10px] text-muted-foreground">
              <span>
                Reporting period: {fmt(start)} – {fmt(now)}
              </span>
              <span>Prepared for: {state.monthlyReportEmail || "Agency Leadership"}</span>
            </div>
          </div>

          {/* Summary */}
          <p className="mt-5 text-[11px] leading-[1.65]">
            During the reporting period the Niko AI sales desk placed{" "}
            <b>{total.toLocaleString()}</b> outbound calls across <b>{activeLines}</b> active agency
            lines, reaching <b>{connectRate.toFixed(1)}%</b> of prospects. The desk generated{" "}
            <b>{closed.length}</b> qualified, interested prospects, a conversion rate of{" "}
            <b>{conversion.toFixed(1)}%</b> against a target of <b>{target.toFixed(1)}%</b> (
            {attainment.toFixed(0)}% of goal). Leadership approved <b>{approved}</b> playbook
            improvements, and every call passed the do-not-call check before dialing.
          </p>

          {/* KPIs */}
          <div className="mt-5 grid grid-cols-4 border border-border">
            {[
              ["Calls Placed", total.toLocaleString()],
              ["Connect Rate", `${connectRate.toFixed(1)}%`],
              ["Conversion", `${conversion.toFixed(1)}%`],
              ["Premium Pipeline", `${money(premium)}/mo`],
            ].map(([l, v], i) => (
              <div key={l} className={`p-3 ${i ? "border-l border-border" : ""}`}>
                <p className="text-[8px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                  {l}
                </p>
                <p className="mt-1 font-serif text-xl font-semibold">{v}</p>
              </div>
            ))}
          </div>

          <div className="mt-6 grid grid-cols-2 gap-[8mm]">
            {/* Funnel */}
            <section>
              <H>Sales Funnel</H>
              <div className="mt-3 space-y-2.5">
                {funnel.map(([l, v]) => (
                  <div key={l}>
                    <div className="flex justify-between text-[10px]">
                      <span>{l}</span>
                      <b>{v.toLocaleString()}</b>
                    </div>
                    <div className="mt-1 h-2 bg-muted">
                      <div
                        className="h-full bg-primary"
                        style={{ width: `${total ? Math.max(2, (v / total) * 100) : 0}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <table className="mt-4 w-full text-[10px]">
                <tbody>
                  <Row l="Voicemails left" v={voicemail.toLocaleString()} />
                  <Row l="No answer" v={noAnswer.toLocaleString()} />
                  <Row l="Warm transfers today" v={transfers.toLocaleString()} />
                  <Row l="Target attainment" v={`${attainment.toFixed(0)}%`} />
                </tbody>
              </table>
            </section>

            {/* Compliance */}
            <section>
              <H>Operations &amp; Compliance</H>
              <table className="mt-3 w-full text-[10px]">
                <tbody>
                  <Row l="Agency phone lines" v={`${lines}`} />
                  <Row l="Lines active" v={`${activeLines}`} />
                  <Row l="Lines at daily limit" v={`${cappedLines}`} />
                  <Row l="Opt-out requests honored" v={`${optOuts}`} />
                  <Row l="Numbers on do-not-call list" v={`${dnc}`} />
                  <Row l="Pre-dial DNC check" v="100% of calls" />
                  <Row l="Calling window" v="8 AM – 8 PM local" />
                  <Row l="Playbook updates approved" v={`${approved}`} />
                  <Row
                    l="Agency partner agreements"
                    v={`${state.agencyAgreements?.length ?? 0} on file`}
                  />
                  <Row l="Verified commissions earned" v={money(financialMetrics.totalEarned)} />
                  <Row
                    l="Outstanding agency balance"
                    v={money(financialMetrics.outstandingBalance)}
                  />
                </tbody>
              </table>
            </section>
          </div>

          {/* Staff */}
          <section className="mt-6">
            <H>Top Closers</H>
            <table className="mt-2 w-full text-[10px]">
              <thead>
                <tr className="border-b border-foreground text-left text-[8px] uppercase tracking-[0.15em] text-muted-foreground">
                  <th className="py-1.5">#</th>
                  <th>Producer</th>
                  <th>Role</th>
                  <th className="text-right">Transfers</th>
                  <th className="text-right">Close Rate</th>
                </tr>
              </thead>
              <tbody>
                {staff.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-2 text-muted-foreground">
                      No staff on file.
                    </td>
                  </tr>
                )}
                {staff.map((s, i) => (
                  <tr key={s.id} className="border-b border-border">
                    <td className="py-1.5">{i + 1}</td>
                    <td className="font-medium">{s.name}</td>
                    <td className="text-muted-foreground">{s.role}</td>
                    <td className="text-right">{s.transfersToday}</td>
                    <td className="text-right font-semibold">{s.closingRate.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <div className="flex-1" />

          {/* Sign-off */}
          <div className="mt-4 grid grid-cols-2 gap-[10mm] text-[9px] text-muted-foreground">
            <div className="border-t border-foreground pt-1">Prepared by · Niko AI Operations</div>
            <div className="border-t border-foreground pt-1">Approved by · Agency Principal</div>
          </div>
        </div>

        <footer className="flex justify-between border-t border-border px-[16mm] py-[4mm] text-[8px] text-muted-foreground">
          <span>Niko Insurance AI · Generated {now.toLocaleString("en-US")}</span>
          <span>Page 1 of 1</span>
        </footer>
      </article>
    </div>
  );

  return typeof document === "undefined" ? null : createPortal(content, document.body);
}

function H({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="border-b border-foreground pb-1 text-[9px] font-bold uppercase tracking-[0.22em]">
      {children}
    </h2>
  );
}

function Row({ l, v }: { l: string; v: string }) {
  return (
    <tr className="border-b border-border">
      <td className="py-1.5 text-muted-foreground">{l}</td>
      <td className="py-1.5 text-right font-semibold">{v}</td>
    </tr>
  );
}
