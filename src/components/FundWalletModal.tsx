import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, CheckCircle2, CreditCard, Gauge, ShieldCheck, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import {
  NIKO_ENGINE_LIMITS,
  calculateDialerCapacity,
  calculateDepositUnlock,
  getVolumeTierPricing,
} from "@/lib/niko-engine";
import { createPendingSettlementRequest } from "@/lib/platform.functions";
import { cn } from "@/lib/utils";

const WHOP_DEPOSIT_PRESETS = [
  { amount: 500, label: "$500", sub: "Minimum Clear" },
  { amount: 1_000, label: "$1,000", sub: "Scale Deposit" },
  { amount: 2_500, label: "$2,500", sub: "50+ Transfers" },
] as const;

export interface FundWalletModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agencyId: string;
  agencyName: string;
  lockedCount: number;
  activeLines: number;
  cleanUploadedLeadsCount: number;
  onActiveLinesChange?: (nextLines: number, customRequested?: boolean) => Promise<void> | void;
  onSubmitted: () => Promise<void>;
}

/**
 * Whop-Style Elevate ACH Trust & Stripe Settlement Modal with Self-Serve 10–1,000 Line Slider,
 * Tiered Volume Discounts ($50 / $47.50 / $45 + $22k & $200k Daily Blocks), and CSV Cap Readout.
 */
export function FundWalletModal({
  open,
  onOpenChange,
  agencyId,
  agencyName,
  lockedCount,
  activeLines,
  cleanUploadedLeadsCount,
  onActiveLinesChange,
  onSubmitted,
}: FundWalletModalProps) {
  const initialLines = Math.max(NIKO_ENGINE_LIMITS.selfServeMinLines, activeLines || 10);
  const [sliderLines, setSliderLines] = useState(
    Math.min(NIKO_ENGINE_LIMITS.selfServeMaxLines, initialLines),
  );
  const [requestCustomLines, setRequestCustomLines] = useState(
    initialLines > NIKO_ENGINE_LIMITS.selfServeMaxLines,
  );
  const [customLineTarget, setCustomLineTarget] = useState(Math.max(1_100, initialLines));
  const [amount, setAmount] = useState<number>(NIKO_ENGINE_LIMITS.minimumDepositUsd);
  const [customMode, setCustomMode] = useState(false);
  const [rail, setRail] = useState<"elevate_ach" | "stripe">("elevate_ach");
  const [referenceCode, setReferenceCode] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      const safe = Math.max(NIKO_ENGINE_LIMITS.selfServeMinLines, activeLines || 10);
      setSliderLines(Math.min(NIKO_ENGINE_LIMITS.selfServeMaxLines, safe));
      setRequestCustomLines(safe > NIKO_ENGINE_LIMITS.selfServeMaxLines);
      if (safe > NIKO_ENGINE_LIMITS.selfServeMaxLines) setCustomLineTarget(safe);
    }
  }, [open, activeLines]);

  const effectiveLines = requestCustomLines ? customLineTarget : sliderLines;
  const pricing = getVolumeTierPricing(effectiveLines);
  const capacity = calculateDialerCapacity(
    effectiveLines,
    Math.max(0, cleanUploadedLeadsCount),
    amount,
  );
  const unlock = calculateDepositUnlock(
    Math.max(NIKO_ENGINE_LIMITS.minimumDepositUsd, amount),
    lockedCount,
    effectiveLines,
  );

  const submitTopUp = async (event: FormEvent) => {
    event.preventDefault();
    if (amount < NIKO_ENGINE_LIMITS.minimumDepositUsd) {
      toast.error(
        `Minimum wallet deposit is $${NIKO_ENGINE_LIMITS.minimumDepositUsd.toLocaleString()}.`,
      );
      return;
    }
    setSubmitting(true);
    try {
      if (onActiveLinesChange) {
        await onActiveLinesChange(effectiveLines, requestCustomLines);
      }
      const res = await createPendingSettlementRequest({
        data: {
          agencyId,
          amount,
          rail,
          ...(referenceCode.trim()
            ? { referenceCode: referenceCode.trim() }
            : requestCustomLines
              ? { referenceCode: `CUSTOM-${effectiveLines}L-${Date.now().toString().slice(-4)}` }
              : {}),
        },
      });
      toast.success(
        `Settlement request ${res.request.reference_code} ($${amount.toLocaleString()}) queued for ${agencyName}.`,
      );
      if (!res.adminAlert.success) {
        toast.warning(`Super-Admin WhatsApp alert was not sent: ${res.adminAlert.message}`);
      }
      setReferenceCode("");
      onOpenChange(false);
      await onSubmitted();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not submit deposit request.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto border-[#222222] bg-[#0E0E10] text-white">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base text-white">
            <Wallet className="h-4 w-4 text-white" />
            Fund Agency Transfer Wallet &amp; Line Allocation
          </DialogTitle>
          <DialogDescription className="text-[#A1A1AA]">
            Adjust self-serve concurrency (10–1,000 lines), unlock volume transfer discounts, and
            submit Elevate ACH or Stripe settlement funds ($500 minimum).
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void submitTopUp(e)} className="space-y-4 text-xs">
          {/* Self-Serve Concurrency Slider (10 - 1,000 lines) */}
          <div className="space-y-3 rounded-xl border border-[#222222] bg-[#050505] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Gauge className="h-4 w-4 text-white" />
                <span className="font-semibold text-white">
                  Self-Serve Active Lines (10–1,000)
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-lg font-bold tabular-nums text-white">
                  {effectiveLines.toLocaleString()} lines
                </span>
                <span className="rounded border border-[#222222] bg-[#0E0E10] px-2 py-0.5 font-mono text-[10px] font-semibold text-white">
                  ${pricing.transferRateUsd.toFixed(2)}/xfer
                </span>
              </div>
            </div>

            {!requestCustomLines ? (
              <div className="space-y-2">
                <Slider
                  aria-label="Self-serve active dialer lines"
                  value={[sliderLines]}
                  min={NIKO_ENGINE_LIMITS.selfServeMinLines}
                  max={NIKO_ENGINE_LIMITS.selfServeMaxLines}
                  step={10}
                  onValueChange={(vals) => {
                    const next = vals[0] ?? 10;
                    setSliderLines(next);
                  }}
                />
                <div className="flex items-center justify-between font-mono text-[10px] text-[#A1A1AA]">
                  <span>10 lines ($50/xfer)</span>
                  <span>100 lines ($47.50/xfer)</span>
                  <span>1,000 lines ($45/xfer)</span>
                </div>
              </div>
            ) : (
              <div className="space-y-2 rounded-lg border border-[#222222] bg-[#0E0E10] p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-semibold text-white">
                    Custom Enterprise Allocation (&gt;1,000 lines · Requires Super-Admin Approval)
                  </span>
                </div>
                <Input
                  type="number"
                  min={1_001}
                  max={10_000}
                  step={100}
                  value={customLineTarget}
                  onChange={(e) =>
                    setCustomLineTarget(Math.max(1_001, Number(e.target.value) || 1100))
                  }
                  aria-label="Custom line target above 1000"
                  className="border-[#222222] bg-[#050505] font-mono text-xs text-white"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRequestCustomLines((v) => !v)}
                className="cursor-pointer font-mono text-[11px] text-white underline underline-offset-2 hover:text-neutral-300"
              >
                {requestCustomLines
                  ? "Return to 10–1,000 Self-Serve Slider"
                  : "Need >1,000 lines? Request Admin Custom Approval"}
              </button>

              {pricing.dailyBlockPriceUsd !== null && (
                <button
                  type="button"
                  onClick={() => {
                    setCustomMode(true);
                    setAmount(pricing.dailyBlockPriceUsd ?? 22_000);
                  }}
                  className="cursor-pointer rounded-lg border border-[#222222] bg-[#0E0E10] px-2.5 py-1 font-mono text-[10px] font-semibold text-white hover:bg-[#161618] whitespace-nowrap"
                >
                  Apply ${pricing.dailyBlockPriceUsd.toLocaleString()} Daily Block (Save $
                  {pricing.dailyBlockSavingsUsd.toLocaleString()}/day)
                </button>
              )}
            </div>

            {pricing.requiresCustomApproval && (
              <div className="flex items-center gap-2 rounded-lg border border-[#222222] bg-[#0E0E10] px-2.5 py-1.5 text-[11px] text-white">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#A1A1AA]" />
                <span>
                  Allocations above 1,000 lines queue for Super-Admin SIP trunk capacity sign-off.
                </span>
              </div>
            )}
          </div>

          {/* Settlement Rail */}
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: "elevate_ach", label: "Elevate ACH Trust" },
                { id: "stripe", label: "Stripe Instant" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRail(opt.id)}
                className={cn(
                  "cursor-pointer rounded-xl border px-3 py-2.5 font-semibold transition-colors whitespace-nowrap",
                  rail === opt.id
                    ? "border-white bg-white text-[#050505]"
                    : "border-[#222222] bg-[#050505] text-[#A1A1AA] hover:text-white",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Whop Quick Deposit Presets & Custom Amount */}
          <div className="space-y-2">
            <span className="block font-medium text-white">
              Whop Deposit Tiers ($500 Minimum · Tiered Rate ${pricing.transferRateUsd.toFixed(2)}
              /xfer)
            </span>
            <div className="grid grid-cols-2 gap-2">
              {WHOP_DEPOSIT_PRESETS.map((preset) => {
                const selected = !customMode && amount === preset.amount;
                const transfersAtTier = Math.floor(preset.amount / pricing.transferRateUsd);
                return (
                  <button
                    key={preset.amount}
                    type="button"
                    onClick={() => {
                      setCustomMode(false);
                      setAmount(preset.amount);
                    }}
                    className={cn(
                      "cursor-pointer rounded-xl border px-3 py-2.5 text-left transition-colors",
                      selected
                        ? "border-white bg-[#161618] text-white"
                        : "border-[#222222] bg-[#050505] text-[#A1A1AA] hover:text-white",
                    )}
                  >
                    <div className="font-mono text-sm font-bold tabular-nums text-white">
                      {preset.label}
                    </div>
                    <div className="text-[11px] text-[#A1A1AA] tabular-nums">
                      {preset.sub} · {transfersAtTier} transfers
                    </div>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setCustomMode(true)}
                className={cn(
                  "cursor-pointer rounded-xl border px-3 py-2.5 text-left transition-colors",
                  customMode
                    ? "border-white bg-[#161618] text-white"
                    : "border-[#222222] bg-[#050505] text-[#A1A1AA] hover:text-white",
                )}
              >
                <div className="text-sm font-bold text-white">Custom Amount</div>
                <div className="text-[11px] text-[#A1A1AA]">$500 minimum / Daily block</div>
              </button>
            </div>

            {customMode && (
              <div className="space-y-1 pt-1">
                <Input
                  type="number"
                  min={NIKO_ENGINE_LIMITS.minimumDepositUsd}
                  step={50}
                  value={amount}
                  onChange={(e) =>
                    setAmount(
                      Math.max(NIKO_ENGINE_LIMITS.minimumDepositUsd, Number(e.target.value) || 500),
                    )
                  }
                  aria-label="Custom deposit amount USD"
                  className="border-[#222222] bg-[#050505] font-mono text-sm text-white"
                />
                <p className="font-mono text-[11px] text-[#A1A1AA] tabular-nums">
                  Funds {capacity.affordableTransfers.toLocaleString()} qualified transfers at $
                  {pricing.transferRateUsd.toFixed(2)}/transfer ({pricing.label}).
                </p>
              </div>
            )}
          </div>

          {/* Live Dialer Capacity & CSV Lead Cap Comparison */}
          <div className="space-y-2 rounded-xl border border-[#222222] bg-[#050505] p-3.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-white">
                Live Dialer &amp; CSV Lead Capacity
              </span>
              <span className="font-mono text-[10px] uppercase text-white">{pricing.label}</span>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
              <span className="text-[#A1A1AA]">Active dialer lines</span>
              <span className="text-right font-mono tabular-nums text-white">
                {effectiveLines.toLocaleString()}
              </span>
              <span className="text-[#A1A1AA]">Daily dials (lines × 60)</span>
              <span className="text-right font-mono tabular-nums text-white">
                {capacity.dailyDials.toLocaleString()}
              </span>
              <span className="text-[#A1A1AA]">Max daily transfers (8%)</span>
              <span className="text-right font-mono tabular-nums text-white">
                {capacity.maxDailyTransfers.toLocaleString()}
              </span>
              <span className="text-[#A1A1AA]">Max monthly transfers (26 days)</span>
              <span className="text-right font-mono tabular-nums text-white">
                {capacity.maxMonthlyTransfers.toLocaleString()}
              </span>
              <span className="text-[#A1A1AA]">Clean CSV leads available</span>
              <span className="text-right font-mono tabular-nums text-white">
                {cleanUploadedLeadsCount.toLocaleString()}
              </span>
              <span className="text-[#A1A1AA]">Volume transfer rate</span>
              <span className="text-right font-mono tabular-nums text-white">
                ${pricing.transferRateUsd.toFixed(2)} / transfer
              </span>
            </div>
            <p className="border-t border-[#222222] pt-2 text-[11px] text-[#A1A1AA] tabular-nums">
              This deposit affords {capacity.affordableTransfers.toLocaleString()} transfers; usable
              runway is capped at <strong className="text-white">{capacity.cappedTransfers.toLocaleString()}</strong> by
              26-day line capacity and uploaded clean leads.
            </p>
          </div>

          <label className="block space-y-1.5 text-[#A1A1AA]">
            <span>Wire / ACH / Stripe Reference (Optional)</span>
            <Input
              value={referenceCode}
              onChange={(e) => setReferenceCode(e.target.value)}
              placeholder={rail === "elevate_ach" ? "ELV-ACH-9021" : "pi_3Qx8..."}
              className="border-[#222222] bg-[#050505] font-mono text-xs text-white"
            />
          </label>

          {lockedCount > 0 && (
            <div className="flex items-center gap-2 rounded-xl border border-[#222222] bg-[#050505] p-3 text-white tabular-nums">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#10B981]" />
              <span>
                Confirming ${amount.toLocaleString()} unlocks{" "}
                <strong>{unlock.unlockedLeads.toLocaleString()}</strong> of {lockedCount} locked
                lead(s) at ${pricing.transferRateUsd.toFixed(2)}/transfer upon settlement.
              </span>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-[#A1A1AA]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#10B981]" />
              &gt;20s closer talk-time rule
            </span>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                className="border-[#222222] bg-[#050505] text-white hover:bg-[#161618]"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={submitting}
                className="bg-white font-semibold text-[#050505] hover:bg-neutral-200 whitespace-nowrap"
              >
                <CreditCard className="mr-1.5 h-3.5 w-3.5" />
                {submitting ? "Submitting…" : `Submit $${amount.toLocaleString()} Request`}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
