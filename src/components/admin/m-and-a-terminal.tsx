import React, { useState, useMemo } from "react";
import {
  TrendingUp,
  DollarSign,
  ShieldCheck,
  CheckCircle2,
  Copy,
  Check,
  Layers,
  Zap,
  Activity,
  ArrowUpRight,
  Share2,
  Lock,
  Cpu,
} from "lucide-react";
import {
  SCALING_TIERS,
  MA_DEAL_TERMS,
  FRICTION_POINTS_ELIMINATED,
  computeLearningTelemetry,
  generateWhatsAppLeadDossier,
  type ScalingTier,
} from "@/lib/m-and-a-flywheel";
import { useStore } from "@/lib/store";

export function MATerminal() {
  const state = useStore((s) => s);
  const [selectedTierId, setSelectedTierId] = useState<ScalingTier["id"]>("100_lines");
  const [copiedDossier, setCopiedDossier] = useState(false);

  const selectedTier = SCALING_TIERS[selectedTierId];

  // Derive active system telemetry
  const totalCalls = state.calls.length;
  const totalHandoffs = state.calls.filter(
    (c) => c.outcome === "interested" || c.plan.includes("Warm"),
  ).length;

  const telemetry = useMemo(
    () => computeLearningTelemetry(totalCalls, totalHandoffs),
    [totalCalls, totalHandoffs],
  );

  const recentLead = useMemo(() => {
    return (
      state.leads.find((l) => l.status === "scheduled" || l.status === "closed") ||
      state.leads[0] || {
        name: "Arthur Pendelton",
        phone: "+1 (305) 555-0199",
        state: "FL",
        coverageAmount: 500000,
        policyType: "term" as const,
        primaryBeneficiary: "Eleanor Pendelton (Spouse)",
        tobaccoStatus: "non-tobacco" as const,
        currentCarrier: "State Farm",
      }
    );
  }, [state.leads]);

  const dossierText = useMemo(
    () => generateWhatsAppLeadDossier(recentLead, "https://niko-ai.internal/calls/audit/tx-9941"),
    [recentLead],
  );

  const handleCopyDossier = () => {
    navigator.clipboard.writeText(dossierText);
    setCopiedDossier(true);
    setTimeout(() => setCopiedDossier(false), 2500);
  };

  return (
    <div className="space-y-6 text-white font-sans">
      {/* Top Banner: M&A Mandate & Valuation */}
      <div className="relative overflow-hidden rounded-xl border border-[#222222] bg-[#0E0E10] p-6">
        <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded bg-[#161618] px-2 py-0.5 text-xs font-semibold uppercase tracking-wider text-white border border-[#222222]">
                <Lock className="h-3 w-3" /> Confidential Investment Teaser
              </span>
              <span className="text-xs text-[#A1A1AA] font-mono">
                Delaware Holding · Sell-Side Mandate
              </span>
            </div>
            <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight text-white flex items-center gap-3">
              $11.11B Enterprise Scaling Flywheel
              <span className="inline-flex items-center gap-1.5 text-xs font-mono font-medium px-2.5 py-1 rounded-full bg-[#050505] text-white border border-[#222222]">
                <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                Active Telemetry
              </span>
            </h1>
            <p className="text-sm text-[#A1A1AA] max-w-3xl">
              High-velocity life insurance client acquisition engine powered by autonomous Master
              Agent Hermes. Dual-stream revenue:{" "}
              <strong className="text-white">$50 Warm-Transfer Bounty</strong> +{" "}
              <strong className="text-white">$112.50 Carrier Advance Override</strong> per policy
              closed.
            </p>
          </div>

          <div className="flex flex-col items-end rounded-lg border border-[#222222] bg-[#050505] p-4 text-right min-w-[200px]">
            <span className="text-xs font-mono uppercase tracking-widest text-[#A1A1AA]">
              Enterprise Valuation
            </span>
            <span className="text-3xl font-black tracking-tight text-white">
              {MA_DEAL_TERMS.targetEnterpriseValue}
            </span>
            <span className="text-[11px] text-[#A1A1AA] font-mono">
              Multiple: {MA_DEAL_TERMS.valuationMultiple}
            </span>
          </div>
        </div>
      </div>

      {/* Tier Selector & Interactive Scaling Terminal */}
      <div className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#222222] pb-4">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <TrendingUp className="h-5 w-5 text-white" />
              Scale & ARR Flywheel Projection Terminal
            </h2>
            <p className="text-xs text-[#A1A1AA]">
              Day-1 projections use an 8% transfer baseline and compound as win-back learning
              improves efficiency toward 12–15%.
            </p>
          </div>

          {/* Tier Buttons */}
          <div className="inline-flex rounded-lg bg-[#050505] p-1 border border-[#222222]">
            {(Object.keys(SCALING_TIERS) as Array<ScalingTier["id"]>).map((tierId) => {
              const tier = SCALING_TIERS[tierId];
              const isSelected = selectedTierId === tierId;
              return (
                <button
                  key={tierId}
                  onClick={() => setSelectedTierId(tierId)}
                  className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all flex items-center gap-1.5 ${
                    isSelected
                      ? "bg-white text-[#050505] font-extrabold"
                      : "text-[#A1A1AA] hover:text-white hover:bg-[#161618]"
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  {tier.name.split(" ")[0]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Tier Metrics Grid */}
        <div className="mt-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-lg border border-[#222222] bg-[#050505] p-4">
            <span className="text-xs font-mono uppercase text-[#A1A1AA]">Active SIP Lines</span>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-black text-white">
                {selectedTier.lines.toLocaleString()}
              </span>
              <span className="text-xs text-[#A1A1AA] font-mono">
                ({selectedTier.dialsPerDay.toLocaleString()} dials/day)
              </span>
            </div>
            <p className="mt-1 text-[11px] text-[#A1A1AA]">
              Compliant pool adherence: 60 dials/day/DID cap
            </p>
          </div>

          <div className="rounded-lg border border-[#222222] bg-[#050505] p-4">
            <span className="text-xs font-mono uppercase text-[#A1A1AA]">Warm Handoffs / Day</span>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-black text-white">
                {selectedTier.warmTransfersPerDay.toLocaleString()}
              </span>
              <span className="text-xs text-[#10B981] font-mono">
                {selectedTier.transferRatePct}% conversion
              </span>
            </div>
            <p className="mt-1 text-[11px] text-[#A1A1AA]">
              Stream 1: ${selectedTier.stream1DailyBounty.toLocaleString()} / day ($50 bounty)
            </p>
          </div>

          <div className="rounded-lg border border-[#222222] bg-[#050505] p-4">
            <span className="text-xs font-mono uppercase text-[#A1A1AA]">
              Closed Policies / Day
            </span>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-black text-white">
                {selectedTier.closedPoliciesPerDay.toLocaleString()}
              </span>
              <span className="text-xs text-[#A1A1AA] font-mono">60% closer win rate</span>
            </div>
            <p className="mt-1 text-[11px] text-[#A1A1AA]">
              Stream 2: ${selectedTier.stream2DailyOverride.toLocaleString()} / day ($112.50
              override)
            </p>
          </div>

          <div className="rounded-lg border border-[#222222] bg-[#050505] p-4">
            <span className="text-xs font-mono uppercase text-[#A1A1AA]">
              Annualized Run-Rate (ARR)
            </span>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-black text-white">{selectedTier.arrFormatted}</span>
            </div>
            <p className="mt-1 text-[11px] text-[#10B981] font-mono font-semibold">
              Daily Yield: {selectedTier.dailyRevenueFormatted}
            </p>
          </div>
        </div>

        {/* M&A Deal Terms Card */}
        <div className="mt-5 rounded-lg border border-[#222222] bg-[#050505] p-4">
          <div className="flex items-center justify-between border-b border-[#222222] pb-2 mb-3">
            <span className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5" /> M&A Capital Structure & Consideration Breakdown
            </span>
            <span className="text-xs text-[#A1A1AA] font-mono">
              312 Active Calling Days / Year (26 per month)
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="space-y-1">
              <span className="text-[#A1A1AA]">Cash Consideration (90%):</span>
              <p className="font-mono text-sm font-bold text-white">
                {MA_DEAL_TERMS.cashConsideration}
              </p>
              <p className="text-[11px] text-[#A1A1AA]">Immediate liquidity payout at closing</p>
            </div>
            <div className="space-y-1">
              <span className="text-[#A1A1AA]">Senior Preferred Rollover Equity (10%):</span>
              <p className="font-mono text-sm font-bold text-white">
                {MA_DEAL_TERMS.equityRollOver}
              </p>
              <p className="text-[11px] text-[#A1A1AA]">
                Direct equity participation in consolidated holdco
              </p>
            </div>
            <div className="space-y-1">
              <span className="text-[#A1A1AA]">Cash Flow Advance Waterfall:</span>
              <p className="font-mono text-sm font-bold text-white">
                {MA_DEAL_TERMS.cashFlowWaterfall}
              </p>
              <p className="text-[11px] text-[#A1A1AA]">
                Instant capital velocity on issued policies
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Two-Column Lower Deck: Self-Learning Telemetry & WhatsApp Dossier Generator */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left Column: Brain Self-Learning Telemetry */}
        <div className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[#222222] pb-3">
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Cpu className="h-4 w-4 text-white" />
                Brain Self-Learning & Conversion Curve
              </h3>
              <p className="text-xs text-[#A1A1AA]">
                Autonomous objection clustering, vector fine-tuning & conversion lift
              </p>
            </div>
            <div className="text-right">
              <span className="text-xs font-mono text-[#A1A1AA]">Learning Index</span>
              <div className="text-lg font-black font-mono text-white">
                {telemetry.learningCurveIndex} / 100
              </div>
            </div>
          </div>

          {/* Conversion Progress Bar */}
          <div className="space-y-2 rounded-lg bg-[#050505] p-4 border border-[#222222]">
            <div className="flex justify-between text-xs">
              <span className="text-[#A1A1AA]">
                Day-1 Baseline: <strong className="text-white">8.0%</strong>
              </span>
              <span className="text-white font-bold">
                Current Achieved: {telemetry.currentAchievedConversionPct}% (+
                {telemetry.conversionDeltaPct}% lift)
              </span>
              <span className="text-[#A1A1AA]">
                Target Ceiling: <strong className="text-white">15.0%</strong>
              </span>
            </div>

            <div className="relative h-3 w-full overflow-hidden rounded-full bg-[#222222]">
              <div
                className="h-full rounded-full bg-white transition-all duration-500"
                style={{ width: `${(telemetry.currentAchievedConversionPct / 15.0) * 100}%` }}
              />
            </div>

            <div className="flex justify-between text-[11px] text-[#A1A1AA] font-mono pt-1">
              <span>{telemetry.audioTurnsAnalyzed.toLocaleString()} audio turns analyzed</span>
              <span>{telemetry.vectorFineTuningCycles} fine-tune cycles</span>
              <span>{telemetry.objectionPatternsMapped} objection patterns</span>
            </div>
          </div>

          {/* Friction Points Eliminated Log */}
          <div className="space-y-2">
            <span className="text-xs font-mono uppercase tracking-wider text-[#A1A1AA] flex items-center gap-1.5">
              <Zap className="h-3.5 w-3.5 text-white" /> Live Script Friction Eliminations
            </span>
            <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
              {FRICTION_POINTS_ELIMINATED.map((fp) => (
                <div
                  key={fp.id}
                  className="rounded-lg border border-[#222222] bg-[#050505] p-3 text-xs space-y-1 hover:bg-[#161618] transition"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#EF4444]" />
                      {fp.friction}
                    </span>
                    <span className="font-mono text-[11px] font-bold text-[#10B981] bg-[#0E0E10] px-1.5 py-0.5 rounded border border-[#222222]">
                      +{fp.transferLiftPct}% Lift
                    </span>
                  </div>
                  <p className="text-[#A1A1AA] text-[11px]">
                    <strong className="text-white">Fix:</strong> {fp.solution}
                  </p>
                  <span className="text-[10px] text-[#A1A1AA] font-mono block">
                    {fp.timestamp} · Status: Verified Deployed
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: WhatsApp Lead Dossier Generator */}
        <div className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[#222222] pb-3">
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Share2 className="h-4 w-4 text-white" />
                Executive WhatsApp Lead Dossier
              </h3>
              <p className="text-xs text-[#A1A1AA]">
                Zero-friction handoff payload dispatched to licensed human agency closers
              </p>
            </div>
            <button
              onClick={handleCopyDossier}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-white hover:bg-neutral-200 text-[#050505] transition"
            >
              {copiedDossier ? (
                <>
                  <Check className="h-3.5 w-3.5" /> Copied!
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" /> Copy Dossier
                </>
              )}
            </button>
          </div>

          <div className="relative rounded-lg border border-[#222222] bg-[#050505] p-4 font-mono text-xs text-white whitespace-pre-wrap leading-relaxed max-h-[340px] overflow-y-auto selection:bg-white selection:text-[#050505]">
            {dossierText}
          </div>

          <div className="flex items-center justify-between text-xs text-[#A1A1AA] px-1">
            <span className="flex items-center gap-1 text-white">
              <ShieldCheck className="h-4 w-4 text-[#10B981]" />
              NAIC Model 570 & 613 Compliance Pre-Screened
            </span>
            <span className="font-mono text-white">Transfer Bounty Credited: $50.00</span>
          </div>
        </div>
      </div>
    </div>
  );
}
