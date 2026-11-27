import { LifeBuoy } from "lucide-react";

export function BetaGuaranteeBanner() {
  return (
    <aside className="flex items-start gap-3 rounded-xl border border-border bg-card/60 px-4 py-3 text-sm text-foreground">
      <LifeBuoy className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="leading-relaxed">
        <strong>
          Niko Enterprise — Invite-Only Partner Sandbox (Partner Code: NIKO2026) · Written Beta
          Performance Guarantee:
        </strong>{" "}
        A single closed U.S. Term Life, Final Expense, or IUL policy pays $1,200–$3,500+ in
        commission—closing just 1 or 2 of your{" "}
        <strong>10 free qualified warm transfers (&gt;20s closer talk time)</strong> covers your
        entire $2,500 Month-1 setup fee, backed by our written Beta Performance Guarantee: if we
        don&apos;t deliver all 10 qualified transfers as promised, you get a full refund. Upon
        $2,500 Lemon Squeezy settlement, your dedicated isolated enterprise tenant node is
        provisioned and approved within <strong>24 hours (typically under 1 hour)</strong> with an
        instant email notification the exact second it goes live.
      </p>
    </aside>
  );
}
