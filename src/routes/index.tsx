import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import {
  Zap,
  Clock,
  PhoneCall,
  CheckCircle2,
  XCircle,
  ArrowRight,
  Calculator,
  Sparkles,
} from "lucide-react";

import { DemoCallCard } from "@/components/landing/DemoCallCard";
import { BetaGuaranteeBanner } from "@/components/common/BetaGuaranteeBanner";
import { InviteGate } from "@/components/InviteGate";
import { NikoVisorAvatar } from "@/components/NikoVisorAvatar";
import { submitWaitlistInquiry } from "@/lib/learning.functions";
import {
  BASE_WARM_TRANSFER_RATE,
  CALLS_PER_LINE_PER_DAY,
  DAILY_LEARNING_COMPOUND_RATE,
  ACTIVE_CALLING_DAYS_PER_MONTH,
} from "@/lib/flywheel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Niko Autonomous AI Voice Operations Platform" },
      {
        name: "description",
        content:
          "Autonomous voice operations that re-engage lapsed life insurance policyholders and connect interested prospects live with your agency closers.",
      },
      { property: "og:title", content: "Niko Autonomous AI Voice Operations Platform" },
      {
        property: "og:description",
        content:
          "Autonomous voice operations that re-engage lapsed life insurance policyholders and connect interested prospects live with your agency closers.",
      },
    ],
  }),
  component: LandingPage,
});

function LandingPage() {
  return (
    <InviteGate>
      <LandingContent />
    </InviteGate>
  );
}

function LandingContent() {
  const [lineCount, setLineCount] = useState(100);
  const dailyDials = lineCount * CALLS_PER_LINE_PER_DAY;
  const conversionRateOnDay = (day: number) =>
    BASE_WARM_TRANSFER_RATE * (1 + DAILY_LEARNING_COMPOUND_RATE) ** day;
  const dayTwentySixConversionRate = conversionRateOnDay(ACTIVE_CALLING_DAYS_PER_MONTH - 1);
  const baselineDailyWarmTransfers = Math.round(dailyDials * BASE_WARM_TRANSFER_RATE);
  const baselineMonthlyTransfers = baselineDailyWarmTransfers * ACTIVE_CALLING_DAYS_PER_MONTH;
  const learnedMonthlyTransfers = Array.from({ length: ACTIVE_CALLING_DAYS_PER_MONTH }, (_, day) =>
    Math.round(dailyDials * conversionRateOnDay(day)),
  ).reduce((total, transfers) => total + transfers, 0);

  // Contact Form State
  const [contactName, setContactName] = useState("");
  const [contactAgency, setContactAgency] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactVolume, setContactVolume] = useState("1000-5000");
  const [contactMessage, setContactMessage] = useState("");
  const [contactSubmitting, setContactSubmitting] = useState(false);

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactName.trim() || !contactEmail.trim() || !contactAgency.trim()) {
      toast.error("Please fill in your name, agency name, and work email.");
      return;
    }
    setContactSubmitting(true);
    try {
      await submitWaitlistInquiry({
        data: {
          ownerName: contactName.trim(),
          agencyName: contactAgency.trim(),
          email: contactEmail.trim(),
          phone: contactPhone.trim(),
          volumeTier: contactVolume,
          message: contactMessage.trim(),
        },
      });
      toast.success(
        `Thank you ${contactName.trim()}! Your agency application has been saved to the Super-Admin Executive Queue.`,
      );
      setContactName("");
      setContactAgency("");
      setContactEmail("");
      setContactPhone("");
      setContactMessage("");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not submit your agency application.",
      );
    } finally {
      setContactSubmitting(false);
    }
  };

  const openBetaOnboarding = () => {
    window.dispatchEvent(
      new CustomEvent("niko:open-login", { detail: { tier: "enterprise", mode: "signup" } }),
    );
  };

  return (
    <div className="space-y-24 py-6 text-foreground select-none">
      <BetaGuaranteeBanner />
      {/* 1. HOME HERO: Live Consultative Voice Closer */}
      <section
        id="hero"
        className="relative -mx-4 overflow-hidden rounded-[2rem] bg-glow-hero px-4 pt-8 pb-10 sm:-mx-6 sm:px-10"
      >
        <div className="mx-auto max-w-3xl text-center">
          <p className="font-mono text-xs font-bold uppercase tracking-[0.18em] text-primary">
            Niko Enterprise — Invite-Only Partner Sandbox (Partner Code: NIKO2026)
          </p>
          <h1 className="mt-3 font-hero text-4xl font-extrabold leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl">
            <span className="text-foreground/90">Speak Live With</span>
            <br />
            <span className="text-gradient-brand">Niko Enterprise Closer</span>
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
            Start an untimed consultative discovery call, review grounded ROI math (60
            dials/line/day, 8% baseline transfers), and activate the $2,500 Month-1 Enterprise
            Launch with <strong>10 Free Qualified Warm Transfers (&gt;20s closer talk time)</strong>
            , a <strong>Full Beta Performance &amp; Refund Guarantee</strong>, and dedicated
            isolated production tenant provisioning within{" "}
            <strong>24 hours (typically under 1 hour)</strong>.
          </p>
        </div>

        <div className="mt-8">
          <DemoCallCard />
        </div>

        <div className="mt-10 grid gap-4 sm:grid-cols-3">
          {[
            { value: "60", label: "Calls per line, daily" },
            { value: "8%", label: "Baseline transfer rate" },
            { value: "$2,500", label: "Enterprise Launch activation" },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-2xl border border-border/70 bg-card/40 px-5 py-4 text-center backdrop-blur-md"
            >
              <div className="font-hero text-3xl font-bold text-foreground">{stat.value}</div>
              <div className="mt-1 text-[11px] uppercase tracking-wider text-muted-foreground">
                {stat.label}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={openBetaOnboarding}
            className="rounded-full bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
          >
            Get started
          </button>
          <Link
            to="/plans"
            className="flex items-center gap-1.5 rounded-full border border-border px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-card/60"
          >
            Apply for Onboarding ($2,500) <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {/* Tilted marquee band */}
        <div className="relative mt-12 -mx-10 -rotate-2 border-y border-border bg-card/80 py-3 backdrop-blur">
          <div className="flex w-max animate-marquee gap-8 whitespace-nowrap font-hero text-sm font-semibold tracking-wide text-foreground/85">
            {[0, 1].map((copy) =>
              [
                "Lapsed policies",
                "Live transfers",
                "Sentinel · Apollo · Aero",
                "WhatsApp hot deals",
                "Self-learning brain",
                "Calling 8 AM – 8 PM",
                "Compliance first",
              ].map((item) => (
                <span key={`${copy}-${item}`} className="flex items-center gap-8">
                  {item}
                  <Sparkles className="h-4 w-4 text-primary" />
                </span>
              )),
            )}
          </div>
        </div>
      </section>

      {/* Stats band */}
      <section className="grid grid-cols-2 gap-6 rounded-2xl border border-border bg-card/40 px-6 py-8 text-center sm:grid-cols-4">
        {[
          { value: "6,000", label: "Calls a day on 100 lines" },
          { value: "480", label: "Live transfers a day" },
          { value: "10", label: "Free proof transfers" },
          { value: "$50", label: "Per qualified transfer" },
        ].map((stat) => (
          <div key={stat.label}>
            <div className="font-hero text-3xl font-bold text-foreground sm:text-4xl">
              {stat.value}
            </div>
            <div className="mt-1 text-xs text-muted-foreground">{stat.label}</div>
          </div>
        ))}
      </section>

      {/* 2. INTERACTIVE DEAL-FLOW & WINBACK CALCULATOR */}
      <section
        id="roi-calculator"
        className="glass-card rounded-3xl p-8 sm:p-12 shadow-2xl relative overflow-hidden"
      >
        <div className="text-center max-w-2xl mx-auto mb-10">
          <span className="text-xs font-mono font-bold uppercase tracking-wider text-primary">
            POSITIVE WINBACK MODELING
          </span>
          <h2 className="text-3xl font-bold text-foreground mt-1">
            Your Contracted Lines. Measurable Winback Volume.
          </h2>
          <p className="text-sm text-muted-foreground mt-2">
            Model calls and warm transfers using your admin-assigned outbound lines. The baseline
            starts at an 8% warm-transfer conversion rate, then compounds as the system learns.
          </p>
          <div className="mt-4 inline-flex rounded-full border border-primary/30 bg-primary/10 px-4 py-2 text-[10px] font-mono font-bold tracking-wider text-primary">
            60 CALLS PER LINE DAILY · 8% STARTING CONVERSION
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
          <div className="lg:col-span-5 flex flex-col justify-center">
            <div className="rounded-2xl border border-border bg-card/70 p-6 sm:p-8">
              <div className="mb-6 flex items-end justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-foreground">
                    Contracted calling lines
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Minimum configuration: 10 lines
                  </p>
                </div>
                <div className="text-right">
                  <div className="font-mono text-4xl font-semibold tracking-tight text-primary">
                    {lineCount}
                  </div>
                  <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                    lines
                  </div>
                </div>
              </div>
              <Slider
                aria-label="Contracted calling lines"
                value={[lineCount]}
                min={100}
                max={1000}
                step={10}
                onValueChange={(value) => setLineCount(value[0] ?? 100)}
              />
              <div className="mt-2 flex justify-between text-[11px] font-mono text-muted-foreground">
                <span>100 lines</span>
                <span>1,000 lines</span>
              </div>
              <div className="mt-7 rounded-xl border border-border bg-background/50 p-4">
                <div className="text-xs font-semibold text-foreground">
                  Concurrency is set by your contract
                </div>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Your administrator assigns the active calling lines. This estimate uses only those
                  lines and does not assume extra simultaneous calls or automatic capacity after the
                  contract.
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 rounded-2xl border border-border bg-card/75 p-6 sm:p-8">
            <div className="mb-5 flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-foreground">Projected call outcomes</div>
                <div className="mt-1 text-xs text-muted-foreground">
                  One month of operations includes 26 active calling days
                </div>
              </div>
              <div className="rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-right">
                <div className="font-mono text-lg font-semibold text-primary">
                  {Math.round(BASE_WARM_TRANSFER_RATE * 100)}%
                </div>
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  base rate
                </div>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-background/50 p-5">
                <div className="text-xs text-muted-foreground">Daily calls</div>
                <div className="mt-2 font-mono text-2xl font-semibold text-foreground">
                  {dailyDials.toLocaleString()}
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground">
                  {lineCount} lines × {CALLS_PER_LINE_PER_DAY} calls per line
                </div>
              </div>
              <div className="rounded-xl border border-border bg-background/50 p-5">
                <div className="text-xs text-muted-foreground">
                  Daily warm transfers at base rate
                </div>
                <div className="mt-2 font-mono text-2xl font-semibold text-primary">
                  {baselineDailyWarmTransfers}
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground">
                  {dailyDials.toLocaleString()} calls × 8%
                </div>
              </div>
              <div className="rounded-xl border border-border bg-background/50 p-5">
                <div className="text-xs text-muted-foreground">
                  Monthly warm transfers at base rate
                </div>
                <div className="mt-2 font-mono text-xl font-semibold text-foreground">
                  {baselineMonthlyTransfers.toLocaleString()}
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground">
                  Based on 26 active calling days
                </div>
              </div>
              <div className="rounded-xl border border-primary/20 bg-primary/5 p-5">
                <div className="text-xs text-muted-foreground">
                  Learning projection over {ACTIVE_CALLING_DAYS_PER_MONTH} active days
                </div>
                <div className="mt-2 font-mono text-xl font-semibold text-primary">
                  {learnedMonthlyTransfers.toLocaleString()} transfers/mo
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground">
                  Conversion grows from 8% to {(dayTwentySixConversionRate * 100).toFixed(2)}% as
                  the system learns.
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. WHAT WE DO / TECHNICAL CAPABILITIES */}
      <section id="what-we-do" className="space-y-10">
        <div className="text-center max-w-2xl mx-auto">
          <span className="text-xs font-mono font-bold uppercase tracking-wider text-primary">
            SYSTEM ARCHITECTURE
          </span>
          <h2 className="text-3xl font-bold text-foreground mt-1">
            Engineered Specifically For Life Insurance Operations
          </h2>
          <p className="text-sm text-muted-foreground mt-2">
            Not a generic conversational bot. Niko executes precise DIME underwriting inquiries with
            carrier-grade telephony.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {[
            {
              icon: Calculator,
              title: "DIME Needs Sizing",
              desc: "Calculates required coverage systematically across Debt, Income replacement, Mortgage balance, and Education costs before initiating warm bridge.",
            },
            {
              icon: Zap,
              title: "Sub-500ms Audio Latency",
              desc: "Carrier SIP direct routing eliminates awkward dead air, delivering natural conversational flow that prospects mistake for local staff.",
            },
            {
              icon: PhoneCall,
              title: "Dual-Channel Whisper",
              desc: "Pre-briefs the closer with verified prospect age, current carrier, and DIME notes before unmuting the prospect into the live call.",
            },
            {
              icon: Clock,
              title: "12-Hour Legal State Clocks",
              desc: "Dynamically tracks recipient area codes across all US timezones, freezing calls at 8:00 PM local time.",
            },
          ].map((feat, i) => (
            <div
              key={i}
              className="rounded-2xl border border-border bg-card/80 p-6 backdrop-blur-xl hover:border-primary/40 transition-all shadow-lg group"
            >
              <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/25 flex items-center justify-center text-primary group-hover:scale-110 transition-transform">
                <feat.icon className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-foreground mt-4">{feat.title}</h3>
              <p className="text-xs text-muted-foreground mt-2 leading-relaxed">{feat.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 4. FEDERAL COMPLIANCE MATRIX */}
      <section
        id="compliance"
        className="rounded-3xl border border-border bg-card/90 p-8 sm:p-12 backdrop-blur-2xl shadow-2xl"
      >
        <div className="text-center max-w-2xl mx-auto mb-10">
          <span className="text-xs font-mono font-bold uppercase tracking-wider text-primary">
            LITIGATION FIREWALL
          </span>
          <h2 className="text-3xl font-bold text-foreground mt-1">
            Federal Compliance vs. Traditional Telemarketers
          </h2>
          <p className="text-sm text-muted-foreground mt-2">
            Why enterprise agencies and IMOs trust Niko to protect their broker licenses and brand
            reputation.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-border text-muted-foreground font-mono">
                <th className="pb-4 font-semibold w-1/4">REGULATORY MANDATE</th>
                <th className="pb-4 font-semibold w-2/5 text-primary">NIKO AUTONOMOUS CPaaS</th>
                <th className="pb-4 font-semibold w-1/3 text-muted-foreground">
                  TRADITIONAL OFFSHORE TELEMARKETERS
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-foreground/85">
              {[
                {
                  mandate: "NAIC Model Reg 570",
                  sub: "Life Insurance Disclosure",
                  niko: "Prohibits deceptive investment buzzwords and misleading policy representations.",
                  traditional:
                    "Misleads consumers into thinking whole life is a high-yield retirement vehicle.",
                },
                {
                  mandate: "NAIC Model Law #613",
                  sub: "Replacement Disclosure",
                  niko: "Tracks replacement disclosures and raises a 5-day state disclosure review flag.",
                  traditional:
                    "Omits replacement notifications to churn policies, risking agency carrier contract termination.",
                },
                {
                  mandate: "TCPA Safe Harbor",
                  sub: "8:00 AM–8:00 PM Local Calling Window",
                  niko: "Calls are restricted to 8:00 AM–8:00 PM in each prospect's local time zone.",
                  traditional:
                    "Schedules calls using a single server time rather than the prospect's local time.",
                },
                {
                  mandate: "Instant Litigation Firewall",
                  sub: "Verbal DNC Suppression",
                  niko: "Immediately records a verbal do-not-call request and suppresses further campaign contact.",
                  traditional:
                    "May delay suppression or continue follow-up after a person asks not to be called.",
                },
                {
                  mandate: "Verbal DNC Opt-Out",
                  sub: "Instant Litigation Firewall",
                  niko: "A verbal do-not-call request immediately triggers suppression from further campaign contact.",
                  traditional:
                    "May delay suppression or continue follow-up after the person asks not to be called.",
                },
                {
                  mandate: "STIR/SHAKEN Protocol",
                  sub: "Caller ID Reputation",
                  niko: "Level-A attestation with reputation-rotated 100-line DID pools. Daily call limits prevent spam flags.",
                  traditional:
                    "Cheap VoIP pools quickly flagged as 'Spam Likely', yielding sub-5% answer rates.",
                },
              ].map((row, i) => (
                <tr key={i} className="hover:bg-primary/[0.03]">
                  <td className="py-4 pr-4">
                    <div className="font-bold text-foreground">{row.mandate}</div>
                    <div className="text-[10px] text-muted-foreground font-mono">{row.sub}</div>
                  </td>
                  <td className="py-4 pr-4">
                    <div className="flex items-start gap-2 text-white">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
                      <span>{row.niko}</span>
                    </div>
                  </td>
                  <td className="py-4">
                    <div className="flex items-start gap-2 text-[#A1A1AA]">
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
                      <span>{row.traditional}</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="grid gap-4 pt-5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              title: "12-Hour State Timezone Gate",
              text: "Calls are restricted to 8:00 AM–8:00 PM in the resident's local timezone.",
            },
            {
              title: "Federal & State DNC Scrubber",
              text: "Suppression checks are applied before eligible calls are placed.",
            },
            {
              title: "Immediate Verbal Opt-Out",
              text: "Opt-out language ends the conversation and triggers number suppression.",
            },
            {
              title: "Tamper-Evident Audit Ledger",
              text: "Compliance events are recorded in a hash-linked audit ledger.",
            },
          ].map((item) => (
            <div key={item.title} className="glass-card rounded-xl p-4">
              <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{item.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 5. 30-DAY FOUNDER BETA PACKAGE */}
      <section id="pricing" className="space-y-10">
        <div className="mx-auto max-w-2xl space-y-3 text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-primary/40 bg-primary/10 px-4 py-1 text-xs font-mono font-bold text-primary">
            NIKO ENTERPRISE — INVITE-ONLY PARTNER SANDBOX (PARTNER CODE: NIKO2026)
          </span>
          <h2 className="mt-1 text-3xl font-bold text-foreground">
            Month-1 Enterprise Launch · 30-Day Partner Sandbox
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            A single closed U.S. Term Life, Final Expense, or IUL policy pays $1,200–$3,500+ in
            commission—closing just 1 or 2 of your 10 free qualified warm transfers (&gt;20s closer
            talk time) covers your entire $2,500 Month-1 setup fee, backed by our written Beta
            Performance Guarantee: if we don&apos;t deliver all 10 qualified transfers as promised,
            you get a full refund.
          </p>
        </div>

        <div className="mx-auto max-w-4xl rounded-3xl border-2 border-primary/50 bg-card/90 p-6 shadow-2xl backdrop-blur-xl sm:p-10">
          <div className="flex flex-col items-center text-center">
            <span className="rounded-full bg-primary/15 px-4 py-1 text-xs font-bold uppercase tracking-wide text-primary">
              50% Beta Discount · Partner Code: NIKO2026
            </span>
            <div className="mt-1 flex flex-wrap items-baseline justify-center gap-3">
              <span className="text-2xl text-muted-foreground line-through">$5,000</span>
              <span className="text-5xl font-extrabold tracking-tight text-foreground">$2,500</span>
              <span className="text-sm text-muted-foreground"> for one month</span>
            </div>
            <p className="mt-4 max-w-2xl text-sm leading-relaxed text-muted-foreground">
              $2,500 provides 30 days of Enterprise operations (26 active calling days, up to 1,000
              active lines, 60 calls/line/day, all 5 closer voices) plus{" "}
              <strong>10 Free Qualified Warm Transfers (&gt;20s closer talk time)</strong>. Upon
              $2,500 Lemon Squeezy settlement, your dedicated isolated enterprise tenant node is
              provisioned and approved within 24 hours (typically under 1 hour) with an instant
              email notification the exact second it goes live.
            </p>
            <div className="mt-6 grid w-full gap-3 border-t border-border pt-6 text-left text-sm text-foreground/90 sm:grid-cols-2">
              {[
                "10 Free Qualified Warm Transfers (>20s closer talk time)",
                "Written Beta Performance Guarantee (full refund if 10 transfers aren't delivered)",
                "1–2 closed policies ($1,200–$3,500+ each) cover the $2,500 setup fee",
                "Dedicated isolated tenant provisioned within 24h (typically <1h)",
                "Instant email notification the exact second your workspace goes live",
                "All 5 dedicated outbound closer sub-agents + BYO SIP trunk routing",
              ].map((feature) => (
                <div key={feature} className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />
                  <span>{feature}</span>
                </div>
              ))}
            </div>
            <div className="mt-6 grid w-full gap-3 text-left md:grid-cols-3">
              <div className="rounded-2xl border border-border bg-background/50 p-4">
                <h3 className="text-sm font-semibold text-foreground">10–99 lines</h3>
                <p className="mt-2 text-sm text-foreground">$50.00 per qualified transfer</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Transfers #1–#10 are free with the $2,500 Month-1 setup; paid transfers require
                  more than 20 seconds of closer talk time.
                </p>
              </div>
              <div className="rounded-2xl border border-border bg-background/50 p-4">
                <h3 className="text-sm font-semibold text-foreground">100–999 lines</h3>
                <p className="mt-2 text-sm text-foreground">
                  $47.50 per transfer or $22,000/day flat
                </p>
                <p className="mt-1 text-xs text-muted-foreground">Flat tier saves $2,000/day.</p>
              </div>
              <div className="rounded-2xl border border-border bg-background/50 p-4">
                <h3 className="text-sm font-semibold text-foreground">1,000+ lines</h3>
                <p className="mt-2 text-sm text-foreground">
                  $45.00 per transfer or $200,000/day flat
                </p>
                <p className="mt-1 text-xs text-muted-foreground">Flat tier saves $16,000/day.</p>
              </div>
            </div>
            <div className="mt-8 grid w-full gap-4 text-left md:grid-cols-2">
              <div className="rounded-2xl border border-border bg-background/50 p-4">
                <h3 className="text-sm font-semibold text-foreground">26 Active Calling Days</h3>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  Dialer operates 26 active business days per calendar month. Sundays are strictly
                  reserved for automated TCPA cool-down and AI flywheel self-learning.
                </p>
              </div>
              <div className="rounded-2xl border border-border bg-background/50 p-4">
                <h3 className="text-sm font-semibold text-foreground">Zero data loss</h3>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  Call recordings, win-back lead history, and transfer logs remain accessible
                  through any tier transition.
                </p>
              </div>
            </div>
            <Button
              type="button"
              onClick={openBetaOnboarding}
              className="mt-8 w-full max-w-md rounded-xl py-3 text-sm font-semibold"
            >
              Begin Founder Onboarding ($2,500)
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </div>
        </div>
      </section>

      {/* 6. CONTACT US / SUPPORT INQUIRY */}
      <section
        id="contact"
        className="rounded-3xl border border-border bg-card/90 p-8 sm:p-12 backdrop-blur-2xl shadow-2xl relative"
      >
        <div className="max-w-2xl mx-auto">
          <div className="text-center mb-8">
            <span className="text-xs font-mono font-bold uppercase tracking-wider text-primary">
              DIRECT ONBOARDING
            </span>
            <h2 className="text-3xl font-bold text-foreground mt-1">
              Apply For Agency Node Access
            </h2>
            <p className="text-sm text-muted-foreground mt-2">
              Niko operates on an invite-only agency roster to prevent telephony carrier congestion.
              Inquiries are reviewed by Master Super-Admin within 2 business hours.
            </p>
          </div>

          <form onSubmit={handleContactSubmit} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-foreground/85 font-medium block mb-1">
                  Manager / Principal Name *
                </label>
                <Input
                  required
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="e.g. David Vance"
                  className="bg-background/60 border-border text-foreground"
                />
              </div>

              <div>
                <label className="text-foreground/85 font-medium block mb-1">
                  Agency / IMO Name *
                </label>
                <Input
                  required
                  value={contactAgency}
                  onChange={(e) => setContactAgency(e.target.value)}
                  placeholder="e.g. Apex Life Partners"
                  className="bg-background/60 border-border text-foreground"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-foreground/85 font-medium block mb-1">
                  Work Email Address *
                </label>
                <Input
                  required
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="david@apexlifepartners.com"
                  className="bg-background/60 border-border text-foreground"
                />
              </div>

              <div>
                <label className="text-foreground/85 font-medium block mb-1">
                  Direct Phone / WhatsApp
                </label>
                <Input
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="+1 (214) 555-0199"
                  className="bg-background/60 border-border text-foreground font-mono"
                />
              </div>
            </div>

            <div>
              <label className="text-foreground/85 font-medium block mb-1">
                Monthly Lead Volume Tier
              </label>
              <select
                value={contactVolume}
                onChange={(e) => setContactVolume(e.target.value)}
                className="w-full rounded-md border border-border bg-background/60 px-3 py-2 text-foreground text-xs"
              >
                <option value="500-1000" className="bg-card text-foreground">
                  500 – 1,000 leads / month
                </option>
                <option value="1000-5000" className="bg-card text-foreground">
                  1,000 – 5,000 leads / month
                </option>
                <option value="5000-10000" className="bg-card text-foreground">
                  5,000 – 10,000 leads / month
                </option>
                <option value="10000+" className="bg-card text-foreground">
                  10,000+ leads / month (IMO Fleet)
                </option>
              </select>
            </div>

            <div>
              <label className="text-foreground/85 font-medium block mb-1">
                Message / Current Carriers
              </label>
              <Textarea
                rows={3}
                value={contactMessage}
                onChange={(e) => setContactMessage(e.target.value)}
                placeholder="Detail your target states, primary carriers (Lincoln, Mutual of Omaha, Transamerica, etc.), and closer team size..."
                className="bg-background/60 border-border text-foreground resize-none"
              />
            </div>

            <Button
              type="submit"
              disabled={contactSubmitting}
              className="w-full rounded-xl py-3 text-xs font-semibold shadow-lg"
            >
              {contactSubmitting ? "Routing to Executive Desk..." : "Submit Node Application"}
            </Button>

            <p className="text-[10px] text-center text-muted-foreground">
              Direct encrypted routing to Executive Onboarding Desk. We never sell or share agency
              data.
            </p>
          </form>
        </div>
      </section>

      {/* 7. INSTITUTIONAL FOOTER */}
      <footer className="pt-12 border-t border-border text-xs text-muted-foreground space-y-4">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <span className="font-bold text-foreground text-sm">NIKO INSURANCE AI</span>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-[11px]">
            <a href="#what-we-do" className="hover:text-foreground transition-colors">
              What We Do
            </a>
            <a href="#compliance" className="hover:text-foreground transition-colors">
              Federal Compliance
            </a>
            <a href="#pricing" className="hover:text-foreground transition-colors">
              Pricing
            </a>
            <a href="#contact" className="hover:text-foreground transition-colors">
              Contact Us
            </a>
            <a href="#demo-call" className="text-white hover:underline transition-colors">
              Test Live Browser Demo
            </a>
            <Link
              to="/plans"
              className="text-[#A1A1AA] hover:text-white hover:underline transition-colors"
            >
              Apply for Onboarding ($2,500)
            </Link>
          </div>
        </div>

        <p className="text-[11px] text-muted-foreground leading-relaxed">
          Legal & Compliance Disclaimer: Niko operates as an autonomous communications platform as a
          service (CPaaS) facilitating carrier-compliant outbound notifications under NAIC Model
          Regulation #570 and Model Law #613. Niko does not bind insurance policies or offer legal
          advice. All insurance contracts must be issued and serviced by licensed resident
          producers. TCPA verbal opt-out is permanently honored in under 500ms.
        </p>

        <div className="flex items-center justify-between text-[10px] text-muted-foreground pt-2">
          <span>
            © {new Date().getFullYear()} Niko Autonomous AI Operations. All rights reserved.
          </span>
          <span>Institutional CPaaS Infrastructure · U.S. Licensed Agencies Only</span>
        </div>
      </footer>
    </div>
  );
}
