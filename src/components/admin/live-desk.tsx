import {
  Activity,
  Building2,
  CheckCircle2,
  Ear,
  Edit2,
  Headphones,
  MessageSquare,
  Play,
  Plus,
  Radio,
  Send,
  Share2,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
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
import type { VoiceId } from "@/lib/cadence";
import { parseTurns, useLiveCalls } from "@/lib/live-calls";
import { generateWhatsAppLeadDossier } from "@/lib/m-and-a-flywheel";
import {
  type CarrierPartner,
  addCarrier,
  deleteCarrier,
  testCarrierTrunk,
  updateCarrier,
  useStore,
} from "@/lib/store";
import { cn } from "@/lib/utils";
import { VOICES, speakAsync, stopSpeaking } from "@/lib/voices";

/** Universal omni-capable life insurance sub-agents reporting to Master Agent Niko. */
export const SUB_AGENTS: { id: VoiceId; specialty: string }[] = [
  { id: "ava", specialty: "Level Term & Mortgage Protection | High momentum closer" },
  { id: "james", specialty: "Universal Life & Senior Final Expense | Calm authority" },
  { id: "sophia", specialty: "Whole Life & Family Safeguards | Empathy & trust" },
];

interface PlayerState {
  key: string;
  turn: number;
}

function useConversationPlayer() {
  const [playing, setPlaying] = useState<PlayerState | null>(null);
  const [muted, setMuted] = useState(false);
  const token = useRef(0);

  const stop = () => {
    token.current++;
    stopSpeaking();
    setPlaying(null);
  };

  const play = async (key: string, voice: VoiceId, transcript: string) => {
    stop();
    const my = ++token.current;
    const turns = parseTurns(transcript);
    for (let i = 0; i < turns.length; i++) {
      if (token.current !== my) return;
      setPlaying({ key, turn: i });
      const t = turns[i]!;
      if (muted) {
        await new Promise((r) => setTimeout(r, Math.max(1200, t.text.length * 45)));
      } else {
        await speakAsync(t.speaker === "agent" ? voice : "prospect", t.text);
      }
    }
    if (token.current === my) setPlaying(null);
  };

  useEffect(() => () => stop(), []);
  return { playing, play, stop, muted, setMuted };
}

function TranscriptView({
  transcript,
  activeTurn,
}: {
  transcript: string;
  activeTurn: number | null;
}) {
  const turns = parseTurns(transcript);
  if (!turns.length) return <p className="text-xs text-muted-foreground">Connecting...</p>;
  return (
    <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-lg bg-muted/50 p-3 text-xs">
      {turns.map((t, i) => (
        <div
          key={i}
          className={cn(
            "rounded px-2 py-1 transition-colors",
            t.speaker === "agent" ? "text-foreground" : "text-muted-foreground",
            activeTurn === i && "bg-primary/15 ring-1 ring-primary/40",
          )}
        >
          <span className="mr-1.5 font-semibold">
            {t.speaker === "agent" ? "Agent" : "Customer"}:
          </span>
          {t.text}
        </div>
      ))}
    </div>
  );
}

function WhisperBar({ subAgentName }: { subAgentName: string }) {
  const [whisper, setWhisper] = useState("");

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!whisper.trim()) return;
    toast.success(`Whisper sent to ${subAgentName}: "${whisper.trim()}"`);
    setWhisper("");
  };

  return (
    <form onSubmit={handleSend} className="flex items-center gap-2 pt-1">
      <div className="relative flex-1">
        <MessageSquare className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
        <Input
          value={whisper}
          onChange={(e) => setWhisper(e.target.value)}
          placeholder={`Whisper guidance to ${subAgentName} (e.g. "Focus on DIME formula" or "Highlight 30-day free look")...`}
          className="h-8 pl-8 text-xs bg-background/80"
        />
      </div>
      <Button
        type="submit"
        size="sm"
        variant="secondary"
        className="h-8 gap-1.5 px-3 text-xs shrink-0"
      >
        <Send className="h-3 w-3" />
        <span>Whisper</span>
      </Button>
    </form>
  );
}

export function LiveCallDesk() {
  const live = useLiveCalls();
  const calls = useStore((s) => s.calls);
  const carriers = useStore((s) => s.carriers);
  const { playing, play, stop, muted, setMuted } = useConversationPlayer();
  const [openId, setOpenId] = useState<string | null>(null);

  // Carrier SIP Trunk Manager state
  const [isCarrierModalOpen, setIsCarrierModalOpen] = useState(false);
  const [editingCarrierId, setEditingCarrierId] = useState<string | null>(null);
  const [pingStatus, setPingStatus] = useState<
    Record<string, { testing?: boolean; success?: boolean; latencyMs?: number; status?: string }>
  >({});
  const [carrierFormData, setCarrierFormData] = useState<{
    name: string;
    tier: "preferred" | "standard";
    supportedLines: ("term" | "whole" | "final_expense" | "mortgage_protection" | "iul")[];
    sipTrunkUri: string;
    directPhone: string;
    underwritingSpeed: "instant" | "accelerated" | "traditional" | "full";
    notes: string;
  }>({
    name: "",
    tier: "preferred",
    supportedLines: ["term"],
    sipTrunkUri: "sip:lincoln-term@trunk.niko.internal",
    directPhone: "+18005550199",
    underwritingSpeed: "accelerated",
    notes: "",
  });

  const openAddCarrierModal = () => {
    setEditingCarrierId(null);
    setCarrierFormData({
      name: "",
      tier: "preferred",
      supportedLines: ["term"],
      sipTrunkUri: "sip:inbound@trunk.niko.internal",
      directPhone: "+18005550199",
      underwritingSpeed: "accelerated",
      notes: "",
    });
    setIsCarrierModalOpen(true);
  };

  const openEditCarrierModal = (c: CarrierPartner) => {
    setEditingCarrierId(c.id);
    setCarrierFormData({
      name: c.name,
      tier: c.tier,
      supportedLines: [...c.supportedLines],
      sipTrunkUri: c.sipTrunkUri,
      directPhone: c.directPhone,
      underwritingSpeed: c.underwritingSpeed,
      notes: c.notes || "",
    });
    setIsCarrierModalOpen(true);
  };

  const handleSaveCarrier = (e: React.FormEvent) => {
    e.preventDefault();
    if (!carrierFormData.name.trim()) {
      toast.error("Carrier name is required");
      return;
    }
    const uri = carrierFormData.sipTrunkUri.trim();
    if (!/^sips?:[a-zA-Z0-9_.-]+@[a-zA-Z0-9_.:-]+$/i.test(uri)) {
      toast.error('Invalid RFC 3261 SIP URI format (e.g. "sip:carrier@trunk.niko.internal")');
      return;
    }
    if (carrierFormData.supportedLines.length === 0) {
      toast.error("Select at least one supported policy line");
      return;
    }

    if (editingCarrierId) {
      updateCarrier(editingCarrierId, carrierFormData);
      toast.success(`Carrier trunk "${carrierFormData.name}" updated successfully.`);
    } else {
      addCarrier(carrierFormData);
      toast.success(
        `Carrier trunk "${carrierFormData.name}" provisioned and added to active matrix.`,
      );
    }
    setIsCarrierModalOpen(false);
  };

  const handleDeleteCarrier = (c: CarrierPartner) => {
    if (c.id === "internal-agency-desk") {
      toast.error("Cannot delete internal agency fallback trunk.");
      return;
    }
    try {
      deleteCarrier(c.id);
      toast.success(`Carrier trunk "${c.name}" removed from routing matrix.`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to delete carrier");
    }
  };

  const handlePingTrunk = async (c: CarrierPartner) => {
    setPingStatus((prev) => ({
      ...prev,
      [c.id]: { testing: true },
    }));
    try {
      const res = await testCarrierTrunk(c.id);
      setPingStatus((prev) => ({
        ...prev,
        [c.id]: { testing: false, ...res },
      }));
      if (res.success) {
        toast.success(res.status);
      } else {
        toast.error(res.status);
      }
    } catch {
      setPingStatus((prev) => ({
        ...prev,
        [c.id]: {
          testing: false,
          success: false,
          latencyMs: 0,
          status: "Trunk ping failure",
        },
      }));
      toast.error(`Trunk ping failed for ${c.name}`);
    }
  };

  const agentStats = SUB_AGENTS.map((a) => {
    const mine = calls.filter((c) => c.voice === a.id);
    const interested = mine.filter((c) => c.outcome === "interested").length;
    return {
      ...a,
      total: mine.length,
      interested,
      rate: mine.length ? ((interested / mine.length) * 100).toFixed(1) : "0.0",
      onCall: live.some((l) => l.voice === a.id && l.status !== "ended"),
    };
  });

  return (
    <div className="space-y-6">
      <section
        className="space-y-3 rounded-xl border bg-card p-5"
        aria-labelledby="transfer-hub-title"
      >
        <div>
          <h3 id="transfer-hub-title" className="text-sm font-semibold">
            Client Transfers &amp; Deal Telemetry Hub
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Transfer dossiers and recordings require a persisted hot-transfer data source, which is
            not available in the current Supabase schema.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="border-b text-muted-foreground">
              <tr>
                <th className="px-2 py-2 font-medium">Client Agency</th>
                <th className="px-2 py-2 font-medium">Lead</th>
                <th className="px-2 py-2 font-medium">Benefit</th>
                <th className="px-2 py-2 font-medium">Carrier</th>
                <th className="px-2 py-2 font-medium">Transfer Time</th>
                <th className="px-2 py-2 font-medium">Bridge Latency</th>
                <th className="px-2 py-2 font-medium">Recording</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={7} className="px-2 py-6 text-center text-muted-foreground">
                  No persisted transfer records are available.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Hierarchy: Niko -> sub-agents */}
      <div className="rounded-xl border bg-card p-5">
        <div className="mb-4 flex items-center gap-2">
          <Radio className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-semibold">Niko | Master agent</h3>
          <Badge variant="outline" className="text-[10px]">
            Directs every caller
          </Badge>
        </div>
        <p className="mb-4 text-xs text-muted-foreground">
          Ava, James and Sophia are Niko's caller sub-agents. Each uses Niko's approved playbooks
          and reports every call back to Niko, who reports to you.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          {agentStats.map((a) => (
            <div key={a.id} className="rounded-lg border bg-background/60 p-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold">{VOICES[a.id].name}</span>
                <Badge variant={a.onCall ? "default" : "secondary"} className="text-[10px]">
                  {a.onCall ? "On a call" : "Ready"}
                </Badge>
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">{a.specialty}</p>
              <div className="mt-2 flex justify-between text-[11px] tabular-nums">
                <span>{a.total} calls</span>
                <span>{a.interested} interested</span>
                <span className="font-semibold text-primary">{a.rate}%</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Module 1: Dedicated Multi-Carrier SIP Trunking Matrix & Management Console */}
      <div className="rounded-xl border bg-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-primary" />
              <h3 className="text-sm font-semibold">
                Carrier Partner &amp; Dedicated SIP Trunking Matrix
              </h3>
              <Badge
                variant="outline"
                className="text-[10px] text-white border-[#222222] bg-[#0E0E10]"
              >
                <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                {carriers?.length ?? 0} Trunks Active
              </Badge>
              <Badge
                variant="outline"
                className="text-[10px] text-primary border-primary/40 bg-primary/10"
              >
                RFC 3261 Ready
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Live automated policy routing matrix with dual-track SIP trunking, millisecond ping
              diagnostics, and closer bridges.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              onClick={openAddCarrierModal}
              className="h-8 gap-1.5 text-xs font-semibold shadow-sm"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Carrier Trunk
            </Button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 pt-1">
          {carriers?.map((c) => {
            const ping = pingStatus[c.id];
            const isFallback = c.id === "internal-agency-desk";

            return (
              <div
                key={c.id}
                className={cn(
                  "rounded-lg border bg-muted/20 p-3.5 space-y-2 text-xs transition-all relative flex flex-col justify-between",
                  isFallback && "border-primary/40 bg-primary/[0.03]",
                )}
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-foreground text-sm">{c.name}</span>
                        {isFallback && (
                          <Badge
                            variant="outline"
                            className="text-[9px] px-1 py-0 bg-primary/15 text-primary border-primary/40"
                          >
                            Permanent Fallback
                          </Badge>
                        )}
                      </div>
                      <div className="text-[11px] text-muted-foreground mt-0.5">
                        Speed:{" "}
                        <span className="font-medium text-foreground capitalize">
                          {c.underwritingSpeed}
                        </span>{" "}
                        | Fallback: <span className="font-mono text-[10px]">{c.directPhone}</span>
                      </div>
                    </div>
                    <Badge
                      variant={c.tier === "preferred" ? "default" : "secondary"}
                      className="text-[9px] py-0 px-1.5 uppercase font-mono tracking-wider shrink-0"
                    >
                      {c.tier}
                    </Badge>
                  </div>

                  <div
                    className="font-mono text-[11px] text-primary truncate bg-background/80 p-1.5 rounded border border-muted"
                    title={c.sipTrunkUri}
                  >
                    {c.sipTrunkUri}
                  </div>

                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {c.supportedLines.map((line) => (
                      <span
                        key={line}
                        className="inline-block px-1.5 py-0.5 rounded text-[9px] font-mono bg-muted text-muted-foreground border border-border"
                      >
                        {line.replace("_", " ")}
                      </span>
                    ))}
                  </div>

                  {c.notes && (
                    <p className="text-[10px] text-muted-foreground italic line-clamp-1">
                      {c.notes}
                    </p>
                  )}
                </div>

                {/* Diagnostics & Actions */}
                <div className="pt-2 border-t border-muted/80 space-y-2">
                  {/* Ping Status Output */}
                  {ping && (
                    <div
                      className={cn(
                        "text-[10px] font-mono py-1 px-2 rounded flex items-center justify-between",
                        ping.testing && "bg-muted text-muted-foreground animate-pulse",
                        ping.success &&
                          "bg-[#0E0E10] text-[#10B981] border border-[#222222]",
                        ping.success === false &&
                          "bg-[#0E0E10] text-[#EF4444] border border-[#222222]",
                      )}
                    >
                      <span>
                        {ping.testing
                          ? "Testing RFC 3261 OPTIONS..."
                          : ping.success
                            ? `[OK] ${ping.latencyMs}ms | 200 OK`
                            : `[ERR] Error`}
                      </span>
                      {ping.status && (
                        <span className="truncate max-w-[120px]" title={ping.status}>
                          {ping.status}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={ping?.testing}
                      onClick={() => handlePingTrunk(c)}
                      className="h-7 text-[10px] px-2 gap-1 flex-1 font-medium"
                      title="Simulate RFC 3261 OPTIONS heartbeat ping"
                    >
                      <Zap className="h-3 w-3 text-white" />
                      <span>{ping?.testing ? "Testing..." : "Ping Ping"}</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => openEditCarrierModal(c)}
                      className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                      title="Edit Carrier Configuration"
                    >
                      <Edit2 className="h-3 w-3" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={isFallback}
                      onClick={() => handleDeleteCarrier(c)}
                      className={cn(
                        "h-7 w-7 p-0",
                        isFallback
                          ? "text-muted-foreground/30 cursor-not-allowed"
                          : "text-[#A1A1AA] hover:text-[#EF4444] hover:bg-[#161618]",
                      )}
                      title={
                        isFallback
                          ? "Internal fallback trunk cannot be deleted"
                          : "Decommission Carrier Trunk"
                      }
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Add / Edit Carrier SIP Trunk Dialog */}
      <Dialog open={isCarrierModalOpen} onOpenChange={setIsCarrierModalOpen}>
        <DialogContent className="sm:max-w-[500px]">
          <form onSubmit={handleSaveCarrier}>
            <DialogHeader>
              <DialogTitle>
                {editingCarrierId
                  ? "Configure Carrier Partner Trunk"
                  : "Provision Carrier Partner SIP Trunk"}
              </DialogTitle>
              <DialogDescription className="text-xs">
                Configure RFC 3261 compliant SIP trunking endpoints for instant policy routing and
                warm closer handoffs.
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-3 py-4 text-xs">
              <div className="space-y-1">
                <label className="font-semibold text-foreground">Carrier Partner Name *</label>
                <Input
                  required
                  placeholder="e.g. Lincoln Financial, Transamerica, Mutual of Omaha"
                  value={carrierFormData.name}
                  onChange={(e) =>
                    setCarrierFormData((prev) => ({ ...prev, name: e.target.value }))
                  }
                  className="h-8 text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="font-semibold text-foreground">Priority Tier</label>
                  <select
                    value={carrierFormData.tier}
                    onChange={(e) =>
                      setCarrierFormData((prev) => ({
                        ...prev,
                        tier: e.target.value as "preferred" | "standard",
                      }))
                    }
                    className="w-full h-8 rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="preferred">Preferred Partner</option>
                    <option value="standard">Standard Partner</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-foreground">Underwriting Speed</label>
                  <select
                    value={carrierFormData.underwritingSpeed}
                    onChange={(e) =>
                      setCarrierFormData((prev) => ({
                        ...prev,
                        underwritingSpeed: e.target.value as
                          "instant" | "accelerated" | "traditional" | "full",
                      }))
                    }
                    className="w-full h-8 rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="instant">Instant (API)</option>
                    <option value="accelerated">Accelerated (AUW)</option>
                    <option value="traditional">Traditional</option>
                    <option value="full">Full Underwriting</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-foreground">SIP Trunk URI (RFC 3261) *</label>
                <Input
                  required
                  placeholder="sip:transfers-carrier@trunk.niko.internal"
                  value={carrierFormData.sipTrunkUri}
                  onChange={(e) =>
                    setCarrierFormData((prev) => ({ ...prev, sipTrunkUri: e.target.value }))
                  }
                  className="h-8 text-xs font-mono"
                />
                <span className="text-[10px] text-muted-foreground">
                  Must start with &quot;sip:&quot; or &quot;sips:&quot; and contain valid host
                  domain.
                </span>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-foreground">
                  Direct Closer Phone (E.164 Fallback)
                </label>
                <Input
                  placeholder="+18005550199"
                  value={carrierFormData.directPhone}
                  onChange={(e) =>
                    setCarrierFormData((prev) => ({ ...prev, directPhone: e.target.value }))
                  }
                  className="h-8 text-xs font-mono"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-foreground block">
                  Supported Policy Lines *
                </label>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {(
                    [
                      { id: "term", label: "Term Life" },
                      { id: "whole", label: "Whole Life" },
                      { id: "final_expense", label: "Final Expense" },
                      { id: "mortgage_protection", label: "Mortgage Protection" },
                      { id: "iul", label: "IUL" },
                    ] as const
                  ).map((line) => {
                    const isSelected = carrierFormData.supportedLines.includes(line.id);
                    return (
                      <button
                        key={line.id}
                        type="button"
                        onClick={() => {
                          setCarrierFormData((prev) => ({
                            ...prev,
                            supportedLines: isSelected
                              ? prev.supportedLines.filter((l) => l !== line.id)
                              : [...prev.supportedLines, line.id],
                          }));
                        }}
                        className={cn(
                          "px-2.5 py-1 rounded text-xs border font-medium transition-all",
                          isSelected
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-muted/50 text-muted-foreground border-border hover:bg-muted",
                        )}
                      >
                        {line.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-foreground">Operational Notes</label>
                <Input
                  placeholder="e.g. Non-medical up to $1M under age 50. High pass-through."
                  value={carrierFormData.notes}
                  onChange={(e) =>
                    setCarrierFormData((prev) => ({ ...prev, notes: e.target.value }))
                  }
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsCarrierModalOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm">
                {editingCarrierId ? "Save Changes" : "Provision Trunk"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Live calls */}
      <div className="rounded-xl border bg-card p-5">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Ear className="h-4 w-4 text-primary" />
            <h3 className="text-sm font-semibold">Listen live</h3>
            <Badge variant="outline" className="text-[10px]">
              {live.filter((l) => l.status !== "ended").length} active
            </Badge>
          </div>
          <Button size="sm" variant="outline" onClick={() => setMuted(!muted)} className="gap-1.5">
            {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            {muted ? "Muted (transcript only)" : "Sound on"}
          </Button>
        </div>
        {live.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
            No calls right now. Calls appear here the moment a sub-agent starts dialing.
          </p>
        ) : (
          <div className="space-y-3">
            {live.map((l) => {
              const isPlaying = playing?.key === l.id;
              return (
                <div key={l.id} className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm">
                      <span className="font-semibold">{VOICES[l.voice].name}</span>
                      <span className="text-muted-foreground"> -&gt; {l.leadName}</span>
                      <span className="ml-2 font-mono text-[11px] text-muted-foreground">
                        via {l.fromNumber}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge
                        variant={l.status === "connected" ? "default" : "secondary"}
                        className={cn("text-[10px]", l.status === "dialing" && "animate-pulse")}
                      >
                        {l.status === "dialing"
                          ? "Ringing"
                          : l.status === "connected"
                            ? "Live"
                            : "Ended"}
                      </Badge>
                      {l.status !== "dialing" &&
                        (isPlaying ? (
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={stop}
                            className="gap-1.5"
                          >
                            <Square className="h-3 w-3" /> Stop
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            onClick={() => play(l.id, l.voice, l.transcript)}
                            className="gap-1.5"
                          >
                            <Headphones className="h-3.5 w-3.5" /> Listen
                          </Button>
                        ))}
                    </div>
                  </div>
                  {l.status !== "dialing" && (
                    <div className="mt-2 space-y-2">
                      <TranscriptView
                        transcript={l.transcript}
                        activeTurn={isPlaying ? playing!.turn : null}
                      />
                      <WhisperBar subAgentName={VOICES[l.voice].name} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Recordings */}
      <div className="rounded-xl border bg-card p-5">
        <div className="mb-3 flex items-center gap-2">
          <Play className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-semibold">Call recordings</h3>
          <span className="text-[11px] text-muted-foreground">
            Both sides replayed: agent voice and customer voice
          </span>
        </div>
        {calls.length === 0 ? (
          <p className="text-xs text-muted-foreground">No completed calls yet.</p>
        ) : (
          <div className="divide-y">
            {calls.slice(0, 25).map((c) => {
              const isPlaying = playing?.key === c.id;
              const open = openId === c.id || isPlaying;
              return (
                <div key={c.id} className="py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      className="min-w-0 flex-1 text-left text-sm"
                      onClick={() => setOpenId(openId === c.id ? null : c.id)}
                    >
                      <span className="font-medium">{c.name}</span>
                      <span className="ml-2 text-[11px] text-muted-foreground">
                        {VOICES[c.voice].name} | {c.outcome.replace("_", " ")} |{" "}
                        {new Date(c.at).toLocaleString()}
                      </span>
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={(e) => {
                          e.stopPropagation();
                          const text = generateWhatsAppLeadDossier({
                            name: c.name,
                            phone: c.phone,
                            currentCarrier: c.plan,
                            coverageAmount: 500000,
                            policyType: "term",
                          });
                          navigator.clipboard.writeText(text);
                          toast.success("Executive WhatsApp Lead Dossier copied to clipboard!");
                        }}
                        className="gap-1 text-xs text-white hover:text-[#A1A1AA] h-8 px-2"
                        title="Copy pre-formatted WhatsApp handoff dossier"
                      >
                        <Share2 className="h-3 w-3" /> Dossier
                      </Button>
                      {isPlaying ? (
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={stop}
                          className="gap-1.5 h-8"
                        >
                          <Square className="h-3 w-3" /> Stop
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => play(c.id, c.voice, c.transcript)}
                          className="gap-1.5 h-8"
                        >
                          <Play className="h-3 w-3" /> Play
                        </Button>
                      )}
                    </div>
                  </div>
                  {open && (
                    <div className="mt-2">
                      <TranscriptView
                        transcript={c.transcript}
                        activeTurn={isPlaying ? playing!.turn : null}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export const LiveDesk = LiveCallDesk;
