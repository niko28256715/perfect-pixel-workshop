import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Activity,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Database,
  Edit3,
  Inbox,
  Mail,
  Pause,
  PhoneCall,
  Play,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Table2,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/admin/harness-panels";
import { HermesControls } from "@/components/admin/HermesControls";
import { DailyIntelligenceReport } from "@/components/admin/DailyIntelligenceReport";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { brainChat, runHermesSystemScan, type HermesScanResult } from "@/lib/brain.functions";
import { getWaveDialingStatus } from "@/lib/cadence";
import {
  adminAgencyControl,
  adminFleet,
  adminTablePreview,
  listInboundDemoQueue,
  listScriptProposals,
  reviewScriptProposal,
  updateWaitlistStatus,
  type DemoCallRecord,
  type ScriptProposal,
} from "@/lib/learning.functions";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { speakTextWithNikoVoice, stopSpeaking } from "@/lib/voices";

const CONTINENTAL_ZONES = new Set(["ET", "CT", "MT", "PT"]);

/** 0. Live National Calling Window Clock across ET, CT, MT, PT */
export function NationalCallingClock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const zones = useMemo(
    () => getWaveDialingStatus(now).filter((z) => CONTINENTAL_ZONES.has(z.code)),
    [now],
  );

  return (
    <section
      aria-label="National Calling Window Clock"
      className="mb-4 rounded-2xl border border-border bg-card p-4 shadow-sm"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-white">
          <Clock className="h-4 w-4 text-white" />
          <span>National TCPA Calling Window Clock (8:00 AM - 8:00 PM | Mon-Sat)</span>
        </div>
        <span className="font-mono text-[11px] text-[#A1A1AA]">
          Sunday calling strictly closed
        </span>
      </div>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {zones.map((zone) => {
          const isSunday = (zone.reason ?? "").includes("Sunday");
          return (
            <div
              key={zone.code}
              className="flex items-center justify-between gap-3 rounded-xl border border-[#222222] bg-[#050505] px-3.5 py-2.5"
            >
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-xs font-bold text-white">{zone.code}</span>
                  <span className="text-[11px] text-[#A1A1AA]">{zone.name}</span>
                </div>
                <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-white">
                  {zone.localTime}
                </div>
              </div>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md border border-[#222222] bg-[#0E0E10] px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider",
                  zone.isOpen ? "text-white" : "text-[#A1A1AA]",
                )}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    zone.isOpen ? "bg-[#10B981]" : "bg-[#EF4444]",
                  )}
                />
                {zone.isOpen ? "Legal Window Open" : isSunday ? "Closed | Sunday" : "Closed"}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

type WaitlistRow = Awaited<ReturnType<typeof listInboundDemoQueue>>["waitlist"][number];
type DemoCallRow = Awaited<ReturnType<typeof listInboundDemoQueue>>["demoCalls"][number];

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/** 0b. Inbound Homepage Inquiries & Completed Interactive Demo Calls Queue */
export function InboundDemoQueuePanel() {
  const [waitlist, setWaitlist] = useState<WaitlistRow[]>([]);
  const [demoCalls, setDemoCalls] = useState<DemoCallRow[]>([]);
  const [transcripts, setTranscripts] = useState<DemoCallRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busyWaitlistId, setBusyWaitlistId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listInboundDemoQueue();
      setWaitlist(res.waitlist);
      setDemoCalls(res.demoCalls);
      setTranscripts(res.transcripts);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to load inbound & demo queue.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const setStatus = async (
    id: string,
    status: "pending" | "reviewing" | "activated" | "archived",
  ) => {
    setBusyWaitlistId(id);
    try {
      await updateWaitlistStatus({ data: { id, status } });
      toast.success(`Inquiry status updated to ${status}.`);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to update inquiry status.");
    } finally {
      setBusyWaitlistId(null);
    }
  };

  const transcriptByCallId = useMemo(() => {
    const map = new Map<string, DemoCallRecord>();
    for (const rec of transcripts) {
      map.set(rec.callId, rec);
    }
    return map;
  }, [transcripts]);

  const combinedDemos = useMemo(() => {
    const seenCallIds = new Set<string>();
    const list: DemoCallRecord[] = [];
    for (const rec of transcripts) {
      seenCallIds.add(rec.callId);
      list.push(rec);
    }
    for (const row of demoCalls) {
      const callId = row.call_id ?? row.id;
      if (!seenCallIds.has(callId)) {
        const owner = row.owner_name ?? "Agency Principal";
        list.push({
          id: row.id,
          callId,
          visitor: owner,
          agency: owner,
          niche: row.niche ?? "Term Life",
          phoneNumber: row.phone_number ?? undefined,
          durationSeconds: 0,
          history: [],
          createdAt: row.created_at ?? new Date().toISOString(),
        });
      }
    }
    return list;
  }, [demoCalls, transcripts]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inbound Inquiries & Interactive Demo Queue"
        desc="Live homepage agency applications and completed Niko voice briefings with full transcripts and audio playback."
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-3 text-xs font-mono">
          <span className="rounded-lg border border-[#222222] bg-[#0E0E10] px-3 py-1.5 text-[#A1A1AA]">
            Homepage Inquiries: <strong className="text-white">{waitlist.length}</strong>
          </span>
          <span className="rounded-lg border border-[#222222] bg-[#0E0E10] px-3 py-1.5 text-[#A1A1AA]">
            Interactive Demo Calls: <strong className="text-white">{combinedDemos.length}</strong>
          </span>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void load()}
          disabled={loading}
        >
          <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", loading && "animate-spin")} />
          Refresh Queue
        </Button>
      </div>

      {/* Homepage Waitlist / Agency Applications */}
      <div className="space-y-3 rounded-2xl border border-[#222222] bg-[#0E0E10] p-5 shadow-lg">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Inbox className="h-4 w-4 text-white" />
          <span>Homepage Agency Applications (founder_waitlist)</span>
        </div>
        {loading ? (
          <div className="py-6 text-center text-xs text-muted-foreground">
            Loading applications...
          </div>
        ) : waitlist.length === 0 ? (
          <div className="py-6 text-center text-xs text-muted-foreground">
            No homepage agency inquiries submitted yet.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border bg-obsidian">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="border-b border-border bg-obsidian-surface font-mono text-[11px] text-muted-foreground">
                <tr>
                  <th className="px-3 py-2.5">Principal / Agency</th>
                  <th className="px-3 py-2.5">Contact</th>
                  <th className="px-3 py-2.5">Lines &amp; Notes</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {waitlist.map((item) => {
                  const busy = busyWaitlistId === item.id;
                  const statusColor =
                    item.status === "activated"
                      ? "border-[#222222] bg-[#161618] text-white"
                      : item.status === "reviewing"
                        ? "border-[#222222] bg-[#0E0E10] text-white"
                        : item.status === "archived"
                          ? "border-[#222222] bg-[#050505] text-[#A1A1AA]"
                          : "border-[#222222] bg-[#0E0E10] text-[#A1A1AA]";
                  return (
                    <tr key={item.id} className="align-top hover:bg-[#161618]">
                      <td className="px-3 py-3">
                        <div className="font-semibold text-white">{item.agency_name}</div>
                        <div className="mt-0.5 text-[#A1A1AA]">{item.owner_name}</div>
                        <div className="mt-0.5 font-mono text-[10px] text-[#A1A1AA]">
                          {new Date(item.created_at).toLocaleString()}
                        </div>
                      </td>
                      <td className="px-3 py-3 font-mono text-[11px] text-white">
                        <div className="flex items-center gap-1">
                          <Mail className="h-3 w-3 text-[#A1A1AA]" />
                          <span>{item.email}</span>
                        </div>
                        <div className="mt-1 text-[#A1A1AA]">
                          {item.whatsapp || item.phone}
                        </div>
                      </td>
                      <td className="max-w-xs px-3 py-3 text-[#A1A1AA]">
                        <div className="font-mono text-[11px] text-white">
                          Target Lines: {item.target_lines}
                        </div>
                        {item.notes && <p className="mt-0.5 line-clamp-2">{item.notes}</p>}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`inline-block rounded-md border px-2 py-0.5 font-mono text-[10px] uppercase ${statusColor}`}
                        >
                          {item.status}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {item.status !== "reviewing" && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => void setStatus(item.id, "reviewing")}
                              className="h-7 px-2 text-[11px]"
                            >
                              Review
                            </Button>
                          )}
                          {item.status !== "activated" && (
                            <Button
                              type="button"
                              size="sm"
                              disabled={busy}
                              onClick={() => void setStatus(item.id, "activated")}
                              className="h-7 bg-white px-2 text-[11px] text-[#050505] hover:bg-neutral-200 font-semibold"
                            >
                              Activate
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Completed Interactive Demo Calls */}
      <div className="space-y-3 rounded-2xl border border-[#222222] bg-[#0E0E10] p-5 shadow-lg">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <PhoneCall className="h-4 w-4 text-white" />
          <span>Completed Interactive Demo Briefings (demo_calls)</span>
        </div>
        {loading ? (
          <div className="py-6 text-center text-xs text-[#A1A1AA]">
            Loading demo briefings...
          </div>
        ) : combinedDemos.length === 0 ? (
          <div className="py-6 text-center text-xs text-[#A1A1AA]">
            No interactive demo calls logged yet.
          </div>
        ) : (
          <div className="space-y-3">
            {combinedDemos.map((call) => {
              const expanded = expandedId === call.id;
              const rec = transcriptByCallId.get(call.callId) ?? call;
              const interest = (rec.hotDeal?.interest ?? "Warm").toLowerCase();
              const badgeTone =
                interest === "hot"
                  ? "border-[#222222] bg-[#161618] text-white"
                  : interest === "cold"
                    ? "border-[#222222] bg-[#0E0E10] text-[#EF4444]"
                    : "border-[#222222] bg-[#0E0E10] text-[#A1A1AA]";
              return (
                <article
                  key={call.id}
                  className="rounded-xl border border-[#222222] bg-[#050505] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-white">
                          {rec.visitor} | {rec.agency}
                        </span>
                        <Badge variant="outline" className="font-mono text-[10px]">
                          {rec.niche}
                        </Badge>
                        <span
                          className={`rounded-md border px-2 py-0.5 font-mono text-[10px] uppercase ${badgeTone}`}
                        >
                          {rec.hotDeal?.interest ?? "Briefing"}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-3 font-mono text-[11px] text-[#94a3b8]">
                        <span>Duration: {formatDuration(rec.durationSeconds)}</span>
                        <span>Phone: {rec.phoneNumber || "Web Audio Session"}</span>
                        <span>{new Date(rec.createdAt).toLocaleString()}</span>
                      </div>
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setExpandedId(expanded ? null : call.id)}
                      className="h-8 gap-1.5 text-xs"
                    >
                      {expanded ? (
                        <>
                          <ChevronUp className="h-3.5 w-3.5" />
                          Hide Transcript
                        </>
                      ) : (
                        <>
                          <ChevronDown className="h-3.5 w-3.5" />
                          Inspect Transcript ({rec.history.length})
                        </>
                      )}
                    </Button>
                  </div>

                  {rec.hotDeal?.whisper && (
                    <div className="rounded-lg border border-[#222222] bg-[#0E0E10] px-3 py-2 text-xs text-white">
                      <strong className="text-white">Admin Summary:</strong>{" "}
                      {rec.hotDeal.whisper} -{" "}
                      <span className="text-[#A1A1AA]">{rec.hotDeal.objection}</span>
                    </div>
                  )}

                  {expanded && (
                    <div className="space-y-3 border-t border-[#222222] pt-3">
                      {rec.audioDataUrl && (
                        <div className="space-y-1">
                          <div className="font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]">
                            Captured Mic Audio Snippet
                          </div>
                          <audio controls src={rec.audioDataUrl} className="h-9 w-full" />
                        </div>
                      )}
                      {rec.history.length === 0 ? (
                        <p className="text-xs text-[#A1A1AA]">
                          Metadata-only record (no conversation turns saved).
                        </p>
                      ) : (
                        <div className="max-h-60 space-y-2 overflow-y-auto rounded-lg border border-[#222222] bg-[#0E0E10] p-3">
                          {rec.history.map((turn, idx) => (
                            <div key={idx} className="text-xs leading-relaxed">
                              <span
                                className={cn(
                                  "mr-2 font-mono text-[10px] uppercase",
                                  turn.role === "user" ? "text-white" : "text-[#A1A1AA]",
                                )}
                              >
                                [{turn.role === "user" ? rec.visitor : "Niko"}]
                              </span>
                              <span className="text-white">{turn.content}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/** 1. AI Script Improvement Approvals Queue */
export function ScriptApprovalsPanel() {
  const [proposals, setProposals] = useState<ScriptProposal[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"pending" | "all">("pending");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editedText, setEditedText] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listScriptProposals();
      setProposals(res.proposals);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to load script proposals.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleDecision = async (
    id: string,
    decision: "approved" | "rejected",
    customScript?: string,
  ) => {
    setBusyId(id);
    try {
      await reviewScriptProposal({
        data: {
          id,
          decision,
          ...(customScript ? { editedText: customScript } : {}),
        },
      });
      toast.success(
        decision === "approved"
          ? "Script approved and promoted to global objection playbook."
          : "Script proposal rejected.",
      );
      setEditingId(null);
      setEditedText("");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to submit review.");
    } finally {
      setBusyId(null);
    }
  };

  const visible = useMemo(
    () => (filter === "pending" ? proposals.filter((p) => p.status === "pending") : proposals),
    [filter, proposals],
  );
  const pendingCount = proposals.filter((p) => p.status === "pending").length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Script Improvement Approvals Queue"
        desc="Review AI-detected objection rebuttals from live agency calls before promoting them to production voice prompts."
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={filter === "pending" ? "default" : "outline"}
            onClick={() => setFilter("pending")}
          >
            Pending Review ({pendingCount})
          </Button>
          <Button
            type="button"
            size="sm"
            variant={filter === "all" ? "default" : "outline"}
            onClick={() => setFilter("all")}
          >
            All Proposals ({proposals.length})
          </Button>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void load()}
          disabled={loading}
        >
          <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", loading && "animate-spin")} />
          Refresh Queue
        </Button>
      </div>

      {loading ? (
        <div className="space-y-3">
          <div className="h-44 rounded-2xl bg-card/60 animate-pulse border border-border" />
          <div className="h-44 rounded-2xl bg-card/60 animate-pulse border border-border" />
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card/70 p-8 text-center text-sm text-muted-foreground">
          {filter === "pending"
            ? "No pending AI script proposals in queue."
            : "No script proposals recorded yet."}
        </div>
      ) : (
        <div className="grid gap-4">
          {visible.map((item) => {
            const isEditing = editingId === item.id;
            const isBusy = busyId === item.id;
            return (
              <article
                key={item.id}
                className="rounded-2xl border border-border bg-card/85 p-5 shadow-lg space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold text-foreground">{item.agencyName}</h3>
                      <Badge variant="outline" className="text-[10px] font-mono">
                        {item.niche}
                      </Badge>
                      <Badge
                        variant={
                          item.status === "approved"
                            ? "default"
                            : item.status === "rejected"
                              ? "destructive"
                              : "secondary"
                        }
                        className="text-[10px] uppercase font-mono"
                      >
                        {item.status}
                      </Badge>
                    </div>
                    <p className="text-xs text-primary font-medium">
                      Detected Objection: "{item.objection}"
                    </p>
                  </div>
                  <span className="text-[11px] font-mono text-muted-foreground">
                    {new Date(item.createdAt).toLocaleString()}
                  </span>
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  <div className="rounded-xl border border-border bg-background/50 p-3.5 space-y-1">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                      Current Script
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {item.current || "No prior rebuttal documented"}
                    </p>
                  </div>
                  <div className="rounded-xl border border-primary/40 bg-primary/5 p-3.5 space-y-1">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-primary">
                      Proposed AI Script
                    </div>
                    <p className="text-xs leading-relaxed text-foreground">{item.proposed}</p>
                  </div>
                </div>

                {item.rationale && (
                  <div className="rounded-xl border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
                    <span className="font-semibold text-foreground">AI Rationale:</span>{" "}
                    {item.rationale}
                  </div>
                )}

                {item.status === "pending" && (
                  <div className="space-y-3 pt-1">
                    {isEditing ? (
                      <div className="space-y-2 rounded-xl border border-primary/40 bg-background/70 p-3">
                        <label className="block text-xs font-medium text-foreground">
                          Edit script before promoting to objection playbook
                        </label>
                        <Textarea
                          rows={3}
                          value={editedText}
                          onChange={(e) => setEditedText(e.target.value)}
                          className="text-xs"
                        />
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            disabled={isBusy || editedText.trim().length < 5}
                            onClick={() =>
                              void handleDecision(item.id, "approved", editedText.trim())
                            }
                          >
                            <Check className="mr-1.5 h-3.5 w-3.5" />
                            Confirm &amp; Approve
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={isBusy}
                            onClick={() => {
                              setEditingId(null);
                              setEditedText("");
                            }}
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => void handleDecision(item.id, "approved")}
                          className="bg-white hover:bg-neutral-200 text-[#050505] font-semibold"
                        >
                          <Check className="mr-1.5 h-3.5 w-3.5" />
                          Approve
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => {
                            setEditingId(item.id);
                            setEditedText(item.proposed);
                          }}
                        >
                          <Edit3 className="mr-1.5 h-3.5 w-3.5" />
                          Edit &amp; Approve
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={isBusy}
                          onClick={() => void handleDecision(item.id, "rejected")}
                        >
                          <X className="mr-1.5 h-3.5 w-3.5" />
                          Reject
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

type FleetAgency = Awaited<ReturnType<typeof adminFleet>>["agencies"][number];

/** 2. Live Agency Sniper Activity & Controls */
export function LiveAgencySniperPanel() {
  const [agencies, setAgencies] = useState<FleetAgency[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<FleetAgency | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminFleet();
      setAgencies(res.agencies);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to load live agency fleet.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const runControl = async (agency: FleetAgency, action: "pause" | "resume" | "remove") => {
    setBusyId(agency.user_id);
    try {
      await adminAgencyControl({ data: { agencyId: agency.user_id, action } });
      toast.success(
        action === "remove"
          ? `${agency.agency_name} terminated and removed from active fleet.`
          : action === "pause"
            ? `${agency.agency_name} calling paused immediately.`
            : `${agency.agency_name} calling resumed.`,
      );
      setConfirmRemove(null);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Control action failed.");
    } finally {
      setBusyId(null);
    }
  };

  const liveCount = agencies.filter((a) => a.auto_calling).length;
  const totalCalls = agencies.reduce((sum, a) => sum + (a.calls_made || 0), 0);
  const totalTransfers = agencies.reduce((sum, a) => sum + (a.transfers || 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Live Agency Sniper Activity & Controls"
        desc="Real-time fleet telemetry with masked prospect targeting and instant kill-switch governance."
      />

      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-[#222222] bg-[#0E0E10] p-4">
          <div className="text-xs text-[#A1A1AA]">Active Fleet Agencies</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">
            {agencies.length}
          </div>
        </div>
        <div className="rounded-xl border border-[#222222] bg-[#0E0E10] p-4">
          <div className="flex items-center gap-1.5 text-xs text-[#A1A1AA]">
            <span className="h-2 w-2 rounded-full bg-[#10B981]" />
            <span>Live Dialing Nodes</span>
          </div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">
            {liveCount}
          </div>
        </div>
        <div className="rounded-xl border border-[#222222] bg-[#0E0E10] p-4">
          <div className="text-xs text-[#A1A1AA]">Fleet Calls Logged</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">
            {totalCalls.toLocaleString()}
          </div>
        </div>
        <div className="rounded-xl border border-[#222222] bg-[#0E0E10] p-4">
          <div className="text-xs text-[#A1A1AA]">Qualified Live Transfers</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">
            {totalTransfers.toLocaleString()}
          </div>
        </div>
      </div>

      <div className="flex justify-end">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void load()}
          disabled={loading}
        >
          <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", loading && "animate-spin")} />
          Refresh Sniper Telemetry
        </Button>
      </div>

      {loading ? (
        <div className="space-y-3">
          <div className="h-44 rounded-2xl bg-[#0E0E10] animate-pulse border border-[#222222]" />
          <div className="h-44 rounded-2xl bg-[#0E0E10] animate-pulse border border-[#222222]" />
        </div>
      ) : agencies.length === 0 ? (
        <div className="rounded-2xl border border-[#222222] bg-[#0E0E10] p-8 text-center text-sm text-[#A1A1AA]">
          No agencies registered yet.
        </div>
      ) : (
        <div className="grid gap-4">
          {agencies.map((agency) => {
            const isBusy = busyId === agency.user_id;
            const winRate =
              agency.calls_made > 0
                ? ((agency.transfers / agency.calls_made) * 100).toFixed(1)
                : "0.0";
            return (
              <article
                key={agency.user_id}
                className="rounded-2xl border border-[#222222] bg-[#0E0E10] p-5 shadow-lg space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full border border-[#222222] bg-[#050505] px-2.5 py-0.5 text-[10px] font-mono uppercase",
                          agency.auto_calling ? "text-white" : "text-[#A1A1AA]",
                        )}
                      >
                        <span
                          className={cn(
                            "h-2 w-2 rounded-full",
                            agency.auto_calling ? "bg-[#10B981] animate-pulse" : "bg-[#A1A1AA]",
                          )}
                        />
                        {agency.auto_calling ? "Live Calling" : "Paused"}
                      </span>
                      <h3 className="text-base font-semibold text-white">
                        {agency.agency_name}
                      </h3>
                      <Badge variant="outline" className="text-[10px] font-mono uppercase">
                        {agency.plan}
                      </Badge>
                      <Badge variant="secondary" className="text-[10px]">
                        {agency.niche} | {agency.agent_voice}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap gap-4 text-xs font-mono text-[#A1A1AA] tabular-nums">
                      <span>
                        Active Lines:{" "}
                        <strong className="text-white">
                          {agency.outboundLinesCount} ({agency.outboundLinesCount * 60}/day)
                        </strong>
                      </span>
                      <span>Calls: {agency.calls_made.toLocaleString()}</span>
                      <span>Transfers: {agency.transfers.toLocaleString()}</span>
                      <span>Win Rate: {winRate}%</span>
                      <span>Leads: {agency.leadCount}</span>
                      <span>States: {agency.states.join(", ") || "None"}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {agency.auto_calling ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => void runControl(agency, "pause")}
                      >
                        <Pause className="mr-1.5 h-3.5 w-3.5" />
                        Pause Calling
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => void runControl(agency, "resume")}
                        className="bg-white hover:bg-neutral-200 text-[#050505] font-semibold"
                      >
                        <Play className="mr-1.5 h-3.5 w-3.5" />
                        Resume Calling
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={isBusy}
                      onClick={() => setConfirmRemove(agency)}
                    >
                      <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                      Terminate Agency
                    </Button>
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  <div className="rounded-xl border border-[#222222] bg-[#050505] p-3.5 space-y-2">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#A1A1AA]">
                      Masked Targeted Leads (PII Protected)
                    </div>
                    {agency.recentTargets.length === 0 ? (
                      <p className="text-xs text-[#A1A1AA]">No recent leads targeted.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {agency.recentTargets.map((t, idx) => (
                          <div
                            key={`${t.name}-${idx}`}
                            className="flex items-center justify-between text-xs font-mono"
                          >
                            <span className="text-white">
                              {t.name} <span className="text-[#A1A1AA]">({t.state})</span>
                            </span>
                            <span className="rounded border border-[#222222] bg-[#161618] px-1.5 py-0.5 text-[10px] text-white">
                              {t.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl border border-[#222222] bg-[#050505] p-3.5 space-y-2">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#A1A1AA]">
                      Recent Live Transfers
                    </div>
                    {agency.recentTransfers.length === 0 ? (
                      <p className="text-xs text-[#A1A1AA]">No transfers recorded yet.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {agency.recentTransfers.map((tr, idx) => (
                          <div
                            key={`${tr.name}-${idx}`}
                            className="flex items-center justify-between text-xs font-mono"
                          >
                            <span className="text-white">
                              {tr.name}{" "}
                              <span className="text-[#A1A1AA]">| {tr.plan || "Policy"}</span>
                            </span>
                            <span className="rounded border border-[#222222] bg-[#161618] px-1.5 py-0.5 text-[10px] text-white">
                              {tr.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Dialog
        open={Boolean(confirmRemove)}
        onOpenChange={(open) => !open && setConfirmRemove(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Terminate {confirmRemove?.agency_name}?</DialogTitle>
            <DialogDescription>
              This immediately stops outbound dialing and removes the agency profile from active
              operations. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmRemove(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={!confirmRemove || busyId === confirmRemove.user_id}
              onClick={() => confirmRemove && void runControl(confirmRemove, "remove")}
            >
              Confirm Termination
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const INSPECTOR_TABLES = [
  "agency_profiles",
  "agency_leads",
  "hot_transfers",
  "demo_calls",
  "founder_waitlist",
  "agency_feedback",
  "objection_playbook",
] as const;
type InspectorTable = (typeof INSPECTOR_TABLES)[number];

/** 3. Database 25-Row Table Inspector */
export function DatabaseInspectorPanel() {
  const [table, setTable] = useState<InspectorTable>("agency_profiles");
  const [rows, setRows] = useState<Record<string, string | number | boolean | null>[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("");

  const load = useCallback(async (selectedTable: InspectorTable) => {
    setLoading(true);
    try {
      const res = await adminTablePreview({ data: { table: selectedTable } });
      setRows(res.rows);
      setCount(res.count);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to inspect table.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(table);
  }, [load, table]);

  const columns = useMemo(() => {
    const keys = new Set<string>();
    for (const row of rows) {
      Object.keys(row).forEach((k) => keys.add(k));
    }
    return [...keys];
  }, [rows]);

  const filteredRows = useMemo(() => {
    if (!filter.trim()) return rows;
    const q = filter.toLowerCase();
    return rows.filter((row) =>
      Object.values(row).some((val) =>
        String(val ?? "")
          .toLowerCase()
          .includes(q),
      ),
    );
  }, [rows, filter]);

  const formatCell = (col: string, val: unknown) => {
    if (val === null || val === undefined) return "-";
    if (typeof val === "boolean") return val ? "true" : "false";
    if (typeof val === "object") return JSON.stringify(val);
    const str = String(val);
    if ((col.endsWith("_at") || col === "createdAt") && !Number.isNaN(Date.parse(str))) {
      return new Date(str).toLocaleString();
    }
    return str;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Database 25-Row Table Inspector"
        desc="Read-only Super-Admin telemetry across all persisted platform tables with exact record counts."
      />

      <div className="flex flex-wrap gap-2">
        {INSPECTOR_TABLES.map((t) => (
          <Button
            key={t}
            type="button"
            size="sm"
            variant={table === t ? "default" : "outline"}
            onClick={() => setTable(t)}
            className="font-mono text-xs"
          >
            <Table2 className="mr-1.5 h-3.5 w-3.5" />
            {t}
          </Button>
        ))}
      </div>

      <div className="rounded-2xl border border-border bg-card/85 p-5 shadow-lg space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Badge variant="outline" className="font-mono text-xs">
              <Database className="mr-1.5 h-3.5 w-3.5 text-primary" />
              {table}
            </Badge>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              Total rows: <strong className="text-foreground">{count}</strong> | Showing{" "}
              {filteredRows.length} (max 25)
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter rows..."
              className="h-8 w-48 font-mono text-xs"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void load(table)}
              disabled={loading}
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            </Button>
          </div>
        </div>

        <div className="max-h-[30rem] overflow-auto rounded-xl border border-border bg-obsidian">
          {loading ? (
            <div className="p-8 text-center font-mono text-xs text-muted-foreground">
              Querying {table}...
            </div>
          ) : filteredRows.length === 0 ? (
            <div className="p-8 text-center font-mono text-xs text-muted-foreground">
              No rows found in {table}.
            </div>
          ) : (
            <table className="w-full text-left font-mono text-xs tabular-nums">
              <thead className="sticky top-0 bg-[#0E0E10] text-[11px] text-white border-b border-[#222222]">
                <tr>
                  {columns.map((col) => (
                    <th key={col} className="whitespace-nowrap px-3 py-2.5 font-semibold">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {filteredRows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-primary/5">
                    {columns.map((col) => (
                      <td
                        key={col}
                        className="max-w-xs truncate whitespace-nowrap px-3 py-2 text-foreground/90"
                        title={formatCell(col, row[col])}
                      >
                        {formatCell(col, row[col])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

/** 4. Master Hermes Command Console (Admin-only Master Baritone) */
export function MasterHermesConsolePanel() {
  const store = useStore((s) => s);
  const [messages, setMessages] = useState<{ role: "user" | "assistant"; content: string }[]>([
    {
      role: "assistant",
      content:
        "Niko Master Operations Core online (Master Baritone Persona). Compliance firewalls armed (NAIC 570 / 613, 8 AM-8 PM Mon-Sat local window). Ready for your executive directive.",
    },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [scanResult, setScanResult] = useState<HermesScanResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const sendDirective = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    const nextHistory = [...messages, { role: "user" as const, content: trimmed }];
    setMessages(nextHistory);
    setInput("");
    setBusy(true);
    try {
      const statsContext = `Tenants: ${store.tenants.length}. Leads on device: ${store.leads.length}. Calls logged: ${store.calls.length}. Pending approvals: ${store.proposals.filter((p) => p.status === "pending").length}.`;
      const res = await brainChat({
        data: {
          knowledge: store.knowledge.slice(0, 40),
          stats: statsContext,
          history: nextHistory.slice(-16),
        },
      });
      setMessages((prev) => [...prev, { role: "assistant", content: res.reply }]);
      if (voiceEnabled) {
        void speakTextWithNikoVoice(res.reply).catch(() => {});
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Hermes core could not reply.");
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendDirective(input);
  };

  const triggerScan = async () => {
    setScanning(true);
    try {
      const res = await runHermesSystemScan({ autoHeal: true });
      setScanResult(res);
      setRefreshKey((k) => k + 1);
      toast.success(`Compliance & telemetry scan complete: ${res.overallStatus.toUpperCase()}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Scan failed.");
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Master Hermes Command Console"
        desc="Executive command link to Niko's autonomous core using the admin-locked Master Baritone persona."
      />

      <div className="rounded-2xl border border-primary/30 bg-card/90 p-5 shadow-xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/15 text-primary border border-primary/30">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-foreground">
                  Niko Master Executive Console
                </h3>
                <Badge className="bg-[#161618] text-white border border-[#222222] text-[10px] font-mono">
                  Master Baritone | Admin Only
                </Badge>
              </div>
              <p className="text-xs text-[#A1A1AA]">
                Query fleet telemetry, audit NAIC/TCPA status, or issue live directives.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void triggerScan()}
              disabled={scanning}
            >
              <Activity className={cn("mr-1.5 h-3.5 w-3.5", scanning && "animate-pulse")} />
              {scanning ? "Scanning..." : "Run Compliance Scan"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                if (voiceEnabled) stopSpeaking();
                setVoiceEnabled((v) => !v);
              }}
              title="Toggle Master Baritone voice playback"
            >
              {voiceEnabled ? (
                <Volume2 className="h-4 w-4 text-white" />
              ) : (
                <VolumeX className="h-4 w-4 text-[#A1A1AA]" />
              )}
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            "Summarize live fleet conversion & objection trends",
            "Verify 8 AM-8 PM Mon-Sat TCPA & Sunday blackout compliance",
            "List top performing win-back niches across agencies",
          ].map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => void sendDirective(prompt)}
              disabled={busy}
              className="rounded-lg border border-[#222222] bg-[#050505] px-2.5 py-1.5 text-[11px] text-[#A1A1AA] hover:bg-[#161618] hover:text-white transition-colors cursor-pointer"
            >
              <Sparkles className="mr-1 inline h-3 w-3 text-white" />
              {prompt}
            </button>
          ))}
        </div>

        <div className="max-h-80 space-y-3 overflow-y-auto rounded-xl border border-[#222222] bg-[#050505] p-4">
          {messages.map((m, idx) => (
            <div
              key={idx}
              className={cn(
                "rounded-xl px-3.5 py-2.5 text-xs leading-relaxed",
                m.role === "user"
                  ? "ml-auto max-w-[80%] bg-white text-[#050505] font-medium"
                  : "mr-auto max-w-[90%] border border-[#222222] bg-[#0E0E10] text-white",
              )}
            >
              <div className="mb-1 text-[10px] font-mono uppercase opacity-75">
                {m.role === "user" ? "Super-Admin" : "Niko Master Baritone"}
              </div>
              {m.content}
            </div>
          ))}
          {busy && (
            <div className="text-xs font-mono text-white animate-pulse">
              Niko Master Core analyzing telemetry...
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="flex gap-2">
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Issue an executive directive or query live fleet telemetry..."
            disabled={busy}
            className="text-xs"
          />
          <Button type="submit" disabled={busy || !input.trim()}>
            <Send className="mr-1.5 h-3.5 w-3.5" />
            Send
          </Button>
        </form>

        {scanResult && (
          <div className="grid gap-2.5 border-t border-[#222222] pt-4 sm:grid-cols-5">
            {scanResult.subsystems.map((sub) => (
              <div
                key={sub.id}
                className="rounded-xl border border-[#222222] bg-[#050505] p-3 text-xs space-y-1"
              >
                <div className="flex items-center gap-1.5 font-semibold text-white">
                  {sub.status === "nominal" || sub.status === "healed" ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#10B981] shrink-0" />
                  ) : (
                    <ShieldAlert className="h-3.5 w-3.5 text-[#EF4444] shrink-0" />
                  )}
                  <span className="truncate">{sub.name}</span>
                </div>
                <div className="font-mono text-[10px] text-muted-foreground">
                  {sub.status.toUpperCase()} | {sub.latencyMs}ms
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <HermesControls refreshKey={refreshKey} />
      <DailyIntelligenceReport />
    </div>
  );
}
