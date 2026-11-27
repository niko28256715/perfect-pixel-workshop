import { LifeBuoy } from "lucide-react";

export function BetaGuaranteeBanner() {
  return (
    <aside className="flex items-start gap-3 rounded-xl border border-border bg-card/60 px-4 py-3 text-sm text-foreground">
      <LifeBuoy className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="leading-relaxed">
        <strong>
          Niko Enterprise — Invite-Only Partner Sandbox (Partner Code: NIKO2026) · Full Beta
          Performance &amp; Refund Guarantee:
        </strong>{" "}
        Your $2,500 Month-1 Enterprise Launch includes{" "}
        <strong>10 Free Qualified Warm Transfers (&gt;20s closer talk time)</strong>. If your agency
        does not receive its 10 free qualified transfers, live reporting, and dedicated closer
        sub-agents as promised, contact our Customer Support Desk immediately and we will either
        customize the engineering fix for your agency or issue a full refund. Upon $2,500 Lemon
        Squeezy settlement, your dedicated isolated production tenant is provisioned and approved
        within <strong>24 hours (typically under 1 hour)</strong> with instant email activation.
      </p>
    </aside>
  );
}
