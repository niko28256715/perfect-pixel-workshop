import { LifeBuoy } from "lucide-react";

export function BetaGuaranteeBanner() {
  return (
    <aside className="flex items-start gap-3 rounded-xl border border-border bg-card/60 px-4 py-3 text-sm text-foreground">
      <LifeBuoy className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="leading-relaxed">
        <strong>Public Beta v1.0:</strong> If you encounter any issue—or if you do not receive
        your 10 free qualified transfers, live reports, and dedicated closer sub-agents as
        promised—contact our Customer Support Desk immediately and we will either customize the
        fix for your agency or issue a full refund.
      </p>
    </aside>
  );
}
