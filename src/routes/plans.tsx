import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowRight, Clock, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { requireUser } from "@/lib/auth-guard";
import { getAgencyAccessStatus, notifySetupPaymentSubmitted } from "@/lib/platform.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FOUNDER_BETA_PLAN } from "@/lib/beta-plan";
import { ByoSipTrunkGate, type VerifiedSipTrunk } from "@/components/common/ByoSipTrunkGate";

export const Route = createFileRoute("/plans")({
  ssr: false,
  beforeLoad: () => requireUser("/plans"),
  validateSearch: (search: Record<string, unknown>) =>
    search["payment"] === "received" ? { payment: "received" as const } : {},
  head: () => ({
    meta: [
      { title: "Activate $2,500 Enterprise Launch · Niko Winback" },
      {
        name: "description",
        content:
          "Activate your $2,500 Month-1 Enterprise Launch with up to 1,000 lines, 10 complimentary warm transfers, and a 14-day guarantee.",
      },
      { property: "og:title", content: "Activate $2,500 Enterprise Launch · Niko Winback" },
      {
        property: "og:description",
        content: "50 Founder agency spots. $2,500 for one month, 26 active calling days.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PlansPage,
});

type Entry = { agency_name: string; status: string; created_at: string };

export function buildLemonSqueezyCheckoutUrl(params: {
  checkoutBaseUrl?: string;
  tenantId?: string;
  email?: string;
  agencyName?: string;
  ownerName?: string;
  paymentType?: "setup" | "wallet_topup";
  successUrl?: string;
}): string | null {
  const base = params.checkoutBaseUrl?.trim();
  if (!base) return null;
  try {
    const url = new URL(base);
    if (url.protocol !== "https:") return null;
    if (params.email?.trim()) {
      url.searchParams.set("checkout[email]", params.email.trim());
      url.searchParams.set("checkout[custom][email]", params.email.trim());
    }
    if (params.ownerName?.trim()) {
      url.searchParams.set("checkout[name]", params.ownerName.trim());
    }
    if (params.tenantId?.trim()) {
      url.searchParams.set("checkout[custom][tenant_id]", params.tenantId.trim());
    }
    if (params.agencyName?.trim()) {
      url.searchParams.set("checkout[custom][agency_name]", params.agencyName.trim());
    }
    url.searchParams.set("checkout[custom][payment_type]", params.paymentType ?? "setup");
    if (params.successUrl?.startsWith("https://")) {
      url.searchParams.set("checkout[success_url]", params.successUrl);
    }
    return url.toString();
  } catch {
    return null;
  }
}

function PlansPage() {
  const { payment } = Route.useSearch();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [entry, setEntry] = useState<Entry | null>(null);
  const [userMeta, setUserMeta] = useState<{ id: string; email: string } | null>(null);
  const [verifiedSip, setVerifiedSip] = useState<VerifiedSipTrunk | null>(null);
  const [form, setForm] = useState({
    owner_name: "",
    agency_name: "",
    phone: "",
    whatsapp: "",
    target_lines: 100,
  });

  useEffect(() => {
    void (async () => {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return;
      setUserMeta({ id: u.user.id, email: u.user.email ?? "" });
      try {
        const status = await getAgencyAccessStatus();
        if (status.paid && status.approved) {
          void navigate({ to: "/agency/dashboard", replace: true });
          return;
        }
        if ((status.paid || status.pendingApproval) && !status.approved && payment !== "received") {
          void navigate({ to: "/plans", search: { payment: "received" }, replace: true });
          return;
        }
      } catch {
        // Keep user on /plans checkout & provisioning flow if status lookup is unavailable
      }
      const { data: w } = await supabase
        .from("founder_waitlist")
        .select("agency_name,status,created_at")
        .eq("user_id", u.user.id)
        .maybeSingle();
      if (w) setEntry(w);
    })();
  }, [navigate, payment]);

  const lemonSqueezyUrl = buildLemonSqueezyCheckoutUrl({
    checkoutBaseUrl: import.meta.env["VITE_LEMONSQUEEZY_CHECKOUT_URL"] as string | undefined,
    tenantId: userMeta?.id,
    email: userMeta?.email,
    agencyName: form.agency_name || entry?.agency_name,
    ownerName: form.owner_name,
    paymentType: "setup",
    successUrl:
      typeof window !== "undefined"
        ? new URL("/plans?payment=received", window.location.origin).toString()
        : undefined,
  });

  const reserve = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifiedSip) {
      toast.error("Verify your active BYO SIP trunk above before launching checkout.");
      return;
    }
    const phone = form.phone.replace(/[^\d+]/g, "");
    if (!/^\+?1?\d{10}$/.test(phone)) {
      toast.error("Enter a valid US phone number.");
      return;
    }
    if (form.target_lines < 10 || form.target_lines > 1000) {
      toast.error("Self-serve lines must be between 10 and 1,000.");
      return;
    }
    setBusy(true);
    try {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) throw new Error("Please sign in again.");
      const row = {
        user_id: u.user.id,
        email: u.user.email ?? null,
        owner_name: form.owner_name.trim().slice(0, 120),
        agency_name: form.agency_name.trim().slice(0, 160),
        phone,
        whatsapp: form.whatsapp.trim().slice(0, 30) || null,
        target_lines: form.target_lines,
      };
      const { error } = await supabase.from("founder_waitlist").insert(row);
      if (error) throw error;

      const refCode = `LS-SET-${u.user.id.slice(0, 6).toUpperCase()}`;
      await notifySetupPaymentSubmitted({
        data: {
          agencyId: u.user.id,
          agencyName: row.agency_name,
          amountUsd: FOUNDER_BETA_PLAN.betaPriceUsd,
          paymentReference: refCode,
          railLabel: lemonSqueezyUrl
            ? "Lemon Squeezy ($2,500 Setup)"
            : "Enterprise Wire / Founder Seat",
        },
      }).catch(() => undefined);

      if (lemonSqueezyUrl) {
        toast.success("Launching secure $2,500 Lemon Squeezy checkout…");
        window.location.assign(lemonSqueezyUrl);
        return;
      }

      setEntry({
        agency_name: row.agency_name,
        status: "waiting",
        created_at: new Date().toISOString(),
      });
      toast.success("Enterprise Launch application logged & Admin desk alerted.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not submit activation.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#050505] px-4 py-16 text-white">
      <div className="mx-auto max-w-xl">
        {payment === "received" ? (
          <div className="space-y-4 rounded-2xl border border-[#222222] bg-[#0E0E10] p-8 text-center">
            <ShieldCheck className="mx-auto h-9 w-9 text-[#10B981]" />
            <div className="font-mono text-[11px] uppercase tracking-wider text-[#A1A1AA]">
              Niko Enterprise — Invite-Only Partner Sandbox (Partner Code: NIKO2026)
            </div>
            <h1 className="text-2xl font-bold text-white">
              Payment Received · Dedicated Tenant Provisioning
            </h1>
            <p className="text-sm leading-relaxed text-[#D4D4D8]">
              Your dedicated isolated production enterprise tenant node is being provisioned and
              will be approved within <strong>24 hours (typically under 1 hour)</strong>. You will
              receive an <strong>instant email notification</strong> (instant activation email) the
              exact second your workspace goes live.
            </p>
            <p className="text-xs leading-relaxed text-[#A1A1AA]">
              Includes 10 Free Qualified Warm Transfers (&gt;20s closer talk time), live reporting,
              dedicated closer sub-agents, and our written Beta Performance Guarantee: if we
              don&apos;t deliver all 10 qualified transfers as promised, you get a full refund.
            </p>
          </div>
        ) : (
          <>
            <div className="text-center">
              <span className="font-mono text-xs font-bold uppercase tracking-wider text-[#A1A1AA]">
                Invite-Only Partner Sandbox (Partner Code: NIKO2026) · Full Beta Performance &amp;
                Refund Guarantee
              </span>
              <h1 className="mt-2 text-3xl font-bold text-white">
                Activate $2,500 Enterprise Launch
              </h1>
              <p className="mt-2 text-[#A1A1AA]">
                <span className="line-through opacity-60">$5,000</span>{" "}
                <span className="font-semibold text-white">
                  ${FOUNDER_BETA_PLAN.betaPriceUsd.toLocaleString()}
                </span>{" "}
                for Month 1 · Up to 1,000 lines · 10 Free Qualified Warm Transfers (&gt;20s talk
                time)
              </p>
            </div>

            {entry ? (
              <div className="mt-10 space-y-4 rounded-2xl border border-[#222222] bg-[#0E0E10] p-7 text-center">
                <Clock className="mx-auto h-8 w-8 text-white" />
                <h2 className="text-lg font-semibold text-white">
                  {entry.agency_name} — Dedicated Tenant Ready for Provisioning
                </h2>
                <p className="text-sm text-[#A1A1AA]">
                  Your $2,500 Month-1 rate is reserved with 10 Free Qualified Warm Transfers
                  (&gt;20s closer talk time) and a Full Beta Performance &amp; Refund Guarantee.
                  Upon settlement, your dedicated isolated production tenant is provisioned and
                  approved within 24 hours (typically under 1 hour) with instant email activation.
                </p>
                <div className="text-left">
                  <ByoSipTrunkGate
                    defaultAgencyName={entry.agency_name}
                    defaultEmail={userMeta?.email ?? ""}
                    defaultLines={form.target_lines}
                    onSipVerified={setVerifiedSip}
                    renderCheckoutAction={({ sipVerified }) =>
                      lemonSqueezyUrl && sipVerified ? (
                        <a
                          href={lemonSqueezyUrl}
                          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-semibold text-[#050505] hover:bg-neutral-200"
                        >
                          Activate $2,500 Enterprise Launch (10 Free Transfers + 14-Day Guarantee)
                          <ArrowRight className="h-4 w-4 shrink-0" />
                        </a>
                      ) : null
                    }
                  />
                </div>
                <p className="text-xs text-[#A1A1AA]">
                  Reserved {new Date(entry.created_at).toLocaleDateString()} · Status:{" "}
                  {entry.status}
                </p>
              </div>
            ) : (
              <form
                onSubmit={reserve}
                className="mt-10 space-y-4 rounded-2xl border border-[#222222] bg-[#0E0E10] p-7"
              >
                <ul className="space-y-2 text-sm text-white">
                  {[
                    "Up to 1,000 active lines · 60 calls per line per day",
                    "10 complimentary qualified warm transfers included",
                    "100-line ($47.50/xfer) & 1,000-line ($45/xfer) volume discounts",
                    "TCPA & Federal DNC firewall, 8 AM–8 PM local Mon–Sat",
                    "14-Day Performance Guarantee · Zero data loss",
                  ].map((f) => (
                    <li key={f} className="flex items-center gap-2">
                      <span className="h-2 w-2 shrink-0 rounded-full bg-[#10B981]" />
                      {f}
                    </li>
                  ))}
                </ul>
                <Input
                  required
                  placeholder="Principal / Owner name"
                  value={form.owner_name}
                  onChange={(e) => setForm({ ...form, owner_name: e.target.value })}
                  className="border-[#222222] bg-[#050505] text-white"
                />
                <Input
                  required
                  placeholder="Insurance Agency / IMO name"
                  value={form.agency_name}
                  onChange={(e) => setForm({ ...form, agency_name: e.target.value })}
                  className="border-[#222222] bg-[#050505] text-white"
                />
                <Input
                  required
                  placeholder="Phone (+1 555 123 4567)"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="border-[#222222] bg-[#050505] font-mono text-white"
                />
                <Input
                  placeholder="Closer WhatsApp (optional)"
                  value={form.whatsapp}
                  onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
                  className="border-[#222222] bg-[#050505] font-mono text-white"
                />
                <label className="block text-xs text-[#A1A1AA]">
                  Self-serve outbound lines (10–1,000)
                  <Input
                    type="number"
                    min={10}
                    max={1000}
                    value={form.target_lines}
                    onChange={(e) => setForm({ ...form, target_lines: Number(e.target.value) })}
                    className="mt-1 border-[#222222] bg-[#050505] font-mono text-white"
                  />
                </label>

                <ByoSipTrunkGate
                  defaultAgencyName={form.agency_name}
                  defaultContactName={form.owner_name}
                  defaultEmail={userMeta?.email ?? ""}
                  defaultPhone={form.phone || form.whatsapp}
                  defaultLines={form.target_lines}
                  onSipVerified={setVerifiedSip}
                  renderCheckoutAction={({ sipVerified }) => (
                    <Button
                      type="submit"
                      className="w-full bg-white py-3 text-sm font-semibold text-[#050505] hover:bg-neutral-200 disabled:opacity-50"
                      disabled={busy || !sipVerified}
                    >
                      {busy
                        ? "Activating Launch…"
                        : sipVerified
                          ? "Activate $2,500 Enterprise Launch (10 Free Transfers + 14-Day Guarantee)"
                          : "Verify BYO SIP Trunk Above to Unlock $2,500 Checkout"}
                    </Button>
                  )}
                />

                <p className="flex items-center justify-center gap-1.5 text-center text-xs text-[#A1A1AA]">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#10B981]" />
                  Upon $2,500 Lemon Squeezy settlement, your dedicated isolated production tenant is
                  provisioned and approved within 24 hours (typically under 1 hour) with instant
                  email activation.
                </p>
              </form>
            )}
          </>
        )}
      </div>
    </main>
  );
}
