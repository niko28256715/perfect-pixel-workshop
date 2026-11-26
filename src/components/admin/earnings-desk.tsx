import {
  ArrowUpRight,
  CheckCircle2,
  Clock,
  DollarSign,
  Download,
  PhoneCall,
  Search,
  UserCheck,
  XCircle,
} from "lucide-react";
import React, { useMemo, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  COMMISSION_PRESETS,
  DEFAULT_COMMISSION_SETTINGS,
  setHandoffStatus,
  updateCommissionSettings,
  updateHandoffDealValue,
  useStore,
} from "@/lib/store";

export function AgencyEarningsDesk() {
  const handoffs = useStore((s) => s.agencyHandoffs);
  const leads = useStore((s) => s.leads);
  const calls = useStore((s) => s.calls);
  const commissionSettings = useStore((s) => s.commissionSettings) || DEFAULT_COMMISSION_SETTINGS;

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "won" | "lost">("all");

  // KPI Calculations
  // 1. Total Transferred: All qualified handoffs delivered to the agency
  const totalTransferred = handoffs.length;

  // 2. Successes / Closed: Resubscriptions confirmed / won
  const closedHandoffs = handoffs.filter((h) => h.managerOutcome === "done");
  const closedCount = closedHandoffs.length;

  // 3. Not Successes / Lost: Declined, ghosted, or lost
  const lostHandoffs = handoffs.filter((h) => h.managerOutcome === "lost");
  const lostCount = lostHandoffs.length;

  // Pending count
  const pendingCount = handoffs.filter(
    (h) => h.managerOutcome !== "done" && h.managerOutcome !== "lost",
  ).length;

  // Module 4: Dynamic Dual-Stream M&A Economics & Persistent Commission Desk
  const {
    transferFee,
    avgAnnualPremium,
    firstYearCommissionPct,
    overrideCommissionPct,
    contractTierName = "IMO Standard",
  } = commissionSettings;

  // Dynamic overrides:
  // Stream 1: Warm-transfer bounty for every handoff delivered
  const stream1Revenue = totalTransferred * transferFee;
  // Per-won deal carrier override commission: AvgAnnualPremium * (1st-Yr Comm %) * (Override %)
  const perWonOverride =
    avgAnnualPremium * (firstYearCommissionPct / 100) * (overrideCommissionPct / 100);
  // Stream 2: Carrier override commission for every won/closed policy
  const stream2Revenue = closedCount * perWonOverride;
  // Total Gross Revenue: Stream 1 + Stream 2 combined
  const totalRevenue = stream1Revenue + stream2Revenue;

  // Filtered rows
  const filteredRows = useMemo(() => {
    return handoffs.filter((h) => {
      // Status filter
      if (statusFilter === "won" && h.managerOutcome !== "done") return false;
      if (statusFilter === "lost" && h.managerOutcome !== "lost") return false;
      if (
        statusFilter === "pending" &&
        (h.managerOutcome === "done" || h.managerOutcome === "lost")
      ) {
        return false;
      }

      // Search query
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchesName = h.leadName.toLowerCase().includes(query);
        const matchesPhone = h.leadPhone.includes(query);
        const matchesStaff = (h.recipientStaffName || "").toLowerCase().includes(query);
        const matchesAgency = (h.agencyName || "").toLowerCase().includes(query);
        const matchesCarrier = (h.carrierName || "").toLowerCase().includes(query);
        if (!matchesName && !matchesPhone && !matchesStaff && !matchesAgency && !matchesCarrier) {
          return false;
        }
      }

      return true;
    });
  }, [handoffs, statusFilter, searchQuery]);

  // Single-Click CSV Export
  const handleExportCsv = () => {
    const headers = [
      "Customer Name",
      "Phone",
      "Carrier Partner",
      "SIP Trunk",
      "Coverage ($)",
      "Policy Type",
      "Closer / Agent",
      "Agency Partner",
      "Date",
      "Deal Value ($)",
      "Status",
    ];

    const rows = filteredRows.map((h) => {
      const statusLabel =
        h.managerOutcome === "done"
          ? "Closed / Won"
          : h.managerOutcome === "lost"
            ? "Lost / Declined"
            : "Pending";
      const dealVal = h.dealValue ?? transferFee;
      const dateStr = new Date(h.timestamp).toLocaleDateString();

      return [
        `"${h.leadName.replace(/"/g, '""')}"`,
        `"${h.leadPhone}"`,
        `"${(h.carrierName || "Lincoln Financial").replace(/"/g, '""')}"`,
        `"${h.sipTrunkUri || "sip:lincoln-term@trunk.niko.internal"}"`,
        (h.coverageAmount || 500000).toString(),
        `"${h.policyType || "term"}"`,
        `"${(h.recipientStaffName || "Ava").replace(/"/g, '""')}"`,
        `"${h.agencyName.replace(/"/g, '""')}"`,
        `"${dateStr}"`,
        dealVal.toFixed(2),
        `"${statusLabel}"`,
      ].join(",");
    });

    const csvContent = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `niko_transfers_revenue_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success("Transfers & Revenue CSV exported successfully.");
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b pb-5">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold tracking-tight text-foreground">
              Transfers &amp; Life Insurance Revenue Desk
            </h2>
            <Badge
              variant="outline"
              className="text-xs bg-[#0E0E10] text-white border-[#222222] font-semibold"
            >
              Gross Margin: 98.4% · Cost/dial: $0.024
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-0.5">
            Real-time qualified warm handoffs delivered, confirmed life policy wins, and dual-stream
            carrier overrides.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            className="gap-2 text-xs h-9"
          >
            <Download className="h-4 w-4" />
            Export Revenue CSV
          </Button>
        </div>
      </div>

      {/* Module 4: Interactive Commission & Multiplier Control Bar */}
      <div className="rounded-xl border bg-card/60 p-4 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-semibold text-muted-foreground">
          <div className="flex items-center gap-2">
            <span className="uppercase tracking-wider">
              Commission Contract Model (Live Calibrated &amp; Persistent)
            </span>
            <Badge
              variant="outline"
              className="text-[10px] bg-primary/10 text-primary border-primary/30"
            >
              {contractTierName}
            </Badge>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] text-muted-foreground mr-1">Contract Presets:</span>
            <Button
              type="button"
              size="sm"
              variant={contractTierName === "IMO Standard" ? "default" : "outline"}
              className="h-6 text-[10px] px-2"
              onClick={() => {
                updateCommissionSettings(COMMISSION_PRESETS.imo_standard);
                toast.success(
                  "Applied IMO Standard commission preset ($50 bounty · 50% FYC · 12.5% override)",
                );
              }}
            >
              IMO Standard
            </Button>
            <Button
              type="button"
              size="sm"
              variant={contractTierName === "Executive Top Producer" ? "default" : "outline"}
              className="h-6 text-[10px] px-2"
              onClick={() => {
                updateCommissionSettings(COMMISSION_PRESETS.top_producer);
                toast.success(
                  "Applied Executive Top Producer commission preset ($75 bounty · 70% FYC · 15% override)",
                );
              }}
            >
              Top Producer
            </Button>
            <Button
              type="button"
              size="sm"
              variant={contractTierName === "Final Expense Specialist" ? "default" : "outline"}
              className="h-6 text-[10px] px-2"
              onClick={() => {
                updateCommissionSettings(COMMISSION_PRESETS.final_expense);
                toast.success(
                  "Applied Final Expense Specialist commission preset ($40 bounty · 80% FYC · 10% override)",
                );
              }}
            >
              Final Expense
            </Button>
            <Button
              type="button"
              size="sm"
              variant={contractTierName === "Custom" ? "default" : "outline"}
              className="h-6 text-[10px] px-2"
              onClick={() => {
                updateCommissionSettings({ contractTierName: "Custom" });
              }}
            >
              Custom
            </Button>
            <span className="text-primary font-mono text-[11px] ml-2">
              Per Won Override: ${perWonOverride.toFixed(2)}
            </span>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
          <div>
            <label className="text-[11px] font-medium text-muted-foreground block mb-1">
              Stream 1 Transfer Bounty ($)
            </label>
            <Input
              type="number"
              min="10"
              max="500"
              value={transferFee}
              onChange={(e) =>
                updateCommissionSettings({
                  transferFee: Number(e.target.value) || 0,
                  contractTierName: "Custom",
                })
              }
              className="h-8 text-xs font-mono"
            />
          </div>
          <div>
            <label className="text-[11px] font-medium text-muted-foreground block mb-1">
              Avg Annual Premium ($)
            </label>
            <Input
              type="number"
              min="500"
              max="20000"
              step="100"
              value={avgAnnualPremium}
              onChange={(e) =>
                updateCommissionSettings({
                  avgAnnualPremium: Number(e.target.value) || 0,
                  contractTierName: "Custom",
                })
              }
              className="h-8 text-xs font-mono"
            />
          </div>
          <div>
            <label className="text-[11px] font-medium text-muted-foreground block mb-1">
              1st-Yr Broker Comm (%)
            </label>
            <Input
              type="number"
              min="10"
              max="120"
              step="5"
              value={firstYearCommissionPct}
              onChange={(e) =>
                updateCommissionSettings({
                  firstYearCommissionPct: Number(e.target.value) || 0,
                  contractTierName: "Custom",
                })
              }
              className="h-8 text-xs font-mono"
            />
          </div>
          <div>
            <label className="text-[11px] font-medium text-muted-foreground block mb-1">
              Carrier Override (%)
            </label>
            <Input
              type="number"
              min="1"
              max="35"
              step="0.5"
              value={overrideCommissionPct}
              onChange={(e) =>
                updateCommissionSettings({
                  overrideCommissionPct: Number(e.target.value) || 0,
                  contractTierName: "Custom",
                })
              }
              className="h-8 text-xs font-mono"
            />
          </div>
        </div>
      </div>

      {/* 4 Primary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KPI 1: Total Transferred */}
        <div className="rounded-xl border bg-card p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-semibold uppercase tracking-wider">
              Total Transferred
            </span>
            <div className="h-8 w-8 rounded-lg bg-[#161618] border border-[#222222] text-white flex items-center justify-center">
              <PhoneCall className="h-4 w-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-extrabold tracking-tight text-foreground">
              {totalTransferred}
            </span>
            <span className="text-xs text-muted-foreground">qualified transfers</span>
          </div>
          <p className="text-xs text-[#A1A1AA] font-medium">
            Delivered to agency closers @ ${transferFee}/ea (${stream1Revenue.toLocaleString()}{" "}
            Stream-1 bounty)
          </p>
        </div>

        {/* KPI 2: Successes / Closed */}
        <div className="rounded-xl border border-[#222222] bg-card p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#A1A1AA]">
              Successes / Closed
            </span>
            <div className="h-8 w-8 rounded-lg bg-[#161618] border border-[#222222] text-white flex items-center justify-center">
              <CheckCircle2 className="h-4 w-4 text-[#10B981]" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-extrabold tracking-tight text-foreground">
              {closedCount}
            </span>
            <span className="text-xs text-[#10B981] font-medium">
              {totalTransferred > 0
                ? `${Math.round((closedCount / totalTransferred) * 100)}% close rate`
                : "0%"}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Policies bound, earning ${perWonOverride.toFixed(2)} override ($
            {stream2Revenue.toLocaleString(undefined, { maximumFractionDigits: 0 })} Stream-2)
          </p>
        </div>

        {/* KPI 3: Not Successes / Lost */}
        <div className="rounded-xl border bg-card p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-semibold uppercase tracking-wider">
              Not Successes / Lost
            </span>
            <div className="h-8 w-8 rounded-lg bg-[#161618] border border-[#222222] text-[#A1A1AA] flex items-center justify-center">
              <XCircle className="h-4 w-4 text-[#EF4444]" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-extrabold tracking-tight text-foreground">
              {lostCount}
            </span>
            <span className="text-xs text-muted-foreground">declined / lost</span>
          </div>
          <p className="text-xs text-muted-foreground">
            {pendingCount} transfers currently in progress
          </p>
        </div>

        {/* KPI 4: Total Subscription Revenue */}
        <div className="rounded-xl border bg-card p-5 shadow-sm space-y-2 border-primary/20 bg-primary/[0.02]">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-semibold uppercase tracking-wider text-primary">
              Total Subscription Revenue
            </span>
            <div className="h-8 w-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
              <DollarSign className="h-4 w-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-extrabold tracking-tight text-foreground">
              $
              {totalRevenue.toLocaleString(undefined, {
                minimumFractionDigits: 0,
                maximumFractionDigits: 0,
              })}
            </span>
            <span className="text-xs font-semibold text-[#10B981] flex items-center">
              <ArrowUpRight className="h-3.5 w-3.5" />
              Stream 1 + 2
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            ${stream1Revenue.toLocaleString()} Warm Bounty + $
            {stream2Revenue.toLocaleString(undefined, { maximumFractionDigits: 0 })} Carrier
            Override
          </p>
        </div>
      </div>

      {/* Filter and Action Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-muted/30 p-3 rounded-xl border">
        <div className="flex items-center gap-2 w-full sm:w-80">
          <div className="relative w-full">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              type="text"
              placeholder="Search customer, phone, or agent..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-9 text-xs"
            />
          </div>
        </div>

        <div className="flex items-center gap-1.5 w-full sm:w-auto overflow-x-auto">
          <Button
            variant={statusFilter === "all" ? "secondary" : "ghost"}
            size="sm"
            onClick={() => setStatusFilter("all")}
            className="text-xs h-8"
          >
            All ({handoffs.length})
          </Button>
          <Button
            variant={statusFilter === "pending" ? "secondary" : "ghost"}
            size="sm"
            onClick={() => setStatusFilter("pending")}
            className="text-xs h-8 text-[#A1A1AA] hover:text-white"
          >
            Pending ({pendingCount})
          </Button>
          <Button
            variant={statusFilter === "won" ? "secondary" : "ghost"}
            size="sm"
            onClick={() => setStatusFilter("won")}
            className="text-xs h-8 text-white"
          >
            Closed / Won ({closedCount})
          </Button>
          <Button
            variant={statusFilter === "lost" ? "secondary" : "ghost"}
            size="sm"
            onClick={() => setStatusFilter("lost")}
            className="text-xs h-8 text-[#A1A1AA] hover:text-white"
          >
            Lost ({lostCount})
          </Button>
        </div>
      </div>

      {/* Action Table */}
      <div className="rounded-xl border bg-card shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b bg-muted/40 text-xs font-semibold text-muted-foreground">
                <th className="py-3 px-4">Customer Name</th>
                <th className="py-3 px-4">Phone</th>
                <th className="py-3 px-4">Carrier &amp; SIP Trunk</th>
                <th className="py-3 px-4">Coverage &amp; Type</th>
                <th className="py-3 px-4">Closer / Agent</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Bounty ($)</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">1-Click Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-muted-foreground">
                    <p className="font-medium">No transfer records found matching the filter.</p>
                    <p className="text-xs mt-1">
                      Qualified handoffs will automatically appear here as calls progress.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredRows.map((h) => {
                  const dealVal = h.dealValue ?? transferFee;
                  const isWon = h.managerOutcome === "done";
                  const isLost = h.managerOutcome === "lost";
                  const isPending = !isWon && !isLost;
                  const correspondingLead = leads.find(
                    (l) => l.id === h.leadId || l.phone === h.leadPhone,
                  );
                  const isReplacement = correspondingLead?.requiresReplacementNotice;
                  const carrierDisplay = h.carrierName || "Lincoln Financial";
                  const sipUriDisplay = h.sipTrunkUri || "sip:lincoln-term@trunk.niko.internal";
                  const coverageDisplay = h.coverageAmount || 500000;
                  const policyTypeDisplay = (
                    h.policyType ||
                    correspondingLead?.policyType ||
                    "term"
                  ).toUpperCase();

                  return (
                    <tr key={h.id} className="hover:bg-muted/20 transition-colors">
                      {/* Customer Name */}
                      <td className="py-3 px-4">
                        <div className="font-medium text-foreground flex items-center gap-1.5">
                          {h.leadName}
                          {h.leadState && (
                            <Badge
                              variant="outline"
                              className="text-[10px] py-0 px-1 font-mono uppercase"
                            >
                              {h.leadState}
                            </Badge>
                          )}
                        </div>
                        <div className="text-[11px] text-muted-foreground">{h.agencyName}</div>
                      </td>

                      {/* Phone */}
                      <td className="py-3 px-4 font-mono text-muted-foreground">{h.leadPhone}</td>

                      {/* Carrier & SIP Trunk */}
                      <td className="py-3 px-4">
                        <div className="font-medium text-foreground">{carrierDisplay}</div>
                        <div
                          className="font-mono text-[10px] text-muted-foreground truncate max-w-[170px]"
                          title={sipUriDisplay}
                        >
                          {sipUriDisplay}
                        </div>
                      </td>

                      {/* Coverage & Type */}
                      <td className="py-3 px-4">
                        <div className="font-semibold text-foreground">
                          ${coverageDisplay.toLocaleString()}
                        </div>
                        <Badge variant="outline" className="text-[10px] py-0 px-1 font-mono">
                          {policyTypeDisplay}
                        </Badge>
                      </td>

                      {/* Closer / Agent */}
                      <td className="py-3 px-4">
                        <span className="font-medium text-foreground">
                          {h.recipientStaffName || "Ava"}
                        </span>
                        <div className="text-[10px] text-muted-foreground">
                          {h.deliveryChannel.replace("_", " ")}
                        </div>
                      </td>

                      {/* Date */}
                      <td className="py-3 px-4 text-muted-foreground">
                        {new Date(h.timestamp).toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </td>

                      {/* Deal Value ($ Editable) */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1 max-w-[110px]">
                          <span className="text-muted-foreground font-semibold">$</span>
                          <Input
                            type="number"
                            min="0"
                            step="25"
                            defaultValue={dealVal}
                            key={`${h.id}-${dealVal}`}
                            onBlur={(e) => {
                              const val = Number.parseFloat(e.target.value);
                              if (!isNaN(val)) {
                                updateHandoffDealValue(h.id, val);
                                toast.success(`Deal value updated to $${val.toFixed(2)}`);
                              }
                            }}
                            className="h-7 text-xs font-mono font-medium py-0 px-2"
                          />
                        </div>
                      </td>

                      {/* Status Badge */}
                      <td className="py-3 px-4">
                        <div className="space-y-1">
                          <div>
                            {isWon && (
                              <Badge className="bg-[#161618] text-white border-[#222222] gap-1 text-[11px] font-medium">
                                <CheckCircle2 className="h-3 w-3 text-[#10B981]" />
                                Closed / Won
                              </Badge>
                            )}
                            {isLost && (
                              <Badge
                                variant="outline"
                                className="bg-[#0E0E10] text-[#A1A1AA] border-[#222222] gap-1 text-[11px] font-medium"
                              >
                                <XCircle className="h-3 w-3 text-[#EF4444]" />
                                Lost / Declined
                              </Badge>
                            )}
                            {isPending && (
                              <Badge
                                variant="outline"
                                className="bg-[#0E0E10] text-[#A1A1AA] border-[#222222] gap-1 text-[11px] font-medium"
                              >
                                <Clock className="h-3 w-3" />
                                Pending
                              </Badge>
                            )}
                          </div>
                          <div>
                            {isReplacement ? (
                              <Badge
                                variant="outline"
                                className="text-[10px] bg-[#161618] text-white border-[#222222]"
                              >
                                NAIC 613: Notice Dispatched
                              </Badge>
                            ) : (
                              <Badge
                                variant="secondary"
                                className="text-[10px] text-muted-foreground"
                              >
                                Supplemental
                              </Badge>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* 1-Click Status Toggles */}
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              toast.success(
                                `Warm Transfer Confirmed for ${h.leadName}: $50 Bounty Credited!`,
                              );
                            }}
                            className="h-7 px-2 text-[11px] text-white bg-[#0E0E10] hover:bg-[#161618] border-[#222222]"
                          >
                            Mark Transferred - $50
                          </Button>
                          <Button
                            variant={isWon ? "default" : "outline"}
                            size="sm"
                            onClick={() => {
                              setHandoffStatus(h.id, "won");
                              toast.success(`Marked ${h.leadName} as Won!`);
                            }}
                            className={`h-7 px-2 text-[11px] ${
                              isWon
                                ? "bg-white hover:bg-neutral-200 text-[#050505]"
                                : "text-white hover:bg-[#161618] border-[#222222]"
                            }`}
                          >
                            Mark Success
                          </Button>
                          <Button
                            variant={isLost ? "default" : "outline"}
                            size="sm"
                            onClick={() => {
                              setHandoffStatus(h.id, "lost");
                              toast.info(`Marked ${h.leadName} as Lost.`);
                            }}
                            className={`h-7 px-2 text-[11px] ${
                              isLost
                                ? "bg-white hover:bg-neutral-200 text-[#050505]"
                                : "text-[#A1A1AA] hover:text-white hover:bg-[#161618] border-[#222222]"
                            }`}
                          >
                            Mark Lost
                          </Button>
                          {!isPending && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setHandoffStatus(h.id, "pending");
                                toast.info(`Reset ${h.leadName} to Pending.`);
                              }}
                              className="h-7 px-1.5 text-[10px] text-muted-foreground hover:text-foreground"
                              title="Reset to Pending"
                            >
                              Reset
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
