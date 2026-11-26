import { useMemo } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { CommandDeckDataset } from "@/components/admin/SuperAdminHubs";

const AXIS = { fontSize: 10, fill: "var(--muted-foreground)" } as const;
const TOOLTIP_STYLE = {
  background: "var(--card)",
  border: "1px solid var(--border)",
  borderRadius: 12,
  fontSize: 11,
  color: "var(--foreground)",
} as const;

function shortName(name: string | null | undefined): string {
  const clean = (name ?? "Agency").trim();
  return clean.length > 12 ? `${clean.slice(0, 11)}...` : clean;
}

/** Daily transfers per client agency (calls vs. live transfers). */
export function DailyTransfersChart({ data }: { data: CommandDeckDataset }) {
  const rows = useMemo(
    () =>
      data.fleet.slice(0, 8).map((agency) => ({
        name: shortName(agency.agency_name),
        transfers: agency.transfers ?? 0,
        calls: agency.calls_made ?? 0,
      })),
    [data.fleet],
  );
  if (rows.length === 0) {
    return <p className="py-10 text-center text-xs text-muted-foreground">No client activity yet.</p>;
  }
  return (
    <ResponsiveContainer width="100%" height={150}>
      <BarChart data={rows} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
        <CartesianGrid stroke="var(--border)" vertical={false} />
        <XAxis dataKey="name" tick={AXIS} axisLine={false} tickLine={false} />
        <YAxis tick={AXIS} axisLine={false} tickLine={false} allowDecimals={false} />
        <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: "var(--surface-hover)" }} />
        <Bar dataKey="transfers" name="Transfers" fill="var(--primary)" radius={[6, 6, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Conversion velocity: transfers / calls per agency, against the 8% baseline. */
export function ConversionVelocityList({ data }: { data: CommandDeckDataset }) {
  const rows = data.fleet.slice(0, 6).map((agency) => {
    const calls = agency.calls_made ?? 0;
    const pct = calls > 0 ? ((agency.transfers ?? 0) / calls) * 100 : 0;
    return { id: agency.user_id, name: agency.agency_name ?? "Agency", pct };
  });
  if (rows.length === 0) {
    return <p className="py-10 text-center text-xs text-muted-foreground">No calls recorded yet.</p>;
  }
  return (
    <ul className="space-y-2.5">
      {rows.map((row) => (
        <li key={row.id}>
          <div className="flex items-center justify-between text-[11px]">
            <span className="truncate text-foreground">{row.name}</span>
            <span className="font-mono tabular-nums text-white">{row.pct.toFixed(1)}%</span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#222222]">
            <div
              className={row.pct >= 8 ? "h-full rounded-full bg-white" : "h-full rounded-full bg-[#A1A1AA]"}
              style={{ width: `${Math.min(100, (row.pct / 16) * 100)}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Settled revenue curve: cumulative settled payments by day. */
export function SettledRevenueCurve({ data }: { data: CommandDeckDataset }) {
  const rows = useMemo(() => {
    const byDay = new Map<string, number>();
    for (const s of data.settlements) {
      if (s.status !== "settled") continue;
      const day = (s.settled_at ?? s.created_at ?? "").slice(0, 10);
      if (!day) continue;
      byDay.set(day, (byDay.get(day) ?? 0) + (s.amount || 0));
    }
    let running = 0;
    return [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, amount]) => {
        running += amount;
        return { day: day.slice(5), total: running };
      });
  }, [data.settlements]);
  if (rows.length === 0) {
    return (
      <p className="py-10 text-center text-xs text-muted-foreground">No settled payments yet.</p>
    );
  }
  return (
    <ResponsiveContainer width="100%" height={150}>
      <AreaChart data={rows} margin={{ top: 4, right: 4, left: -16, bottom: 0 }}>
        <defs>
          <linearGradient id="niko-revenue" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity={0.25} />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="#222222" vertical={false} />
        <XAxis dataKey="day" tick={AXIS} axisLine={false} tickLine={false} />
        <YAxis tick={AXIS} axisLine={false} tickLine={false} />
        <Tooltip contentStyle={TOOLTIP_STYLE} />
        <Area
          type="monotone"
          dataKey="total"
          name="Settled $"
          stroke="#FFFFFF"
          fill="url(#niko-revenue)"
          strokeWidth={2}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
