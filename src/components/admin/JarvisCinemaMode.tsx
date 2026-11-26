import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Activity,
  Clock,
  Maximize2,
  Mic,
  Send,
  ShieldAlert,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { NikoVisorAvatar, type VisorState } from "@/components/NikoVisorAvatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getWaveDialingStatus } from "@/lib/cadence";
import { MIN_LINE_REPUTATION } from "@/lib/compliance";
import { hermesAdminChat, type adminGetCommandDeckData } from "@/lib/platform.functions";
import { invokeNikoBrain, speakNikoReply, type NikoBrainMessage } from "@/lib/niko-brain-client";
import { cn } from "@/lib/utils";
import { stopSpeaking } from "@/lib/voices";

type CommandDeckDataset = Awaited<ReturnType<typeof adminGetCommandDeckData>>;

const CONTINENTAL_ZONES = new Set(["ET", "CT", "MT", "PT"]);

export function JarvisCinemaMode({
  open,
  onClose,
  data,
  onReload,
}: {
  open: boolean;
  onClose: () => void;
  data: CommandDeckDataset | null;
  onReload: () => Promise<void>;
}) {
  const [now, setNow] = useState(() => new Date());
  const [visorState, setVisorState] = useState<VisorState>("idle");
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  const [directive, setDirective] = useState("");
  const [history, setHistory] = useState<NikoBrainMessage[]>([
    {
      role: "assistant",
      content: "Jarvis Cinema Core online. Speak or transmit an executive fleet directive.",
    },
  ]);
  const [replyText, setReplyText] = useState(history[0]?.content ?? "");

  useEffect(() => {
    if (!open) return;
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("keydown", onKeyDown);
      stopSpeaking();
    };
  }, [open, onClose]);

  const zones = useMemo(
    () => getWaveDialingStatus(now).filter((z) => CONTINENTAL_ZONES.has(z.code)),
    [now],
  );

  if (!open) return null;

  const fleet = data?.fleet ?? [];
  const activeCount = fleet.filter((a) => a.dialerStatus === "active").length;
  const totalCalls = fleet.reduce((s, a) => s + a.calls_made, 0);
  const totalTransfers = fleet.reduce((s, a) => s + a.transfers, 0);
  const clearedFloat = fleet.reduce((s, a) => s + a.wallet.cleared_balance, 0);
  const lockouts = fleet.filter((a) => a.dialerStatus === "locked").length;
  const flaggedDids = (data?.dids ?? []).filter(
    (d) => d.reputation_score < MIN_LINE_REPUTATION,
  ).length;

  const tickerItems = [
    ...(data?.hourlyReports ?? []).map(
      (r) =>
        `${r.agent_name}: ${r.dials_made} dials / ${r.transfers_connected} xfers — ${r.summary_text}`,
    ),
    ...(data?.complianceLogs ?? [])
      .slice(0, 4)
      .map((l) => `${l.event_type} [${l.state}] ${l.agency_name}: ${l.details}`),
  ];

  const speakBaritone = (text: string) => {
    if (!voiceEnabled || typeof window === "undefined") return;
    setVisorState("speaking");
    speakNikoReply(text, "admin_hermes", () => setVisorState("idle"));
  };

  const transmitDirective = async (
    text: string,
    requestedAction: "none" | "run_diagnostics" | "summarize_fleet_performance" = "none",
  ) => {
    const cleaned = text.trim();
    if (!cleaned || busy) return;
    const nextHistory = [...history, { role: "user" as const, content: cleaned }].slice(-20);
    setHistory(nextHistory);
    setDirective("");
    setBusy(true);
    setVisorState("listening");
    const localTelemetry = {
      activeAgencies: activeCount,
      totalAgencies: fleet.length,
      totalCalls,
      totalTransfers,
      clearedFloatUsd: clearedFloat,
      lockouts,
      flaggedDids,
    };
    let telemetryPayload: Record<string, unknown> = localTelemetry;
    let actionsExecuted: string[] = [];
    if (requestedAction !== "none") {
      try {
        const res = await hermesAdminChat({
          data: {
            history: nextHistory.slice(-14),
            requestedAction,
          },
        });
        if (res?.telemetry && typeof res.telemetry === "object") {
          telemetryPayload = { ...localTelemetry, ...res.telemetry };
        }
        if (Array.isArray(res?.actionsExecuted)) {
          actionsExecuted = res.actionsExecuted;
        }
      } catch {
        // Proceed with live deck telemetry via client invokeNikoBrain
      }
    }

    try {
      const { reply } = await invokeNikoBrain({
        persona: "admin",
        mode: "admin_hermes",
        context: `Live Super-Admin telemetry: ${JSON.stringify(telemetryPayload)}. Actions executed: ${actionsExecuted.join(" ") || "none"}.`,
        messages: nextHistory,
      });
      setReplyText(reply);
      setHistory((current) =>
        [...current, { role: "assistant" as const, content: reply }].slice(-20),
      );
      if (actionsExecuted.length > 0) {
        toast.success(actionsExecuted.join(" "));
        await onReload();
      }
      speakBaritone(reply);
    } catch {
      const fallbackReply = `Jarvis Cinema Core active: ${activeCount}/${fleet.length} agencies live, $${clearedFloat.toLocaleString()} cleared float, ${flaggedDids} DID alert(s).`;
      setReplyText(fallbackReply);
      setHistory((current) =>
        [...current, { role: "assistant" as const, content: fallbackReply }].slice(-20),
      );
      speakBaritone(fallbackReply);
    } finally {
      setBusy(false);
    }
  };

  const startVoiceDirective = () => {
    if (typeof window === "undefined") return;
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((e: { results: ArrayLike<{ 0?: { transcript?: string } }> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((e: { results: ArrayLike<{ 0?: { transcript?: string } }> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
      };
    };
    const RecCtor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (!RecCtor) {
      void transmitDirective(
        "Give a full cinema briefing on fleet revenue, calling windows, and flagged carrier DIDs.",
        "summarize_fleet_performance",
      );
      return;
    }
    const rec = new RecCtor();
    rec.lang = "en-US";
    rec.interimResults = false;
    setVisorState("listening");
    rec.onresult = (ev) => {
      const said = ev.results[ev.results.length - 1]?.[0]?.transcript?.trim();
      if (said) void transmitDirective(said);
    };
    rec.onerror = () => setVisorState("idle");
    rec.onend = () => {
      if (!busy) setVisorState("idle");
    };
    rec.start();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Big-Screen Jarvis Cinema Mode"
      className="fixed inset-0 z-50 flex flex-col justify-between overflow-y-auto bg-[#050505] p-6 text-white lg:p-10"
    >
      {/* Top Cinema War-Room Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#222222] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.22em] text-[#A1A1AA]">
            <Maximize2 className="h-3.5 w-3.5 text-white" />
            <span>Big-Screen Jarvis Cinema Mode · nkawindu0729@gmail.com</span>
          </div>
          <h2 className="text-lg font-bold tracking-tight text-white lg:text-xl">
            Niko &amp; Hermes Autonomous Operations Core
          </h2>
        </div>

        {/* Live US Timezone Windows */}
        <div className="flex flex-wrap items-center gap-2.5">
          {zones.map((zone) => (
            <div
              key={zone.code}
              className="flex items-center gap-2 rounded-lg border border-[#222222] bg-[#0E0E10] px-3 py-1.5 font-mono text-xs tabular-nums"
            >
              <Clock className="h-3.5 w-3.5 text-[#A1A1AA]" />
              <span className="font-bold text-white">{zone.code}</span>
              <span className="text-[#A1A1AA]">{zone.localTime}</span>
              <span
                className={cn(
                  "inline-flex items-center gap-1",
                  zone.isOpen ? "text-white" : "text-[#A1A1AA]",
                )}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    zone.isOpen ? "bg-[#10B981]" : "bg-[#EF4444]",
                  )}
                />
                {zone.isOpen ? "OPEN" : "CLOSED"}
              </span>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="icon"
            variant="outline"
            aria-label={voiceEnabled ? "Mute Jarvis Baritone" : "Unmute Jarvis Baritone"}
            onClick={() => {
              if (voiceEnabled) stopSpeaking();
              setVoiceEnabled((v) => !v);
            }}
          >
            {voiceEnabled ? (
              <Volume2 className="h-4 w-4 text-white" />
            ) : (
              <VolumeX className="h-4 w-4 text-[#A1A1AA]" />
            )}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              stopSpeaking();
              onClose();
            }}
            className="border-[#222222] text-white hover:bg-[#161618] whitespace-nowrap"
          >
            <X className="mr-1.5 h-4 w-4" />
            Exit Jarvis Mode
          </Button>
        </div>
      </header>

      {/* Center Pulsating 3D Cybernetic Core + KPI Wing */}
      <main className="my-6 grid items-center gap-8 lg:grid-cols-[1fr_420px_1fr]">
        {/* Left Telemetry Wing */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
          <div className="rounded-2xl border border-[#222222] bg-[#0E0E10] p-5">
            <div className="font-mono text-[11px] uppercase tracking-wider text-[#A1A1AA]">
              Active Agency Fleet
            </div>
            <div className="mt-1 font-mono text-4xl font-bold tabular-nums text-white">
              {activeCount}{" "}
              <span className="text-base font-normal text-[#A1A1AA]">/ {fleet.length}</span>
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-xs text-[#A1A1AA]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
              <span>60 dials/line/day STIR-SHAKEN A</span>
            </div>
          </div>

          <div className="rounded-2xl border border-[#222222] bg-[#0E0E10] p-5">
            <div className="font-mono text-[11px] uppercase tracking-wider text-[#A1A1AA]">
              Fleet Calls &amp; Qualified Transfers
            </div>
            <div className="mt-1 font-mono text-4xl font-bold tabular-nums text-white">
              {totalCalls.toLocaleString()} / {totalTransfers.toLocaleString()}
            </div>
            <div className="mt-1 text-xs text-[#A1A1AA]">
              $50 billed strictly on &gt;20s closer talk-time
            </div>
          </div>
        </div>

        {/* Central Pulsating Cybernetic Core */}
        <div className="flex flex-col items-center justify-center space-y-5">
          <div className="relative flex items-center justify-center rounded-full border border-[#222222] bg-[#050505] p-8 shadow-[0_0_60px_-20px_rgba(255,255,255,0.12)]">
            <div
              className={cn(
                "pointer-events-none absolute inset-2 rounded-full border border-[#222222] transition-transform duration-500",
                visorState === "speaking" ? "scale-105 opacity-100" : "scale-100 opacity-60",
              )}
            />
            <NikoVisorAvatar state={visorState} theme="frost" size="lg" showControls={false} />
          </div>

          <div className="w-full space-y-3 rounded-2xl border border-[#222222] bg-[#0E0E10] p-4 text-center">
            <p className="text-xs leading-relaxed text-white">
              <span className="mr-2 font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]">
                Hermes Master Core:
              </span>
              {busy ? "Processing telemetry…" : replyText}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={startVoiceDirective}
                className="bg-white text-[#050505] hover:bg-neutral-200 font-semibold whitespace-nowrap"
              >
                <Mic className="mr-1.5 h-3.5 w-3.5" />
                Voice Command
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void transmitDirective(
                    "Run full fleet & carrier diagnostics now.",
                    "run_diagnostics",
                  )
                }
              >
                <Activity className="mr-1.5 h-3.5 w-3.5 text-white" />
                Run Diagnostics
              </Button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void transmitDirective(directive);
              }}
              className="flex gap-2 pt-1"
            >
              <Input
                value={directive}
                onChange={(e) => setDirective(e.target.value)}
                placeholder="Transmit cinema war-room command…"
                disabled={busy}
                className="h-9 bg-[#050505] border-[#222222] text-xs text-white"
              />
              <Button
                type="submit"
                size="sm"
                disabled={busy || !directive.trim()}
                className="bg-white text-[#050505] hover:bg-neutral-200"
              >
                <Send className="h-3.5 w-3.5" />
              </Button>
            </form>
          </div>
        </div>

        {/* Right Telemetry Wing */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
          <div className="rounded-2xl border border-[#222222] bg-[#0E0E10] p-5">
            <div className="font-mono text-[11px] uppercase tracking-wider text-[#A1A1AA]">
              Cleared Wallet Float
            </div>
            <div className="mt-1 font-mono text-4xl font-bold tabular-nums text-white">
              ${clearedFloat.toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </div>
            <div className="mt-1 text-xs text-[#A1A1AA]">
              Pending Cash Desk:{" "}
              {(data?.settlements ?? []).filter((s) => s.status === "pending").length} queue items
            </div>
          </div>

          <div className="rounded-2xl border border-[#222222] bg-[#0E0E10] p-5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] uppercase tracking-wider text-[#A1A1AA]">
                Lockouts &amp; DID Escalations
              </span>
              <ShieldAlert
                className={cn(
                  "h-4 w-4",
                  lockouts + flaggedDids > 0 ? "text-[#EF4444]" : "text-[#10B981]",
                )}
              />
            </div>
            <div
              className={cn(
                "mt-1 font-mono text-4xl font-bold tabular-nums",
                lockouts + flaggedDids > 0 ? "text-[#EF4444]" : "text-white",
              )}
            >
              {lockouts} / {flaggedDids}
            </div>
            <div className="mt-1 text-xs text-[#A1A1AA]">
              Transfer #11 lockouts / DID lines below 70 score
            </div>
          </div>
        </div>
      </main>

      {/* Live Rolling Telemetry Feed Footer */}
      <footer className="overflow-hidden rounded-xl border border-[#222222] bg-[#0E0E10] px-4 py-3">
        <div className="flex items-center gap-4 overflow-x-auto whitespace-nowrap font-mono text-xs text-[#A1A1AA]">
          <span className="shrink-0 font-semibold uppercase tracking-wider text-white">
            Live Sub-Agent Telemetry:
          </span>
          {(tickerItems.length > 0
            ? tickerItems
            : ["All 4 broker agencies nominal · Mon–Sat 8:00 AM–8:00 PM local compliance active."]
          ).map((entry, idx) => (
            <span key={idx} className="shrink-0">
              {entry}
              {idx < tickerItems.length - 1 ? " ·" : ""}
            </span>
          ))}
        </div>
      </footer>
    </div>
  );
}
