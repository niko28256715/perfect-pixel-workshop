import { MonthlyReportA4 } from "./MonthlyReportA4";
import {
  Activity,
  AlertTriangle,
  Bot,
  Brain,
  Check,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  Download,
  FileText,
  Flame,
  Layers,
  Lock,
  Mic,
  MicOff,
  PhoneCall,
  Play,
  Plus,
  Printer,
  Radio,
  RefreshCw,
  Search,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { brainChat, dailyLearning, voiceScript } from "@/lib/brain.functions";
import { detectOptOut } from "@/lib/compliance";
import { getObjectionHeatMap } from "@/lib/objections";
import {
  calculateFlywheelScore,
  DEFAULT_AIR_GAP,
  DEFAULT_EXECUTIVE_COMMS,
  DEFAULT_MISSION_PROMPT,
  extractMemoryFactsFromTranscript,
  triggerExecutiveBriefingSms,
  type AgentMemoryFact,
  type AgentSkill,
  type AirGapFirewallConfig,
  type CallPhase,
  type ExecutiveCommsConfig,
} from "@/lib/harness";
import { setState, stats, uid, updateAirGap, updateExecutiveComms, useStore } from "@/lib/store";
import { speak, stopSpeaking } from "@/lib/voices";
import { computeLearningTelemetry, FRICTION_POINTS_ELIMINATED } from "@/lib/m-and-a-flywheel";

export function PageHeader({
  title,
  desc,
  action,
}: {
  title: string;
  desc: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-3 border-b">
      <div className="space-y-1">
        <h2 className="text-xl font-bold tracking-tight text-foreground">{title}</h2>
        <p className="text-xs text-muted-foreground">{desc}</p>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/** Monthly Executive Telemetry & Compliance PDF Report Modal */
export function MonthlyReportModal({
  triggerLabel = "Generate & Dispatch Monthly PDF Report",
  buttonVariant = "outline",
}: {
  triggerLabel?: string;
  buttonVariant?: "outline" | "default" | "secondary";
} = {}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size="sm"
        variant={buttonVariant}
        className="gap-2 text-xs font-medium border-primary/30 hover:bg-primary/5"
        onClick={() => setOpen(true)}
      >
        <FileText className="h-3.5 w-3.5 text-primary" />
        <span>{triggerLabel}</span>
      </Button>
      {open && <MonthlyReportA4 onClose={() => setOpen(false)} />}
    </>
  );
}

/** Overview & Telemetry Panel */
export function OverviewPanel() {
  const store = useStore((s) => s);
  const k = stats(store);
  const dncCount = store.leads.filter((l) => l.status === "dnc").length;
  const activeDids = store.didPool.filter(
    (d) => d.status === "active" && d.dailyCallsCount < d.maxDailyCalls,
  ).length;

  const flywheel = useMemo(
    () =>
      calculateFlywheelScore({
        totalCalls: k.total,
        conversionRate: k.conversion,
        targetConversionRate: k.target,
        approvedPlaybooks: store.knowledge.length,
        memoryFactsCount: store.harness?.memory?.length ?? 0,
        activeSkillsCount: store.harness?.skills?.filter((s) => s.enabled).length ?? 0,
      }),
    [k, store.knowledge.length, store.harness],
  );

  return (
    <div className="space-y-6">
      {/* Dossier & PDF Action Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-4 rounded-xl border bg-card/60 backdrop-blur-sm shadow-sm">
        <div>
          <div className="font-semibold text-sm text-foreground flex items-center gap-2">
            <span>Executive Performance &amp; Telemetry Dossier</span>
            <Badge variant="outline" className="text-[10px] text-primary border-primary/30">
              Wall Street Standard
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Niko-monitored metrics across 100 DID lines, TCPA litigation firewall, and conversion
            velocity.
          </p>
        </div>
        <MonthlyReportModal />
      </div>
      {/* KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-medium uppercase tracking-wider">Total Calls Placed</span>
            <PhoneCall className="h-4 w-4 text-primary" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-foreground">{k.total}</div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {k.answerRate.toFixed(0)}% answer rate across all queues
          </p>
        </div>

        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-medium uppercase tracking-wider">Conversion Rate</span>
            <Activity className="h-4 w-4 text-white" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tabular-nums text-foreground">
              {k.conversion.toFixed(1)}%
            </span>
            <span className="text-xs font-medium text-muted-foreground">
              / {k.target.toFixed(1)}% target
            </span>
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {k.closed} closed rate audits from {k.total} connects
          </p>
        </div>

        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-medium uppercase tracking-wider">Flywheel Velocity</span>
            <Flame className="h-4 w-4 text-white" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tabular-nums text-foreground">
              {flywheel.score}
            </span>
            <span className="text-xs font-medium text-[#A1A1AA]">
              / 100 ({flywheel.velocityLabel})
            </span>
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Compounds from {store.knowledge.length} approved playbooks
          </p>
        </div>

        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-medium uppercase tracking-wider">
              Litigation Firewall
            </span>
            <ShieldCheck className="h-4 w-4 text-[#10B981]" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-foreground">
            {dncCount}{" "}
            <span className="text-sm font-normal text-muted-foreground">DNC Blocked</span>
          </div>
          <p className="mt-1 text-[11px] text-[#A1A1AA] font-medium">
            100% verbal opt-out compliance enforced
          </p>
        </div>
      </div>

      {/* 13-Hour US Timezone Wave Progression */}
      <div className="rounded-xl border bg-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-primary" />
            <h3 className="font-semibold text-sm">
              US Wave-Dialing Rolling Window (13-Hour Safe Harbor)
            </h3>
          </div>
          <Badge variant="outline" className="text-xs font-mono">
            08:00 AM-08:00 PM prospect local time | Sunday rest day
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground">
          Autonomous calls systematically roll across timezones to guarantee TCPA compliance and hit
          peak golden windows (8:45-10:15 AM &amp; 4:15-6:30 PM local recipient time).
        </p>

        <div className="grid gap-3 sm:grid-cols-4 pt-2">
          {[
            {
              zone: "Eastern (ET)",
              states: "FL, NY, GA, NC, PA, OH",
              status: "Active (Golden Peak)",
            },
            { zone: "Central (CT)", states: "TX, IL, MO, MN, TN, WI", status: "Active (Standard)" },
            {
              zone: "Mountain (MT)",
              states: "CO, AZ, UT, NM, ID, WY",
              status: "Active (Standard)",
            },
            { zone: "Pacific (PT)", states: "CA, WA, OR, NV", status: "Active (Golden Peak)" },
          ].map((z) => (
            <div key={z.zone} className="rounded-lg border bg-muted/20 p-3 space-y-1">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span>{z.zone}</span>
                <span className="size-2 rounded-full bg-[#10B981] animate-pulse" />
              </div>
              <p className="text-[11px] text-muted-foreground truncate">{z.states}</p>
              <p className="text-[10px] font-medium text-[#10B981] pt-1">
                {z.status}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** 4-Stage Flywheel Summary Card with Velocity Score */
export function FlywheelSummary() {
  const store = useStore((s) => s);
  const k = stats(store);
  const pendingCount = store.proposals.filter((p) => p.status === "pending").length;
  const approvedCount = store.proposals.filter((p) => p.status === "approved").length;
  const [runningCritic, setRunningCritic] = useState(false);

  const flywheel = useMemo(
    () =>
      calculateFlywheelScore({
        totalCalls: k.total,
        conversionRate: k.conversion,
        targetConversionRate: k.target,
        approvedPlaybooks: store.knowledge.length,
        memoryFactsCount: store.harness?.memory?.length ?? 0,
        activeSkillsCount: store.harness?.skills?.filter((s) => s.enabled).length ?? 0,
      }),
    [k, store.knowledge.length, store.harness],
  );

  const runFlywheelOptimization = async () => {
    setRunningCritic(true);
    try {
      const recentCalls = [...store.calls]
        .sort((left, right) => new Date(right.at).getTime() - new Date(left.at).getTime())
        .slice(0, 15);
      const callSummaries = recentCalls.map(
        (call) =>
          `${call.outcome}${call.objectionCategory ? ` (${call.objectionCategory})` : ""}: ${call.rejectionReason || call.summary}`,
      );
      const heatmap = getObjectionHeatMap(store.calls, store.knowledge);
      const res = await dailyLearning({
        data: {
          calls:
            callSummaries.length > 0
              ? callSummaries
              : ["interested: rate audit comparison link requested."],
          knowledge: store.knowledge,
          heatmap: heatmap.map(({ label, count }) => ({ label, count })),
        },
      });

      if (res.proposals && res.proposals.length > 0) {
        const newProps = res.proposals.map((p) => ({
          id: uid(),
          title: p.title,
          detail: p.detail,
          status: "pending" as const,
          at: new Date().toISOString(),
        }));
        setState((s) => ({
          ...s,
          proposals: [...newProps, ...s.proposals],
        }));
        toast.success(
          `Flywheel Critic synthesized ${res.proposals.length} new counter-play proposals.`,
        );
      } else {
        toast.info("Flywheel Critic reviewed calling logs: current playbooks remain optimal.");
      }
    } catch (e) {
      toast.error(`Critic optimization error: ${(e as Error).message}`);
    } finally {
      setRunningCritic(false);
    }
  };

  return (
    <div className="rounded-xl border bg-card p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-2">
          <RefreshCw className="h-5 w-5 text-primary" />
          <div>
            <h3 className="font-semibold text-sm">
              Autonomous Calling Flywheel &amp; Self-Learning Engine
            </h3>
            <p className="text-xs text-muted-foreground">
              Velocity Score:{" "}
              <span className="font-bold text-foreground">{flywheel.score}/100</span> (
              {flywheel.velocityLabel})
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={runningCritic}
            onClick={runFlywheelOptimization}
            className="text-xs h-8"
          >
            <Sparkles className="mr-1.5 h-3.5 w-3.5 text-primary" />
            {runningCritic ? "Auditing Pipeline..." : "Run Critic Cycle"}
          </Button>
          <Badge variant="outline" className="text-xs">
            {pendingCount} Pending Critic Approvals
          </Badge>
          <Badge className="bg-[#161618] text-white border border-[#222222] text-xs">
            {approvedCount} Promoted to Core
          </Badge>
        </div>
      </div>

      {/* Flywheel Component Gauges */}
      <div className="grid gap-2 sm:grid-cols-5 pt-1">
        {flywheel.components.map((comp) => {
          const pct = Math.round((comp.score / comp.max) * 100);
          return (
            <div key={comp.name} className="rounded-lg border bg-muted/20 p-2.5 space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium truncate text-muted-foreground">{comp.name}</span>
                <span className="font-mono font-semibold text-foreground">
                  {comp.score}/{comp.max}
                </span>
              </div>
              <div className="w-full bg-muted rounded-full h-1.5 overflow-hidden">
                <div
                  className="bg-primary h-full transition-all duration-500"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* 4-Stage Flywheel Flow */}
      <div className="grid gap-3 sm:grid-cols-4 pt-1">
        <div className="rounded-lg border bg-muted/20 p-3 space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="flex size-5 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">
              1
            </span>
            <span className="text-xs font-semibold">Micro-Commitment</span>
          </div>
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            Fast, punchy rate audit hook (&lt;15 words, &lt;50ms response). Confirms beneficiary
            &amp; DIME target, never price upfront.
          </p>
        </div>

        <div className="rounded-lg border bg-muted/20 p-3 space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="flex size-5 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">
              2
            </span>
            <span className="text-xs font-semibold">Mood &amp; Intent Scoring</span>
          </div>
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            Lightweight transformer scores every prospect utterance for frustration, confidence, and
            buying intent.
          </p>
        </div>

        <div className="rounded-lg border bg-muted/20 p-3 space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="flex size-5 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">
              3
            </span>
            <span className="text-xs font-semibold">Automated Critic</span>
          </div>
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            Post-call evaluator audits objections against the {store.targetConversionRate}% baseline
            and drafts winning counter-moves.
          </p>
        </div>

        <div className="rounded-lg border bg-muted/20 p-3 space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="flex size-5 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">
              4
            </span>
            <span className="text-xs font-semibold">Human-In-The-Loop</span>
          </div>
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            Admin approves winning rebuttals with 1 click, instantly promoting them into live Ava,
            James, and Sophia voice prompts.
          </p>
        </div>
      </div>
    </div>
  );
}

type NikoRecognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  onresult:
    | ((event: {
        resultIndex: number;
        results: ArrayLike<ArrayLike<{ transcript: string }>>;
      }) => void)
    | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
};

/** Urgent admin alerts stay in-app; no outbound customer call is initiated here. */
export function NikoUrgentCallMonitor() {
  const store = useStore((state) => state);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [callActive, setCallActive] = useState(false);
  const [listening, setListening] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [directive, setDirective] = useState("");
  const [dismissedEvent, setDismissedEvent] = useState("");
  const recognitionRef = useRef<NikoRecognition | null>(null);
  const startRecognitionRef = useRef<() => void>(() => {});
  const audioContextRef = useRef<AudioContext | null>(null);

  const urgentEvent = useMemo(() => {
    const lowReputationLine = store.didPool.find(
      (line) => typeof line.reputation === "number" && line.reputation < 70,
    );
    if (lowReputationLine) {
      return {
        key: `reputation-${lowReputationLine.id}-${lowReputationLine.reputation}`,
        reason: `Carrier reputation for line ${lowReputationLine.areaCode} is ${lowReputationLine.reputation}, below the 70-point safety threshold.`,
      };
    }

    const oneDayAgo = Date.now() - 24 * 60 * 60 * 1000;
    const recentOptOuts = new Set(
      store.calls
        .filter(
          (call) =>
            new Date(call.at).getTime() >= oneDayAgo && detectOptOut(call.transcript) !== null,
        )
        .map((call) => call.leadId),
    );
    if (recentOptOuts.size >= 3) {
      return {
        key: `dnc-spike-${[...recentOptOuts].sort().join("-")}`,
        reason: `${recentOptOuts.size} distinct verbal opt-outs were detected in the last 24 hours. DNC suppression remains active.`,
      };
    }

    const vipTransfer = store.calls.find(
      (call) =>
        new Date(call.at).getTime() >= oneDayAgo &&
        call.outcome === "interested" &&
        /\b(vip|warm transfer|qualified transfer)\b/i.test(`${call.summary} ${call.transcript}`),
    );
    if (vipTransfer) {
      return {
        key: `vip-transfer-${vipTransfer.id}`,
        reason: `A high-intent VIP transfer was recorded for ${vipTransfer.name}.`,
      };
    }
    return null;
  }, [store.calls, store.didPool]);

  useEffect(() => {
    const browser = window as Window & {
      SpeechRecognition?: new () => NikoRecognition;
      webkitSpeechRecognition?: new () => NikoRecognition;
    };
    setSpeechSupported(Boolean(browser.SpeechRecognition || browser.webkitSpeechRecognition));
  }, []);

  useEffect(() => {
    if (!urgentEvent || urgentEvent.key === dismissedEvent) return;
    setDialogOpen(true);
  }, [urgentEvent, dismissedEvent]);

  useEffect(() => {
    if (!dialogOpen || typeof window.AudioContext === "undefined") return;
    const context = new window.AudioContext();
    audioContextRef.current = context;
    const ring = () => {
      if (context.state !== "running") return;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.12, context.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.32);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + 0.34);
    };
    const timer = window.setInterval(ring, 1200);
    void context
      .resume()
      .then(ring)
      .catch((error: unknown) => {
        console.error("Unable to start urgent-call ringtone:", error);
      });
    return () => {
      window.clearInterval(timer);
      audioContextRef.current = null;
      void context.close();
    };
  }, [dialogOpen]);

  useEffect(
    () => () => {
      recognitionRef.current?.stop();
      stopSpeaking();
    },
    [],
  );

  const executeDirective = (text: string) => {
    const results: string[] = [];
    const quarantineMatch = text.match(
      /(?:^|\b(?:please|and|then)\s+)quarantine\s+(?:did\s+)?line\s+(\d{3,10})\b/i,
    );
    if (quarantineMatch?.[1]) {
      const target = quarantineMatch[1];
      const matchingLines = store.didPool.filter(
        (line) => line.areaCode === target || line.number.replace(/\D/g, "").endsWith(target),
      );
      if (matchingLines.length) {
        const ids = new Set(matchingLines.map((line) => line.id));
        setState((state) => ({
          ...state,
          didPool: state.didPool.map((line) =>
            ids.has(line.id) ? { ...line, status: "cooldown" } : line,
          ),
        }));
        results.push(`Quarantined ${matchingLines.length} DID line(s) matching ${target}.`);
      } else {
        results.push(`No DID line matching ${target} was found; no line was changed.`);
      }
    }

    const regionMatch = text.match(
      /(?:^|\b(?:please|and|then)\s+)switch\s+to\s+(Dallas|Austin|Chicago|New York|Los Angeles)\b/i,
    );
    if (regionMatch?.[1]) {
      const office = regionMatch[1].trim().replace(/\s+/g, " ");
      setState((state) => ({
        ...state,
        harness: {
          ...(state.harness ?? {
            missionPrompt: DEFAULT_MISSION_PROMPT,
            model: "qwen/qwen3.8-27b",
            activePhase: "audit" as const,
            targetMaxWords: 15,
            memory: [],
            skills: [],
          }),
          activeOffice: office,
        },
      }));
      results.push(`Set the active admin operations office to ${office}.`);
    }
    return results;
  };

  const sendDirective = async (input: string) => {
    const message = input.trim();
    if (!message) return;
    setDirective("");
    setListening(false);
    const executionResults = executeDirective(message);
    const timestamp = new Date().toISOString();
    setState((state) => ({
      ...state,
      chat: [...state.chat, { role: "user", content: message, at: timestamp }],
    }));

    try {
      const metrics = stats(store);
      const response = await brainChat({
        data: {
          knowledge: store.knowledge,
          stats: `calls=${metrics.total}, closed=${metrics.closed}, conversion=${metrics.conversion.toFixed(2)}%, DNC=${store.leads.filter((lead) => lead.status === "dnc").length}, active office=${store.harness?.activeOffice || "not set"}.`,
          history: [{ role: "user", content: message }],
        },
      });
      const reply = [...executionResults, response.reply].filter(Boolean).join("\n\n");
      setState((state) => ({
        ...state,
        chat: [...state.chat, { role: "assistant", content: reply, at: new Date().toISOString() }],
        proposals: response.proposals?.length
          ? [
              ...response.proposals.map((proposal) => ({
                id: uid(),
                title: proposal.title,
                detail: proposal.detail,
                status: "pending" as const,
                at: new Date().toISOString(),
              })),
              ...state.proposals,
            ]
          : state.proposals,
      }));
      speak("niko", reply, () => {
        if (callActive) window.setTimeout(() => startRecognitionRef.current(), 250);
      });
    } catch (error) {
      toast.error(`Niko callback failed: ${(error as Error).message}`);
    }
  };

  const startRecognition = () => {
    if (recognitionRef.current) return;
    const browser = window as Window & {
      SpeechRecognition?: new () => NikoRecognition;
      webkitSpeechRecognition?: new () => NikoRecognition;
    };
    const Recognition = browser.SpeechRecognition || browser.webkitSpeechRecognition;
    if (!Recognition) {
      toast.error("Speech recognition is not available in this browser.");
      return;
    }
    const recognition = new Recognition();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = "en-US";
    recognition.onresult = (event) => {
      const transcript = event.results[event.resultIndex]?.[0]?.transcript?.trim();
      recognitionRef.current = null;
      setListening(false);
      if (transcript) void sendDirective(transcript);
      else toast.error("No directive was recognized. Please try again.");
    };
    recognition.onerror = (event) => {
      recognitionRef.current = null;
      setListening(false);
      toast.error(`Speech recognition failed: ${event.error}`);
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      setListening(false);
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setListening(true);
    } catch (error) {
      recognitionRef.current = null;
      setListening(false);
      toast.error(`Could not start microphone input: ${(error as Error).message}`);
    }
  };
  startRecognitionRef.current = startRecognition;

  const answerCall = () => {
    setDialogOpen(false);
    setCallActive(true);
    const office = store.harness?.activeOffice || "current";
    const reason = urgentEvent?.reason ?? "Admin callback requested.";
    const brief = `Good morning, sir. Niko here. ${reason} The current admin operations office is ${office}. DNC suppression remains enforced. What directive would you like me to carry out?`;
    const context = audioContextRef.current;
    if (context?.state === "suspended") {
      void context.resume().catch((error: unknown) => {
        console.error("Unable to resume urgent-call ringtone audio:", error);
      });
    }
    speak("niko", brief, () => {
      if (speechSupported) startRecognitionRef.current();
    });
  };

  const endCall = () => {
    setCallActive(false);
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setListening(false);
    stopSpeaking();
  };

  return (
    <>
      {dialogOpen && (
        <div
          role="alertdialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-xs p-4 animate-in fade-in-0 duration-200"
        >
          <div className="relative w-full max-w-lg rounded-xl border-2 border-destructive bg-card p-6 shadow-xl sm:rounded-2xl space-y-4">
            <div className="space-y-2">
              <h3 className="text-lg font-semibold leading-none tracking-tight text-destructive">
                Incoming Urgent Call from Niko (Chief of Staff)
              </h3>
              <p className="text-sm text-muted-foreground">
                {urgentEvent?.reason ?? "An admin callback was requested."}
              </p>
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2 gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  setDialogOpen(false);
                  if (urgentEvent) setDismissedEvent(urgentEvent.key);
                }}
              >
                Dismiss
              </Button>
              <Button variant="destructive" onClick={answerCall}>
                Answer Call
              </Button>
              <Button onClick={answerCall}>Call Back Niko VIP Line</Button>
            </div>
          </div>
        </div>
      )}
      {callActive && (
        <div className="rounded-xl border border-primary bg-primary/5 p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="font-semibold">Niko VIP callback active</p>
              <p className="text-xs text-muted-foreground">
                Office: {store.harness?.activeOffice || "not set"} |{" "}
                {listening ? "Listening for your directive" : "Voice session ready"}
              </p>
              <p className="text-xs text-muted-foreground">
                In-app browser voice session; no carrier/SIP call is placed.
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={endCall}>
              End Call
            </Button>
          </div>
          <div className="flex gap-2">
            <Textarea
              value={directive}
              onChange={(event) => setDirective(event.target.value)}
              placeholder='Try: "Quarantine line 312 and switch to Dallas"'
              rows={2}
            />
            <div className="flex flex-col gap-2">
              <Button
                size="icon"
                variant="outline"
                aria-label={listening ? "Stop listening" : "Speak a directive"}
                disabled={!speechSupported}
                onClick={() => {
                  if (listening) {
                    recognitionRef.current?.stop();
                    recognitionRef.current = null;
                    setListening(false);
                  } else {
                    startRecognition();
                  }
                }}
              >
                {listening ? <MicOff /> : <Mic />}
              </Button>
              <Button
                size="icon"
                aria-label="Send directive"
                disabled={!directive.trim()}
                onClick={() => void sendDirective(directive)}
              >
                <Send />
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** Autonomous Brain & Mission Harness Panel */
export function BrainHarnessPanel() {
  const store = useStore((s) => s);
  const harness = store.harness;
  const [prompt, setPrompt] = useState(harness?.missionPrompt || DEFAULT_MISSION_PROMPT);
  const [activePhase, setActivePhase] = useState<CallPhase>(harness?.activePhase || "audit");

  const [testObjection, setTestObjection] = useState("I already have State Farm, I'm good.");
  const [testResponse, setTestResponse] = useState("");
  const [testingReflex, setTestingReflex] = useState(false);
  const [testLatency, setTestLatency] = useState<number | null>(null);

  // Teach brain state
  const [newRule, setNewRule] = useState("");

  // Executive VIP Comms State
  const executiveComms = harness?.executiveComms || DEFAULT_EXECUTIVE_COMMS;
  const [adminPhone, setAdminPhone] = useState(executiveComms.adminPhone || "+1 (555) 019-2834");
  const [agentPrivateNumber, setAgentPrivateNumber] = useState(
    executiveComms.agentPrivateNumber || "+1 (800) 980-NIKO",
  );
  const [autoCallAdminEnabled, setAutoCallAdminEnabled] = useState(
    executiveComms.autoCallAdminEnabled ?? false,
  );
  const [voicePersona, setVoicePersona] = useState<"jarvis" | "niko">(
    executiveComms.voicePersona === "jarvis" ? "jarvis" : "niko",
  );
  const [briefingHour, setBriefingHour] = useState(executiveComms.dailyBriefingHour || "08:30");
  const [isBriefingPlaying, setIsBriefingPlaying] = useState(false);

  const saveExecutiveComms = () => {
    updateExecutiveComms({
      adminPhone: adminPhone.trim(),
      agentPrivateNumber: agentPrivateNumber.trim(),
      autoCallAdminEnabled,
      voicePersona,
      dailyBriefingHour: briefingHour,
    });
    toast.success("Executive VIP Comms configuration saved.");
  };

  const testExecutiveBriefing = () => {
    stopSpeaking();
    setIsBriefingPlaying(true);
    const briefingText =
      "Good morning, sir. Niko online. The 100-line pool is primed for the Eastern wave. All systems operating within Wall Street precision parameters. Ready for your directive.";
    speak("niko", briefingText, () => {
      setIsBriefingPlaying(false);
    });
    toast.info("Triggered executive briefing test with Niko voice.");
  };

  const savePrompt = () => {
    setState((s) => ({
      ...s,
      harness: {
        ...(s.harness || {
          model: "qwen/qwen3.8-27b",
          memory: [],
          skills: [],
          targetMaxWords: 15,
        }),
        missionPrompt: prompt.trim(),
        activePhase,
      },
    }));
    toast.success("Autonomous Brain mission prompt saved.");
  };

  const resetPrompt = () => {
    setPrompt(DEFAULT_MISSION_PROMPT);
    setState((s) => ({
      ...s,
      harness: {
        ...(s.harness || {
          model: "qwen/qwen3.8-27b",
          memory: [],
          skills: [],
          targetMaxWords: 15,
        }),
        missionPrompt: DEFAULT_MISSION_PROMPT,
        activePhase: "audit",
      },
    }));
    toast.info("Mission prompt reset to standard closer formula.");
  };

  const testReflex = async () => {
    if (!testObjection.trim()) return;
    setTestingReflex(true);
    const start = performance.now();
    try {
      const res = await voiceScript({
        data: {
          voice: "ava",
          knowledge: store.knowledge,
          prompt: `Prospect says: "${testObjection.trim()}". Respond using Ava's 1-second conversational bridge and micro-commitment question under 15 words.`,
        },
      });
      const end = performance.now();
      const extractedText =
        typeof res === "string"
          ? res
          : typeof res?.text === "string"
            ? res.text
            : res && typeof (res as unknown as { message?: string })?.message === "string"
              ? (res as unknown as { message: string }).message
              : res
                ? JSON.stringify(res)
                : "";
      setTestResponse(extractedText);
      setTestLatency(Math.round(end - start));
    } catch (e) {
      toast.error(`Reflex test failed: ${(e as Error).message}`);
    } finally {
      setTestingReflex(false);
    }
  };

  const teachBrainRule = () => {
    if (!newRule.trim()) return;
    setState((s) => ({
      ...s,
      knowledge: [newRule.trim(), ...s.knowledge],
    }));
    setNewRule("");
    toast.success("New rule taught to Brain & promoted into approved playbook knowledge.");
  };

  const safeTestResponse =
    typeof testResponse === "string"
      ? testResponse
      : typeof (testResponse as unknown as { text?: unknown })?.text === "string"
        ? (testResponse as unknown as { text: string }).text
        : testResponse
          ? String(testResponse)
          : "";
  const testWordsCount = safeTestResponse.trim() ? safeTestResponse.trim().split(/\s+/).length : 0;

  return (
    <div className="space-y-6">
      {/* Gateway status */}
      <div className="rounded-xl border bg-card p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shadow-sm">
        <div className="flex items-center gap-3">
          <Brain className="h-5 w-5 text-primary shrink-0" />
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Active Autonomous Brain Engine
            </div>
            <div className="font-semibold text-sm text-foreground flex items-center gap-2 mt-0.5">
              <span>Lovable AI Gateway | server managed</span>
              <span className="size-2 rounded-full bg-[#10B981] animate-pulse" />
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="rounded-full border border-border px-3 py-1 text-[10px] text-muted-foreground">
            No personal API key required
          </span>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* State Machine Transition Inspector */}
        <div className="rounded-xl border bg-card p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-primary" />
            <h3 className="font-semibold text-sm">Call State Transition Logic</h3>
          </div>
          <p className="text-xs text-muted-foreground">
            The autonomous engine executes a 4-phase micro-commitment loop:
          </p>

          <div className="space-y-2 pt-1 text-xs">
            {[
              {
                id: "hook",
                label: "Phase 1: 30s Life Rate Audit Hook",
                desc: "Intro hook (<15 words). Verify target death benefit & beneficiary.",
              },
              {
                id: "audit",
                label: "Phase 2: Underwriting & Health Tier Audit",
                desc: "Term length, tobacco status, and existing carrier comparison.",
              },
              {
                id: "counter",
                label: "Phase 3: NAIC 570/613 Objection Bridge",
                desc: "1-second conversational bridge + non-forfeiture contrast.",
              },
              {
                id: "close",
                label: "Phase 4: Permission Handoff & Dispatch",
                desc: "Ask permission to text side-by-side life policy review link.",
              },
              {
                id: "dnc",
                label: "Emergency: TCPA & NAIC Opt-Out Gate",
                desc: "Instant cessation on verbal stop. Permanent DNC blacklist.",
              },
            ].map((phase) => (
              <button
                key={phase.id}
                type="button"
                onClick={() => setActivePhase(phase.id as CallPhase)}
                className={`w-full rounded-lg border p-2.5 text-left transition-all ${
                  activePhase === phase.id
                    ? "border-primary bg-primary/10 shadow-sm"
                    : "hover:bg-muted/50 text-muted-foreground"
                }`}
              >
                <div className="font-medium text-foreground">{phase.label}</div>
                <div className="text-[11px] text-muted-foreground mt-0.5">{phase.desc}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Mission Prompt Editor */}
        <div className="lg:col-span-2 rounded-xl border bg-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-primary" />
              <h3 className="font-semibold text-sm">Agent Mission &amp; Anti-Fluff Directive</h3>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="text-xs font-mono">
                Model: Lovable AI Gateway
              </Badge>
              <Badge variant="outline" className="text-xs text-[#A1A1AA]">
                &lt;15 Words Per Turn
              </Badge>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Directives injected into the top-level system context before every agent turn. Controls
            punchiness, tone, and compliance boundaries.
          </p>

          <Textarea
            rows={8}
            className="font-mono text-xs leading-relaxed"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />

          <div className="flex items-center justify-between pt-1">
            <Button size="sm" variant="ghost" onClick={resetPrompt}>
              Reset to Formula Defaults
            </Button>
            <Button size="sm" onClick={savePrompt}>
              Save Mission Directives
            </Button>
          </div>
        </div>
      </div>

      {/* Autonomous Brain Learning Curve & Conversion Alpha Card */}
      {(() => {
        const telemetry = computeLearningTelemetry();
        return (
          <div className="rounded-xl border bg-gradient-to-br from-card via-card to-primary/5 p-5 space-y-4 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b pb-3">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-lg bg-[#161618] text-white border border-[#222222]">
                  <Brain className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-semibold text-sm text-foreground">
                      Autonomous Brain Learning Curve &amp; Conversion Progression
                    </h3>
                    <Badge className="bg-[#161618] text-white border border-[#222222] text-[10px]">
                      +{telemetry.conversionDeltaPct}% Alpha Lift
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Continuous feedback telemetry from live customer objections, speech cadences,
                    and underwriting handoffs.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="font-mono text-xs">
                  Index: {telemetry.learningCurveIndex} / 100
                </Badge>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border bg-background/60 p-3.5 space-y-1">
                <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
                  Day-1 Baseline Conversion
                </span>
                <div className="text-xl font-bold font-mono text-foreground">
                  {telemetry.baselineConversionPct}%
                </div>
                <p className="text-[11px] text-muted-foreground">Cold outreach script baseline</p>
              </div>
              <div className="rounded-lg border bg-background/60 p-3.5 space-y-1">
                <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
                  Current Achieved Conversion
                </span>
                <div className="text-xl font-bold font-mono text-white">
                  {telemetry.currentAchievedConversionPct}%
                </div>
                <p className="text-[11px] text-[#10B981]">
                  +{telemetry.conversionDeltaPct}% verified net lift
                </p>
              </div>
              <div className="rounded-lg border bg-background/60 p-3.5 space-y-1">
                <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
                  Target Conversion Ceiling
                </span>
                <div className="text-xl font-bold font-mono text-primary">
                  {telemetry.targetCeilingPct}%
                </div>
                <p className="text-[11px] text-muted-foreground">Theoretical optimum capacity</p>
              </div>
              <div className="rounded-lg border bg-background/60 p-3.5 space-y-1">
                <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
                  Turns &amp; Vector Tuning
                </span>
                <div className="text-xl font-bold font-mono text-foreground">
                  {telemetry.audioTurnsAnalyzed.toLocaleString()}{" "}
                  <span className="text-xs font-normal text-muted-foreground">turns</span>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {telemetry.vectorFineTuningCycles} fine-tuning cycles completed
                </p>
              </div>
            </div>

            {/* Conversion Progression Bar */}
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground font-medium">
                  Conversion Lift Progression
                </span>
                <span className="font-mono text-xs font-bold text-white">
                  {telemetry.currentAchievedConversionPct}% of {telemetry.targetCeilingPct}% Target
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-muted overflow-hidden flex">
                <div
                  className="bg-muted-foreground/30 h-full"
                  style={{
                    width: `${(telemetry.baselineConversionPct / telemetry.targetCeilingPct) * 100}%`,
                  }}
                  title={`Baseline: ${telemetry.baselineConversionPct}%`}
                />
                <div
                  className="bg-white h-full transition-all duration-500"
                  style={{
                    width: `${((telemetry.currentAchievedConversionPct - telemetry.baselineConversionPct) / telemetry.targetCeilingPct) * 100}%`,
                  }}
                  title={`Achieved Lift: +${telemetry.conversionDeltaPct}%`}
                />
              </div>
            </div>

            {/* Friction Points Eliminated */}
            <div className="space-y-2 pt-2 border-t">
              <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#10B981]" /> Key Objections &amp;
                Friction Points Resolved
              </span>
              <div className="grid gap-2 sm:grid-cols-2">
                {FRICTION_POINTS_ELIMINATED.map((fp) => (
                  <div
                    key={fp.id}
                    className="rounded-lg border bg-background/40 p-2.5 text-xs space-y-0.5"
                  >
                    <div className="font-medium text-foreground">{fp.friction}</div>
                    <div className="text-[11px] text-muted-foreground">{fp.solution}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Niko Executive VIP Direct Line Card */}
      <div className="rounded-xl border bg-card p-5 space-y-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b pb-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-primary/10 text-primary">
              <PhoneCall className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-semibold text-sm text-foreground">
                  Niko Executive VIP Direct Line
                </h3>
                <Badge variant="outline" className="text-[10px] text-primary border-primary/30">
                  Funded VIP Trunk | Air-Gapped
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Dedicated private line strictly isolated from the 100-line public insurance DID
                pool. Solely for autonomous executive briefings and priority supervisor escalations.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              className="text-xs gap-1.5"
              onClick={testExecutiveBriefing}
            >
              {isBriefingPlaying ? (
                <>
                  <VolumeX className="h-3.5 w-3.5 text-destructive" /> Stop Briefing
                </>
              ) : (
                <>
                  <Volume2 className="h-3.5 w-3.5 text-primary" /> Trigger Test Briefing
                </>
              )}
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="text-xs gap-1.5"
              onClick={() => {
                const res = triggerExecutiveBriefingSms(
                  "Eastern wave 1 completed. 182 dials, 6 qualified transfers, $1,420 premium pipeline",
                  {
                    adminPhone,
                    agentPrivateNumber,
                    autoCallAdminEnabled,
                    voicePersona,
                    dailyBriefingHour: briefingHour,
                    briefingText: executiveComms.briefingText,
                  },
                );
                toast.success(
                  `Dispatched Wall Street Briefing SMS to ${res.recipient}: "${res.message}"`,
                );
              }}
            >
              <Send className="h-3.5 w-3.5 text-primary" /> Dispatch Briefing SMS
            </Button>
            <MonthlyReportModal triggerLabel="Generate & Dispatch Monthly PDF Report" />
            <Button size="sm" onClick={saveExecutiveComms} className="text-xs">
              Save VIP Settings
            </Button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground flex items-center justify-between">
              <span>Agent Dedicated VIP Number</span>
              <span className="text-[10px] text-[#10B981] font-mono">
                Isolated
              </span>
            </label>
            <Input
              value={agentPrivateNumber}
              onChange={(e) => setAgentPrivateNumber(e.target.value)}
              placeholder="+1 (800) 980-NIKO"
              className="text-xs font-mono"
            />
            <p className="text-[11px] text-muted-foreground">
              Never used for prospect dials; exclusive to Agent-to-Admin comms.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground flex items-center justify-between">
              <span>Admin Private Mobile</span>
              <span className="text-[10px] text-muted-foreground">Recipient</span>
            </label>
            <Input
              value={adminPhone}
              onChange={(e) => setAdminPhone(e.target.value)}
              placeholder="+1 (555) 019-2834"
              className="text-xs font-mono"
            />
            <p className="text-[11px] text-muted-foreground">
              Direct endpoint for autonomous morning briefings and alerts.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">Executive Voice Persona</label>
            <select
              value={voicePersona}
              onChange={(e) => setVoicePersona(e.target.value as "niko")}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
            >
              <option value="niko">Niko (Chief of Staff | British Executive)</option>
            </select>
            <p className="text-[11px] text-muted-foreground">
              Composed British executive timbre with zero hesitation pauses.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground flex items-center justify-between">
              <span>Morning Briefing Schedule</span>
              <Clock className="h-3 w-3 text-muted-foreground" />
            </label>
            <Input
              type="text"
              value={briefingHour}
              onChange={(e) => setBriefingHour(e.target.value)}
              placeholder="08:30"
              className="text-xs font-mono"
            />
            <p className="text-[11px] text-muted-foreground">
              Daily time (EST) for morning audio telemetry dispatch.
            </p>
          </div>
        </div>

        {/* Autonomous Outbound Call Clearance */}
        <div className="rounded-lg border bg-muted/20 p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-xs font-semibold text-foreground flex items-center gap-2">
              <span>Autonomous Direct Calling Clearance</span>
              <Badge variant={autoCallAdminEnabled ? "default" : "outline"} className="text-[10px]">
                {autoCallAdminEnabled ? "Direct Audio Ring Enabled" : "Staged SMS Briefings Only"}
              </Badge>
            </div>
            <p className="text-[11px] text-muted-foreground">
              {autoCallAdminEnabled
                ? "Autonomous voice calls authorized: Agent is cleared to place direct voice phone calls to your mobile for morning briefings & critical compliance alerts."
                : "Safe mode: Agent stages briefing via SMS / dashboard request and requires manual confirmation before ringing admin mobile."}
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant={autoCallAdminEnabled ? "default" : "outline"}
            className="text-xs shrink-0"
            onClick={() => {
              const next = !autoCallAdminEnabled;
              setAutoCallAdminEnabled(next);
              updateExecutiveComms({ autoCallAdminEnabled: next });
              toast.info(
                next
                  ? "Autonomous direct calling cleared for Admin VIP Line."
                  : "VIP Line switched to safe staged SMS mode.",
              );
            }}
          >
            {autoCallAdminEnabled ? "Authorized (Click to Restrict)" : "Authorize Direct Calls"}
          </Button>
        </div>
      </div>

      {/* Interactive Brain Reflex Sandbox & Rule Teacher */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Sandbox */}
        <div className="rounded-xl border bg-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" />
              <h3 className="font-semibold text-sm">Live Brain Reflex Tester (Ava Persona)</h3>
            </div>
            {testLatency !== null && (
              <Badge
                variant="outline"
                className="text-[10px] font-mono text-[#10B981]"
              >
                {testLatency}ms latency
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Test how the AI brain responds to customer objections under strict Ava closer rules.
          </p>

          <div className="space-y-2">
            <Input
              value={testObjection}
              onChange={(e) => setTestObjection(e.target.value)}
              placeholder="Enter customer objection..."
              className="text-xs"
            />
            <div className="flex flex-wrap gap-1.5 pt-1">
              {[
                "I already have State Farm",
                "Can I reactivate my old Niko policy?",
                "Insurance is too expensive everywhere",
                "Just email me a quote",
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setTestObjection(preset)}
                  className="rounded bg-muted/60 px-2 py-0.5 text-[10px] text-muted-foreground hover:text-foreground"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-2">
            <Button size="sm" onClick={testReflex} disabled={testingReflex}>
              <Play className="mr-1.5 h-3.5 w-3.5" />
              {testingReflex ? "Simulating Reflex..." : "Test Brain Response"}
            </Button>
          </div>

          {safeTestResponse && (
            <div className="rounded-lg border bg-muted/20 p-3 space-y-2 mt-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-foreground">Generated Closer Turn:</span>
                <span
                  className={`font-mono text-[11px] font-bold ${
                    testWordsCount <= 15
                      ? "text-[#10B981]"
                      : "text-[#EF4444]"
                  }`}
                >
                  {testWordsCount} words {testWordsCount <= 15 ? "(Compliant)" : "(Over 15 words)"}
                </span>
              </div>
              <p className="text-xs text-foreground font-medium italic">"{safeTestResponse}"</p>
              <div className="pt-1 flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  onClick={() => {
                    stopSpeaking();
                    speak("ava", safeTestResponse);
                  }}
                >
                  <Volume2 className="mr-1 h-3 w-3" /> Speak via Ava
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Teach Brain */}
        <div className="rounded-xl border bg-card p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-primary" />
            <h3 className="font-semibold text-sm">Teach Brain / Niko Agent</h3>
          </div>
          <p className="text-xs text-muted-foreground">
            Admin directives submitted here are digested by Niko Agent and automatically compiled
            into the Master Brain prompt, updating Ava, James, and Sophia in real time.
          </p>

          <Textarea
            rows={4}
            value={newRule}
            onChange={(e) => setNewRule(e.target.value)}
            placeholder="e.g. When prospect mentions policy lapse, offer $50 returning customer voucher + waive reinstatement fee."
            className="text-xs leading-relaxed"
          />

          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] text-muted-foreground">
              {store.knowledge.length} active playbooks loaded
            </span>
            <Button size="sm" onClick={teachBrainRule}>
              Teach Brain Rule
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Long-Term Memory Graph Panel (Honcho-Style) */
export function MemoryPanel() {
  const store = useStore((s) => s);
  const memoryList = store.harness?.memory || [];
  const [filter, setFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [newLead, setNewLead] = useState("");
  const [newFact, setNewFact] = useState("");
  const [newCategory, setNewCategory] = useState<AgentMemoryFact["category"]>("carrier");

  const filtered = memoryList.filter((m) => {
    const matchesCategory = filter === "all" || m.category === filter;
    const matchesSearch =
      !search.trim() ||
      m.prospectName.toLowerCase().includes(search.toLowerCase()) ||
      m.fact.toLowerCase().includes(search.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  const addFact = () => {
    if (!newLead.trim() || !newFact.trim()) {
      toast.error("Prospect name and extracted fact are required.");
      return;
    }
    const newEntry: AgentMemoryFact = {
      id: `mem-${Date.now()}`,
      leadId: `lead-${Date.now()}`,
      prospectName: newLead.trim(),
      fact: newFact.trim(),
      category: newCategory,
      confidence: 95,
      extractedAt: new Date().toISOString(),
    };
    setState((s) => ({
      ...s,
      harness: {
        ...(s.harness || {
          missionPrompt: DEFAULT_MISSION_PROMPT,
          model: "qwen/qwen3.8-27b",
          activePhase: "audit",
          targetMaxWords: 15,
          skills: [],
        }),
        memory: [newEntry, ...(s.harness?.memory || [])],
      },
    }));
    setNewLead("");
    setNewFact("");
    toast.success(`Fact saved to ${newEntry.prospectName}'s long-term memory graph.`);
  };

  const removeFact = (id: string) => {
    setState((s) => ({
      ...s,
      harness: {
        ...(s.harness || {
          missionPrompt: DEFAULT_MISSION_PROMPT,
          model: "qwen/qwen3.8-27b",
          activePhase: "audit",
          targetMaxWords: 15,
          skills: [],
        }),
        memory: (s.harness?.memory || []).filter((m) => m.id !== id),
      },
    }));
    toast.info("Fact removed from graph.");
  };

  const autoExtractAllFromCalls = () => {
    let extractedCount = 0;
    const currentMem = store.harness?.memory || [];
    const newFacts: AgentMemoryFact[] = [];

    for (const call of store.calls) {
      if (call.transcript) {
        const found = extractMemoryFactsFromTranscript(call.name, call.transcript, call.leadId);
        for (const f of found) {
          if (
            !currentMem.some((cm) => cm.fact.toLowerCase() === f.fact.toLowerCase()) &&
            !newFacts.some((nf) => nf.fact.toLowerCase() === f.fact.toLowerCase())
          ) {
            newFacts.push(f);
            extractedCount++;
          }
        }
      }
    }

    if (extractedCount > 0) {
      setState((s) => ({
        ...s,
        harness: {
          ...(s.harness || {
            missionPrompt: DEFAULT_MISSION_PROMPT,
            model: "qwen/qwen3.8-27b",
            activePhase: "audit",
            targetMaxWords: 15,
            skills: [],
          }),
          memory: [...newFacts, ...currentMem],
        },
      }));
      toast.success(
        `Honcho Memory Engine extracted ${extractedCount} new prospect facts from call logs!`,
      );
    } else {
      toast.info("No new facts found in existing call records.");
    }
  };

  const exportMemoryJson = () => {
    const dataStr =
      "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(memoryList, null, 2));
    const downloadAnchor = document.createElement("a");
    downloadAnchor.setAttribute("href", dataStr);
    downloadAnchor.setAttribute(
      "download",
      `honcho-memory-graph-${new Date().toISOString().slice(0, 10)}.json`,
    );
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    toast.success("Memory graph exported as JSON.");
  };

  return (
    <div className="space-y-6">
      {/* Category Pills & Action Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {["all", "financial", "coverage", "carrier", "beneficiary", "demeanor"].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilter(cat)}
              className={`rounded-full px-3 py-1 text-xs font-medium capitalize transition-colors ${
                filter === cat
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted/50 text-muted-foreground hover:bg-muted"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={autoExtractAllFromCalls}
            className="h-8 text-xs"
          >
            <Sparkles className="mr-1.5 h-3.5 w-3.5 text-primary" /> Auto-Extract from Calls
          </Button>
          <Button size="sm" variant="ghost" onClick={exportMemoryJson} className="h-8 text-xs">
            <Download className="mr-1.5 h-3.5 w-3.5" /> Export JSON
          </Button>
        </div>
      </div>

      {/* Search Input */}
      <div className="relative">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Search memory facts by prospect or keyword..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9 text-xs"
        />
      </div>

      {/* Memory Facts Table */}
      <div className="rounded-xl border bg-card overflow-hidden">
        <table className="w-full text-xs">
          <thead className="bg-muted/40 text-left font-medium text-muted-foreground">
            <tr>
              <th className="py-2.5 px-3">Prospect</th>
              <th className="px-2">Category</th>
              <th className="px-2">Extracted Fact</th>
              <th className="px-2">Confidence</th>
              <th className="px-2 text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-muted-foreground">
                  No memory facts in this category.
                </td>
              </tr>
            ) : (
              filtered.map((item) => (
                <tr key={item.id} className="border-t">
                  <td className="py-2.5 px-3 font-semibold text-foreground whitespace-nowrap">
                    {item.prospectName}
                  </td>
                  <td className="px-2">
                    <Badge variant="outline" className="capitalize text-[10px]">
                      {item.category}
                    </Badge>
                  </td>
                  <td className="px-2 max-w-md">
                    <p className="text-foreground leading-relaxed">{item.fact}</p>
                    {item.sourceUtterance && (
                      <p className="text-[10px] text-muted-foreground italic mt-0.5">
                        "{item.sourceUtterance}"
                      </p>
                    )}
                  </td>
                  <td className="px-2 font-mono tabular-nums text-white">
                    {item.confidence}%
                  </td>
                  <td className="px-2 text-right">
                    <button
                      type="button"
                      onClick={() => removeFact(item.id)}
                      className="text-muted-foreground hover:text-destructive text-xs"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Add Memory Fact Card */}
      <div className="rounded-xl border bg-card p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Database className="h-4 w-4 text-primary" />
          <h4 className="text-xs font-semibold">Inject Prospect Fact to Memory Graph</h4>
        </div>
        <div className="grid gap-2 sm:grid-cols-4">
          <Input
            placeholder="Prospect Name (e.g. Jordan Smith)"
            className="text-xs"
            value={newLead}
            onChange={(e) => setNewLead(e.target.value)}
          />
          <select
            className="h-9 rounded-md border border-input bg-transparent px-2 text-xs"
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value as AgentMemoryFact["category"])}
          >
            <option value="carrier">Current Carrier</option>
            <option value="coverage_target">Coverage / DIME Target</option>
            <option value="beneficiary">Beneficiary / Family</option>
            <option value="health_tier">Health Tier / Non-Tobacco</option>
            <option value="financial">Financial / Premium</option>
            <option value="demeanor">Demeanor / Tone</option>
          </select>
          <Input
            placeholder="Fact (e.g. Needs $750k Term to cover mortgage; spouse is primary beneficiary)"
            className="sm:col-span-2 text-xs"
            value={newFact}
            onChange={(e) => setNewFact(e.target.value)}
          />
        </div>
        <div className="text-right">
          <Button size="sm" onClick={addFact}>
            <Plus className="mr-1.5 h-3.5 w-3.5" /> Add Fact
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Skills & Tool Registry Panel with Live Execution Sandbox */
export function SkillsPanel() {
  const store = useStore((s) => s);
  const skillsList = store.harness?.skills || [];

  // Interactive Sandbox state
  const [selectedSkillId, setSelectedSkillId] = useState<string>(
    skillsList[0]?.id || "rate_differential_calculator",
  );
  const [testCarrier, setTestCarrier] = useState("State Farm");
  const [testPremium, setTestPremium] = useState("240");
  const [testCoverageK, setTestCoverageK] = useState("500");
  const [sandboxResult, setSandboxResult] = useState<string | null>(null);

  const toggleSkill = (id: string) => {
    const target = skillsList.find((s) => s.id === id);
    if (target?.isLocked) {
      toast.error("This skill is locked by the Litigation Firewall and cannot be disabled.");
      return;
    }

    setState((s) => ({
      ...s,
      harness: {
        ...(s.harness || {
          missionPrompt: DEFAULT_MISSION_PROMPT,
          model: "qwen/qwen3.8-27b",
          activePhase: "audit",
          targetMaxWords: 15,
          memory: [],
        }),
        skills: (s.harness?.skills || []).map((skill) =>
          skill.id === id ? { ...skill, enabled: !skill.enabled } : skill,
        ),
      },
    }));
    toast.info("Skill activation updated.");
  };

  const runSkillExecution = () => {
    const prem = Number.parseFloat(testPremium) || 45;
    const coverageK = Number.parseInt(testCoverageK, 10) || 500;
    const deathBenefit = coverageK * 1000;

    if (selectedSkillId === "rate_differential_calculator") {
      const estimatedSavings = Math.round(prem * 0.22);
      setSandboxResult(
        `Rate Differential Calculator output: Comparing ${testCarrier} ($${prem}/mo) against Level Term 20-Year Benchmark. Potential differential: -$${estimatedSavings}/mo (~$${estimatedSavings * 12}/year) by locking in preferred non-smoker underwriting before age bracket advances.`,
      );
    } else if (selectedSkillId === "winback_resubscribe_lock") {
      setSandboxResult(
        `Win-Back Policy Review: Applied $50 warm-transfer bounty credit on first statement. Re-activation fee waived. Grandfathered rate locked for 12 months with living benefits rider.`,
      );
    } else if (
      selectedSkillId === "driveway_multicar_stacker" ||
      selectedSkillId === "dime_coverage_calculator"
    ) {
      setSandboxResult(
        `Living Benefits & Mortgage Protection Qualifier: Target death benefit verified at $${deathBenefit.toLocaleString()}. DIME debt-clearance balance verified for family security. Amortization aligned to 20-year level term.`,
      );
    } else if (
      selectedSkillId === "deductible_analyzer" ||
      selectedSkillId === "mortgage_protection_bridge"
    ) {
      setSandboxResult(
        `NAIC Term vs Whole Life Cost Benchmark: Evaluated $${deathBenefit.toLocaleString()} target. Level term delivers 8.2x higher death benefit per dollar vs permanent whole life cash value during active mortgage amortization.`,
      );
    } else if (selectedSkillId === "tcpa_optout_firewall") {
      setSandboxResult(
        `TCPA Opt-Out Firewall: Permanent blacklist enforced. Status: 0 violations. Zero bypass.`,
      );
    } else {
      setSandboxResult(
        `Skill [${selectedSkillId}] executed successfully in 18ms. Life insurance underwriting payload verified.`,
      );
    }
    toast.success("Skill simulation executed.");
  };

  return (
    <div className="space-y-6">
      {/* Interactive Tool Sandbox */}
      <div className="rounded-xl border bg-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-primary" />
            <h3 className="font-semibold text-sm">Interactive Skill Execution Sandbox</h3>
          </div>
          <Badge variant="outline" className="text-xs">
            Live Testing Environment
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground">
          Simulate how specialized agency tools compute rate differentials, living benefits
          qualification, and DIME mortgage protection in real time.
        </p>

        <div className="grid gap-3 sm:grid-cols-4 pt-1">
          <div>
            <label className="text-[11px] font-medium text-muted-foreground block mb-1">
              Select Tool
            </label>
            <select
              className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
              value={selectedSkillId}
              onChange={(e) => setSelectedSkillId(e.target.value)}
            >
              {skillsList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-[11px] font-medium text-muted-foreground block mb-1">
              Carrier
            </label>
            <Input
              value={testCarrier}
              onChange={(e) => setTestCarrier(e.target.value)}
              className="text-xs h-9"
              placeholder="e.g. Lincoln National"
            />
          </div>

          <div>
            <label className="text-[11px] font-medium text-muted-foreground block mb-1">
              Monthly Premium ($)
            </label>
            <Input
              value={testPremium}
              onChange={(e) => setTestPremium(e.target.value)}
              className="text-xs h-9"
              placeholder="45"
            />
          </div>

          <div>
            <label className="text-[11px] font-medium text-muted-foreground block mb-1">
              Coverage Needed ($k)
            </label>
            <Input
              value={testCoverageK}
              onChange={(e) => setTestCoverageK(e.target.value)}
              className="text-xs h-9"
              placeholder="500"
            />
          </div>
        </div>

        <div className="pt-2 flex items-center justify-between">
          <Button size="sm" onClick={runSkillExecution}>
            <Play className="mr-1.5 h-3.5 w-3.5" /> Execute Skill
          </Button>
          {sandboxResult && (
            <span className="text-xs text-[#10B981] font-medium">
              Simulation completed
            </span>
          )}
        </div>

        {sandboxResult && (
          <div className="rounded-lg border bg-muted/20 p-3 mt-2 text-xs text-foreground font-mono leading-relaxed">
            {sandboxResult}
          </div>
        )}
      </div>

      {/* Skills Grid */}
      <div className="grid gap-4 sm:grid-cols-2">
        {skillsList.map((skill) => (
          <div
            key={skill.id}
            className={`rounded-xl border p-4 transition-all flex flex-col justify-between ${
              skill.enabled
                ? "border-primary/40 bg-card shadow-sm"
                : "border-muted bg-muted/20 opacity-70"
            }`}
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sm text-foreground">{skill.name}</span>
                <div className="flex items-center gap-1.5">
                  {skill.isLocked && (
                    <Badge
                      variant="outline"
                      className="text-[10px] text-[#A1A1AA] border-[#222222]"
                    >
                      Litigation Guard
                    </Badge>
                  )}
                  <Badge
                    variant={skill.enabled ? "default" : "secondary"}
                    className="text-[10px] cursor-pointer"
                    onClick={() => toggleSkill(skill.id)}
                  >
                    {skill.enabled ? "Active" : "Disabled"}
                  </Badge>
                </div>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">{skill.description}</p>

              <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-muted-foreground">
                <span className="rounded bg-muted px-1.5 py-0.5 font-mono capitalize">
                  {skill.category}
                </span>
                <span className="font-mono text-[#A1A1AA]">
                  ~{skill.latencyMs}ms latency
                </span>
                <span>{skill.parameters.length} params</span>
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-border/40 flex items-center justify-between text-xs">
              <span className="text-[11px] text-muted-foreground">
                {skill.isLocked
                  ? "System locked (Cannot be disabled)"
                  : skill.enabled
                    ? "Injected into runtime context"
                    : "Excluded from prompt"}
              </span>
              {!skill.isLocked && (
                <Button
                  size="sm"
                  variant={skill.enabled ? "outline" : "default"}
                  className="h-7 text-xs"
                  onClick={() => toggleSkill(skill.id)}
                >
                  {skill.enabled ? "Disable" : "Enable"}
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** TCPA Compliance & Litigation Firewall Panel */
export function SecurityPanel() {
  const store = useStore((s) => s);
  const dncLeads = store.leads.filter((l) => l.status === "dnc");
  const [testPhrase, setTestPhrase] = useState("Please stop calling me, remove my number");
  const [testResult, setTestResult] = useState<string | null>(null);

  // Air-Gap Firewall State
  const airGap = store.harness?.airGap || DEFAULT_AIR_GAP;
  const [inboundLearning, setInboundLearning] = useState(airGap.inboundLearningEnabled ?? true);
  const [outboundLock, setOutboundLock] = useState(airGap.outboundDataLock ?? true);
  const [quarantinedCount, setQuarantinedCount] = useState(airGap.quarantinedEgressCount ?? 0);

  const saveAirGapPolicy = () => {
    updateAirGap({
      inboundLearningEnabled: inboundLearning,
      outboundDataLock: outboundLock,
      quarantinedEgressCount: quarantinedCount,
    });
    toast.success("One-Way Air-Gap Firewall policy saved.");
  };

  const simulateEgressTest = () => {
    if (outboundLock) {
      const nextCount = quarantinedCount + 1;
      setQuarantinedCount(nextCount);
      updateAirGap({ quarantinedEgressCount: nextCount });
      toast.error(
        "AIR-GAP INTERCEPT: Unauthorized outbound lead PII egress blocked and quarantined. Zero bytes transmitted.",
      );
    } else {
      toast.warning("Warning: Outbound data lock is disabled. Data egress would be permitted.");
    }
  };

  const testFirewallCatch = () => {
    const optOut = detectOptOut(testPhrase);
    if (optOut) {
      setTestResult(`MATCHED: Triggered opt-out phrase "${optOut}". Lead blocked permanently.`);
      toast.success(`Firewall verified: Caught opt-out "${optOut}"`);
    } else {
      setTestResult("NO MATCH: Phrase does not contain a verbal opt-out trigger.");
      toast.info("No opt-out detected.");
    }
  };

  return (
    <div className="space-y-6">
      {/* Firewall Status Banner */}
      <div className="rounded-xl border border-[#222222] bg-[#0E0E10] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3">
          <ShieldCheck className="h-6 w-6 text-[#10B981] shrink-0" />
          <div>
            <h3 className="font-semibold text-sm text-foreground">
              Federal Litigation Firewall: Armed &amp; Active
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Enforces 100% verbal opt-out detection in engine.ts before any call or forced test
              call can connect.
            </p>
          </div>
        </div>
        <Badge className="bg-white text-[#050505] text-xs shrink-0">Zero-Bypass Policy</Badge>
      </div>

      {/* Rules Grid */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border bg-card p-4 space-y-1.5">
          <p className="text-xs font-semibold text-muted-foreground uppercase">
            Verbal Opt-Out Catch
          </p>
          <p className="text-lg font-bold text-foreground">Instant Kill</p>
          <p className="text-[11px] text-muted-foreground">
            Matches "stop calling", "take me off", "remove my number" on customer utterances.
          </p>
        </div>

        <div className="rounded-xl border bg-card p-4 space-y-1.5">
          <p className="text-xs font-semibold text-muted-foreground uppercase">
            Safe Harbor Rate Cap
          </p>
          <p className="text-lg font-bold text-foreground">3 Calls / 24h</p>
          <p className="text-[11px] text-muted-foreground">
            Exceeding 3 attempts on a single telephone number within 24 hours is automatically
            suppressed.
          </p>
        </div>

        <div className="rounded-xl border bg-card p-4 space-y-1.5">
          <p className="text-xs font-semibold text-muted-foreground uppercase">
            DID Carrier Spam Cap
          </p>
          <p className="text-lg font-bold text-foreground">60 Calls / Day</p>
          <p className="text-[11px] text-muted-foreground">
            Lines automatically rotate to cooldown once 60 outbound calls are placed in a 24-hour
            cycle.
          </p>
        </div>
      </div>

      {/* One-Way Privacy & Air-Gap Firewall Control Card */}
      <div className="rounded-xl border bg-card p-5 space-y-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b pb-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-[#161618] border border-[#222222] text-white">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-semibold text-foreground">
                  One-Way Privacy &amp; Air-Gap Data Firewall
                </h4>
                <Badge
                  variant="outline"
                  className="text-[10px] text-[#10B981] border-[#222222]"
                >
                  Cryptographic Air-Gap Active
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Strict one-way perimeter barrier: Public insurance rate filings and market indices
                flow inbound. Customer PII, transcripts, and Honcho memory facts are locked and
                barred from third-party model egress without explicit admin cryptographic sign-off.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" className="text-xs" onClick={simulateEgressTest}>
              Simulate PII Egress Intercept
            </Button>
            <Button size="sm" onClick={saveAirGapPolicy} className="text-xs">
              Save Air-Gap Policy
            </Button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          {/* Inbound Learning */}
          <div className="rounded-lg border bg-muted/20 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-foreground">Inbound Learning Feed</span>
              <Badge variant={inboundLearning ? "default" : "outline"} className="text-[10px]">
                {inboundLearning ? "Enabled" : "Paused"}
              </Badge>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Ingests state DOI rate revision filings, carrier loss-ratio audits, and ZIP rate
              revisions into the agent harness.
            </p>
            <Button
              size="sm"
              variant={inboundLearning ? "outline" : "default"}
              className="h-7 text-xs w-full"
              onClick={() => {
                const next = !inboundLearning;
                setInboundLearning(next);
                updateAirGap({ inboundLearningEnabled: next });
                toast.info(
                  next ? "Inbound rate data learning resumed." : "Inbound learning paused.",
                );
              }}
            >
              {inboundLearning ? "Pause Inbound Learning" : "Enable Inbound Learning"}
            </Button>
          </div>

          {/* Outbound Data Lock */}
          <div className="rounded-lg border bg-muted/20 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-foreground">Outbound PII Lock</span>
              <Badge variant={outboundLock ? "default" : "destructive"} className="text-[10px]">
                {outboundLock ? "LOCKED (Air-Gapped)" : "UNLOCKED"}
              </Badge>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Blocks transmitting phone numbers, carrier notes, and prospect facts to any external
              non-whitelisted APIs.
            </p>
            <Button
              size="sm"
              variant={outboundLock ? "outline" : "destructive"}
              className="h-7 text-xs w-full"
              onClick={() => {
                const next = !outboundLock;
                setOutboundLock(next);
                updateAirGap({ outboundDataLock: next });
                toast.info(
                  next ? "Outbound data lock armed." : "Warning: Outbound data lock disarmed.",
                );
              }}
            >
              {outboundLock ? "Lock Engaged (Click to Disarm)" : "Arm Outbound Lock"}
            </Button>
          </div>

          {/* Quarantined Egress Counter */}
          <div className="rounded-lg border bg-muted/20 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Quarantined Egress
              </span>
              <Shield className="h-4 w-4 text-[#10B981]" />
            </div>
            <div className="text-2xl font-bold font-mono text-foreground">
              {quarantinedCount}{" "}
              <span className="text-xs font-normal text-muted-foreground">packets intercepted</span>
            </div>
            <p className="text-[11px] text-[#10B981] font-medium">
              100% data residency maintained locally
            </p>
          </div>
        </div>
      </div>

      {/* Interactive Firewall Tester */}
      <div className="rounded-xl border bg-card p-4 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-primary" />
          <h4 className="text-xs font-semibold">Litigation Firewall Verbal Pattern Tester</h4>
        </div>
        <p className="text-xs text-muted-foreground">
          Verify whether a customer response triggers immediate cessation and permanent DNC listing.
        </p>

        <div className="flex gap-2">
          <Input
            value={testPhrase}
            onChange={(e) => setTestPhrase(e.target.value)}
            placeholder="Enter customer phrase..."
            className="text-xs"
          />
          <Button size="sm" onClick={testFirewallCatch}>
            Test Phrase
          </Button>
        </div>

        {testResult && (
          <div className="text-xs font-mono p-2 rounded bg-muted/30 text-foreground">
            {testResult}
          </div>
        )}
      </div>

      {/* DNC Blacklist Audit Table */}
      <div className="rounded-xl border bg-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold">
            Active Do-Not-Call (DNC) Registry ({dncLeads.length})
          </h4>
          <span className="text-[11px] text-muted-foreground">Permanent suppression</span>
        </div>

        {dncLeads.length === 0 ? (
          <p className="text-xs text-muted-foreground py-4 text-center">
            No prospects marked DNC yet.
          </p>
        ) : (
          <div className="max-h-60 overflow-auto">
            <table className="w-full text-xs">
              <thead className="bg-muted/30 text-left text-muted-foreground">
                <tr>
                  <th className="py-2 px-3">Name</th>
                  <th className="px-2">Phone</th>
                  <th className="px-2">Carrier</th>
                  <th className="px-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {dncLeads.map((l) => (
                  <tr key={l.id} className="border-t">
                    <td className="py-2 px-3 font-medium text-foreground">{l.name}</td>
                    <td className="px-2 font-mono">{l.phone}</td>
                    <td className="px-2 text-muted-foreground">{l.currentCarrier || "-"}</td>
                    <td className="px-2">
                      <span className="rounded bg-destructive/10 text-destructive text-[10px] font-semibold px-2 py-0.5">
                        Blacklisted
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
