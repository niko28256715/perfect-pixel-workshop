import { Section } from "@/components/AppShell";
import {
  ACTIVE_CALLING_DAYS_PER_MONTH,
  BASE_WARM_TRANSFER_RATE,
  CALLS_PER_LINE_PER_DAY,
  DAILY_LEARNING_COMPOUND_RATE,
} from "@/lib/flywheel";
import { useStore } from "@/lib/store";
import { Activity, TrendingUp, Zap } from "lucide-react";

export function ExecutiveAnalytics() {
  const store = useStore((s) => s);
  const totalLines = store.didPool.length || 100;
  const maxDailyCapacity = totalLines * CALLS_PER_LINE_PER_DAY;

  // Generate 26 active calling days compounding curve data
  const chartDays = Array.from({ length: ACTIVE_CALLING_DAYS_PER_MONTH }, (_, i) => {
    const day = i + 1;
    const conversionRate = BASE_WARM_TRANSFER_RATE * (1 + DAILY_LEARNING_COMPOUND_RATE) ** i;
    const dailyCalls = maxDailyCapacity;
    const warmTransfers = Math.round(dailyCalls * conversionRate);
    return { day, conversionRate: conversionRate * 100, dailyCalls, warmTransfers };
  });

  return (
    <div className="space-y-6">
      <Section
        title="Executive Analytics & Compounding Flywheel"
        desc="Real-time performance tracking across 26 active calling days per calendar month, starting from an 8.0% baseline conversion rate."
      >
        <div className="grid gap-6 md:grid-cols-3">
          <div className="rounded-2xl border border-border bg-card/60 p-5">
            <div className="flex items-center gap-2 text-xs font-mono font-bold text-primary uppercase">
              <Activity className="h-4 w-4" />
              Daily Call Volume Capacity
            </div>
            <div className="mt-3 font-mono text-3xl font-extrabold text-foreground">
              {maxDailyCapacity.toLocaleString()}{" "}
              <span className="text-sm font-normal text-muted-foreground">dials/day</span>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Capped at {CALLS_PER_LINE_PER_DAY} calls per line across {totalLines} contracted DIDs.
            </p>
          </div>

          <div className="rounded-2xl border border-[#222222] bg-[#0E0E10] p-5">
            <div className="flex items-center gap-2 text-xs font-mono font-bold text-[#A1A1AA] uppercase">
              <TrendingUp className="h-4 w-4 text-white" />
              Warm Transfer Yield
            </div>
            <div className="mt-3 font-mono text-3xl font-extrabold text-white">
              {chartDays[chartDays.length - 1]?.warmTransfers ?? 480}{" "}
              <span className="text-sm font-normal text-[#A1A1AA]">transfers/day</span>
            </div>
            <p className="mt-2 text-xs text-[#A1A1AA]">
              Qualified and delivered live to licensed agency closers at peak flywheel velocity.
            </p>
          </div>

          <div className="rounded-2xl border border-[#222222] bg-[#0E0E10] p-5">
            <div className="flex items-center gap-2 text-xs font-mono font-bold text-[#A1A1AA] uppercase">
              <Zap className="h-4 w-4 text-white" />
              Flywheel Knowledge Curve
            </div>
            <div className="mt-3 font-mono text-3xl font-extrabold text-white">
              {(chartDays[chartDays.length - 1]?.conversionRate ?? 11.8).toFixed(2)}%{" "}
              <span className="text-sm font-normal text-[#A1A1AA]">conversion</span>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Compounding daily by +0.15% across 26 active calling days (Sunday TCPA rest days
              excluded).
            </p>
          </div>
        </div>

        {/* Visual Chart Bars */}
        <div className="mt-6 rounded-2xl border border-border bg-card/80 p-6 space-y-4">
          <h3 className="text-sm font-semibold text-foreground">
            26-Day Compounding Conversion Rate Trajectory
          </h3>
          <p className="text-xs text-muted-foreground">
            Visualizing the growth from the 8.0% Day 1 baseline through automated objection
            learning.
          </p>

          <div className="grid grid-cols-13 gap-1 pt-4 h-48 items-end">
            {chartDays.map((item) => {
              const heightPercent = Math.min(100, (item.conversionRate / 15) * 100);
              return (
                <div
                  key={item.day}
                  className="flex flex-col items-center gap-1.5 h-full justify-end group"
                >
                  <div className="text-[9px] font-mono opacity-0 group-hover:opacity-100 transition-opacity text-primary">
                    {item.conversionRate.toFixed(1)}%
                  </div>
                  <div
                    className="w-full rounded-t bg-primary/80 group-hover:bg-primary transition-colors"
                    style={{ height: `${heightPercent}%` }}
                    title={`Day ${item.day}: ${item.conversionRate.toFixed(2)}% conversion (${item.warmTransfers} transfers)`}
                  />
                  <span className="text-[10px] font-mono text-muted-foreground">D{item.day}</span>
                </div>
              );
            })}
          </div>
        </div>
      </Section>
    </div>
  );
}
