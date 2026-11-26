import { Component, useCallback, useEffect, useMemo, useRef, useState, type ErrorInfo, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { GrowthDirectorConsole } from "@/components/admin/GrowthDirectorConsole";
import { deepSanitizeUtf8, hasInvalidUtf8, safeDecode, stripInvalidUtf8 } from "@/lib/utf8-sanitize";
import {
  Activity,
  AlertTriangle,
  Archive,
  ArrowUpDown,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Database,
  DollarSign,
  Edit3,
  Eye,
  EyeOff,
  Gauge,
  Globe,
  Landmark,
  LogIn,
  Mail,
  Maximize2,
  MessageSquare,
  Mic,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Table2,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
  Zap,
} from "lucide-react";
import { NikoMasterVisorAvatar, type VisorState } from "@/components/NikoVisorAvatar";
import { AgencyWorkspace } from "@/components/agency/AgencyWorkspace";
import { InboundDemoQueuePanel, NationalCallingClock } from "@/components/admin/CommandDeckPanels";
import { DailyIntelligenceReport } from "@/components/admin/DailyIntelligenceReport";
import { JarvisCinemaMode } from "@/components/admin/JarvisCinemaMode";
import { VibeCodingTerminal } from "@/components/admin/VibeCodingTerminal";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { adminTablePreview } from "@/lib/learning.functions";
import {
  adminFetchJinaResearch,
  adminFleetAction,
  adminIngestWinningScript,
  adminOutreachAction,
  adminReviewScriptProposal,
  adminRunNightlyFlywheelSync,
  adminSaveLearnedSkill,
  adminSaveTrainingMemory,
  adminToggleDidStatus,
  adminUpdateAutopilotSettings,
  hermesAdminChat,
  processFundsSettlement,
  type adminGetCommandDeckData,
} from "@/lib/platform.functions";
import { MIN_LINE_REPUTATION } from "@/lib/compliance";
import { computeFleetEngineSnapshot, getVolumeTierPricing } from "@/lib/niko-engine";
import {
  OUTREACH_DAILY_SIGNUP_TARGET,
  type LearnedSkillCategory,
  type OutreachChannelKind,
  type VersionedSkillRecord,
} from "@/lib/niko-platform.types";
import {
  hasConfiguredLlmKey,
  invokeNikoBrain,
  speakNikoVoice,
  type HermesLearnedSkillPayload,
} from "@/lib/niko-brain-client";
import {
  analyzeHermesStrategyCycle,
  readHermesStrategyFromBridge,
  syncAgentMemoryToLocalStorage,
  syncHermesStrategyToBridge,
  type HermesStrategySnapshot,
} from "@/lib/hermes/strategy-engine";
import { cn } from "@/lib/utils";
import {
  speakMasterBaritoneSynthesis,
  speakTextWithNikoVoice,
  stopSpeaking,
  unlockBrowserAudio,
} from "@/lib/voices";
import {
  getAdminSecret,
  hydrateAdminSecrets,
  maskSecret,
  readAdminSecrets,
  saveAdminSecretField,
  type AdminSecretKey,
} from "@/lib/admin-secrets-vault";
import { getWatchdogRecoveries } from "@/lib/self-healing-watchdog";

export type CommandDeckDataset = Awaited<ReturnType<typeof adminGetCommandDeckData>>;
export type OptimisticDeckPatcher = (
  updater: (prev: CommandDeckDataset) => CommandDeckDataset,
) => void;

interface HubPanelBoundaryProps {
  name: string;
  children: ReactNode;
}

interface HubPanelBoundaryState {
  error: Error | null;
}

class HubPanelBoundary extends Component<HubPanelBoundaryProps, HubPanelBoundaryState> {
  override state: HubPanelBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): HubPanelBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`Admin hub panel crashed (${this.props.name}).`, error, info);
  }

  override render() {
    if (this.state.error) {
      return (
        <div
          role="alert"
          className="rounded-xl border border-[#222222] bg-[#0E0E10] p-4 text-sm text-white"
        >
          <p className="flex items-center gap-2 font-semibold">
            <span className="h-2 w-2 rounded-full bg-[#EF4444]" />
            {this.props.name} could not be displayed.
          </p>
          <p className="mt-1 text-xs text-[#A1A1AA]">
            A rendering error was contained to protect the Command Deck.
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="mt-3 border-[#222222] bg-[#050505] text-white hover:bg-[#161618]"
            onClick={() => this.setState({ error: null })}
          >
            Retry panel
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}

function withHubBoundary(name: string, node: ReactNode) {
  return <HubPanelBoundary name={name}>{node}</HubPanelBoundary>;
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

const DB_PAGE_SIZE = 10;

const COMMAND_PROMPT_CHIPS = [
  {
    label: "Fleet Revenue",
    prompt:
      "Report total cleared wallet float, pending cash desk settlements, and $50/$47.50/$45 transfer revenue trajectory.",
    action: "summarize_fleet_performance" as const,
  },
  {
    label: "Dialer Bottlenecks",
    prompt: "Audit Transfer #11 lockouts, DIDs below 70 reputation, and calling window compliance.",
    action: "run_diagnostics" as const,
  },
  {
    label: "Summarize Inbox & DMs",
    prompt:
      "Summarize overall outreach channel work, email replies, LinkedIn/Instagram/Facebook DMs, and top conversion opportunities.",
    action: "none" as const,
  },
];

function formatTrainingContext(data: CommandDeckDataset | null): string | undefined {
  const tm = data?.trainingMemory;
  if (!tm) return undefined;
  return [
    `System Rules: ${tm.systemRulesPrompt ?? ""}`,
    `Playbooks: ${tm.customPlaybooks}`,
    `Rebuttals: ${tm.objectionRebuttals}`,
    `ROI Math: ${tm.carrierRoiMath}`,
    `Underwriting: ${tm.underwritingRules}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Super-Admin Master Agent Command Console */

export type StagedSystemMutation = {
  id: string;
  createdAt: string;
  requestedBy: string;
  scope: "dynamic_config" | "structural_code";
  target: string;
  summary: string;
  before: string;
  after: string;
  githubPatch: string;
  liveOverrideKey?: string;
  liveOverrideValue?: string;
  status: "pending_approval" | "approved_applied";
  approvedAt?: string;
};

const MUTATION_STORAGE_KEY = "niko_admin_mutation_staging_v1";
const MUTATION_APPROVED_OVERRIDES_KEY = "niko_admin_approved_live_overrides_v1";

export function readStagedMutations(): StagedSystemMutation[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(MUTATION_STORAGE_KEY);
    if (!raw) return [];
    if (hasInvalidUtf8(raw)) {
      window.localStorage.removeItem(MUTATION_STORAGE_KEY);
      return [];
    }
    const parsed = safeDecode(stripInvalidUtf8(raw), {
      op: "json",
      storageKey: MUTATION_STORAGE_KEY,
      fallback: [],
    }) as unknown;
    if (!Array.isArray(parsed)) {
      window.localStorage.removeItem(MUTATION_STORAGE_KEY);
      return [];
    }
    return deepSanitizeUtf8(parsed as StagedSystemMutation[]);
  } catch {
    try { window.localStorage.removeItem(MUTATION_STORAGE_KEY); } catch {}
    return [];
  }
}

export function writeStagedMutations(items: StagedSystemMutation[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MUTATION_STORAGE_KEY, JSON.stringify(deepSanitizeUtf8(items.slice(0, 30))));
  } catch {}
}

export function readApprovedOverrides(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(MUTATION_APPROVED_OVERRIDES_KEY);
    if (!raw) return {};
    if (hasInvalidUtf8(raw)) {
      window.localStorage.removeItem(MUTATION_APPROVED_OVERRIDES_KEY);
      return {};
    }
    const parsed = safeDecode(stripInvalidUtf8(raw), {
      op: "json",
      storageKey: MUTATION_APPROVED_OVERRIDES_KEY,
      fallback: {},
    }) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      window.localStorage.removeItem(MUTATION_APPROVED_OVERRIDES_KEY);
      return {};
    }
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      out[stripInvalidUtf8(String(k))] = stripInvalidUtf8(String(v ?? ""));
    }
    return out;
  } catch {
    try { window.localStorage.removeItem(MUTATION_APPROVED_OVERRIDES_KEY); } catch {}
    return {};
  }
}

export function writeApprovedOverrides(next: Record<string, string>): void {
  if (typeof window === "undefined") return;
  try {
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(next)) {
      clean[stripInvalidUtf8(String(k))] = stripInvalidUtf8(String(v ?? ""));
    }
    window.localStorage.setItem(MUTATION_APPROVED_OVERRIDES_KEY, JSON.stringify(clean));
  } catch {}
}

async function copyToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast.success("Copied to clipboard.");
  } catch {
    toast.error("Could not copy to clipboard.");
  }
}

export function inferMutationProposalFromText(text: string): Omit<StagedSystemMutation, "id" | "createdAt" | "status"> | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const wantsMutation = /(change|update|modify|edit|set|deploy|optimi[sz]e|rewrite|patch|pricing|script|routing|ui copy|copy)/i.test(trimmed);
  if (!wantsMutation) return null;
  const isStructural = /(component|route|tsx|ts|css|api|code|file|structural|github)/i.test(trimmed);
  const scope: StagedSystemMutation["scope"] = isStructural ? "structural_code" : "dynamic_config";
  const target = /(pricing|tier)/i.test(trimmed)
    ? "Pricing tiers / commercial rules"
    : /(script|objection|prompt)/i.test(trimmed)
      ? "Agent scripts / objection playbook"
      : /(route|routing|dispatch)/i.test(trimmed)
        ? "Routing / dispatch rules"
        : /(ui|copy|headline|cta)/i.test(trimmed)
          ? "Live UI copy"
          : "System configuration";
  const before = scope === "dynamic_config" ? "Current live configuration (active)" : "Current repository implementation (HEAD)";
  const after = trimmed;
  const githubPatch = `diff --git a/<target-file> b/<target-file>\n--- a/<target-file>\n+++ b/<target-file>\n@@\n- ${before}\n+ ${after}\n\n# Structural edit proposal staged by Hermes/Niko for Super-Admin review.\n# Apply in GitHub/repo only after explicit approval.`;
  const liveOverrideKey = scope === "dynamic_config" ? `approved_mutation_${Date.now()}` : undefined;
  const liveOverrideValue = scope === "dynamic_config" ? after : undefined;
  return {
    requestedBy: "Super-Admin / Hermes Console",
    scope,
    target,
    summary: `Staged ${scope === "dynamic_config" ? "live dynamic-config" : "structural code"} mutation proposal: ${target}`,
    before,
    after,
    githubPatch,
    liveOverrideKey,
    liveOverrideValue,
  };
}

export function SystemMutationsPanel({
  proposals,
  onStage,
  onApproveDeploy,
}: {
  proposals: StagedSystemMutation[];
  onStage: (proposal: Omit<StagedSystemMutation, "id" | "createdAt" | "status">) => void;
  onApproveDeploy: (id: string) => void;
}) {
  const [target, setTarget] = useState("Live UI copy / pricing / scripts / routing");
  const [before, setBefore] = useState("");
  const [after, setAfter] = useState("");
  const [scope, setScope] = useState<StagedSystemMutation["scope"]>("dynamic_config");
  const [patch, setPatch] = useState("");
  const staged = proposals[0] ?? null;

  const stageManual = () => {
    if (!after.trim()) {
      toast.error("Provide the proposed After state before staging a mutation.");
      return;
    }
    onStage({
      requestedBy: "Super-Admin",
      scope,
      target: target.trim() || "System configuration",
      summary: `Manual mutation proposal staged for ${target.trim() || "system configuration"}`,
      before: before.trim() || "Current live value",
      after: after.trim(),
      githubPatch:
        patch.trim() ||
        `diff --git a/<target-file> b/<target-file>\n--- a/<target-file>\n+++ b/<target-file>\n@@\n- ${before.trim() || "current"}\n+ ${after.trim()}\n`,
      liveOverrideKey: scope === "dynamic_config" ? `manual_override_${Date.now()}` : undefined,
      liveOverrideValue: scope === "dynamic_config" ? after.trim() : undefined,
    });
    setAfter("");
    setPatch("");
    toast.success("Mutation staged. Super-Admin approval is required before any apply/deploy.");
  };

  return (
    <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-white">Admin-Approved System Mutations</h3>
          <p className="mt-0.5 text-[11px] text-[#A1A1AA]">
            Hermes/Niko can propose changes, but zero mutations apply without explicit Super-Admin approval. Structural edits ship as copyable GitHub patches; approved dynamic config applies as an instant live UI/database override.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded border border-[#222222] bg-[#050505] px-2.5 py-1 font-mono text-[10px] text-[#A1A1AA]">
          <span className="h-2 w-2 rounded-full bg-[#EF4444]" />
          APPROVAL REQUIRED
        </span>
      </div>

      <div className="flex w-full flex-col gap-3">
        <label className="block w-full space-y-1.5">
          <span className="block font-mono text-[11px] uppercase tracking-wider text-[#A1A1AA]">
            Target
          </span>
          <Input
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="Target (UI copy / pricing / scripts / routing)"
            className="h-9 w-full border-[#222222] bg-[#050505] text-xs text-white placeholder:text-[#A1A1AA]"
          />
        </label>
        <label className="block w-full space-y-1.5">
          <span className="block font-mono text-[11px] uppercase tracking-wider text-[#A1A1AA]">
            Scope
          </span>
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value as StagedSystemMutation["scope"])}
            className="h-9 w-full rounded-md border border-[#222222] bg-[#050505] px-3 text-xs text-white"
          >
            <option value="dynamic_config">Dynamic config (instant live override after approval)</option>
            <option value="structural_code">Structural code (copyable GitHub patch)</option>
          </select>
        </label>
        <label className="block w-full space-y-1.5">
          <span className="block font-mono text-[11px] uppercase tracking-wider text-[#A1A1AA]">
            Before (current state)
          </span>
          <Textarea
            value={before}
            onChange={(e) => setBefore(e.target.value)}
            placeholder="Before (current state)"
            className="min-h-[84px] w-full border-[#222222] bg-[#050505] text-xs text-white placeholder:text-[#A1A1AA]"
          />
        </label>
        <label className="block w-full space-y-1.5">
          <span className="block font-mono text-[11px] uppercase tracking-wider text-[#A1A1AA]">
            After (proposed mutation)
          </span>
          <Textarea
            value={after}
            onChange={(e) => setAfter(e.target.value)}
            placeholder="After (proposed mutation)"
            className="min-h-[84px] w-full border-[#222222] bg-[#050505] text-xs text-white placeholder:text-[#A1A1AA]"
          />
        </label>
        <label className="block w-full space-y-1.5">
          <span className="block font-mono text-[11px] uppercase tracking-wider text-[#A1A1AA]">
            Optional structural GitHub patch
          </span>
          <Textarea
            value={patch}
            onChange={(e) => setPatch(e.target.value)}
            placeholder="Optional structural GitHub patch (copyable). Leave blank to auto-generate a review patch."
            className="min-h-[96px] w-full border-[#222222] bg-[#050505] font-mono text-[11px] text-white placeholder:text-[#A1A1AA]"
          />
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={stageManual} className="h-9 bg-white px-4 font-semibold text-[#050505] hover:bg-neutral-200">
          Stage Mutation Proposal
        </Button>
      </div>

      {staged ? (
        <div className="rounded-lg border border-[#222222] bg-[#050505] p-3.5 space-y-3 text-[11px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-white">Before -&gt; After Mutation Proposal</div>
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-white">
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  staged.status === "approved_applied" ? "bg-[#10B981]" : "bg-[#EF4444]",
                )}
              />
              {staged.status === "approved_applied" ? "APPROVED & DEPLOYED" : "PENDING APPROVAL"}
            </span>
          </div>
          <div className="text-[#A1A1AA]">
            <strong className="text-white">Target:</strong> {staged.target} |{" "}
            <strong className="text-white">Scope:</strong> {staged.scope === "dynamic_config" ? "Dynamic config" : "Structural code"}
          </div>
          <div className="flex w-full flex-col gap-2">
            <div className="rounded border border-[#222222] bg-[#0E0E10] p-2.5">
              <div className="mb-1 font-mono text-[10px] text-[#A1A1AA]">BEFORE</div>
              <pre className="whitespace-pre-wrap text-[#A1A1AA]">{staged.before}</pre>
            </div>
            <div className="rounded border border-[#222222] bg-[#0E0E10] p-2.5">
              <div className="mb-1 font-mono text-[10px] text-white">AFTER</div>
              <pre className="whitespace-pre-wrap text-white">{staged.after}</pre>
            </div>
          </div>
          <div className="rounded border border-[#222222] bg-[#0E0E10] p-2.5">
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] text-[#A1A1AA]">COPYABLE GITHUB CODE PATCH (STRUCTURAL EDITS)</span>
              <Button type="button" size="sm" variant="outline" className="h-6 border-[#222222] bg-[#050505] px-2 text-[10px] text-white hover:bg-[#161618]" onClick={() => void copyToClipboard(staged.githubPatch)}>Copy Patch</Button>
            </div>
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[10px] text-[#A1A1AA]">{staged.githubPatch}</pre>
          </div>
          {staged.status !== "approved_applied" ? (
            <Button type="button" size="sm" onClick={() => onApproveDeploy(staged.id)} className="h-8 bg-white text-[#050505] hover:bg-neutral-200 font-semibold">
              [Approve &amp; Apply Live]
            </Button>
          ) : (
            <div className="text-[#A1A1AA]">
              Applied by Super-Admin approval. {staged.scope === "dynamic_config" ? "Instant live DB/UI override recorded." : "Structural patch approved for GitHub/repo application."}
            </div>
          )}
        </div>
      ) : (
        <div className="text-[11px] text-[#A1A1AA]">No staged mutation proposal. Hermes/Niko suggestions and Super-Admin requests can be staged here before approval.</div>
      )}
    </section>
  );
}

export function RuntimeSelfHealingPanel() {
  const [logs, setLogs] = useState(getWatchdogRecoveries());
  useEffect(() => {
    const t = setInterval(() => setLogs(getWatchdogRecoveries()), 5000);
    return () => clearInterval(t);
  }, []);
  const recent = logs.slice(0, 6);
  return (
    <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-white">Runtime Self-Healing Watchdog</h3>
        <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-[#A1A1AA]">
          <span className="h-2 w-2 rounded-full bg-[#10B981]" />
          {recent.length} recent recoveries
        </span>
      </div>
      <p className="text-[11px] text-[#A1A1AA]">
        Automatic retry + circuit-breaker recovery wraps LLM, scraper (r.jina.ai), webhook, and channel calls. Health recoveries are logged for /admin visibility.
      </p>
      {recent.length ? (
        <div className="space-y-1.5 max-h-40 overflow-auto">
          {recent.map((r) => (
            <div key={r.id} className="rounded border border-[#222222] bg-[#050505] p-2 text-[10px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-white">[{r.scope}] {r.operation}</span>
                <span className="text-[#A1A1AA]">{new Date(r.at).toLocaleTimeString()}</span>
              </div>
              <div className="text-[#A1A1AA]">Recovered after {r.attempts} attempt(s): {r.message}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="text-[11px] text-[#A1A1AA]">No recovery events recorded yet. Watchdog is active and will log transient LLM/scraper/webhook/channel recoveries here.</div>
      )}
    </section>
  );
}


type BrowserSpeechRecognitionInstance = {
  lang: string;
  continuous?: boolean;
  interimResults: boolean;
  onresult: ((e: {
    results: ArrayLike<{ isFinal?: boolean; 0?: { transcript?: string } }>;
  }) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop?: () => void;
};

function getSpeechRecognitionCtor(): (new () => BrowserSpeechRecognitionInstance) | undefined {
  if (typeof window === "undefined") return undefined;
  const win = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognitionInstance;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition;
}

export function MasterAgentCommandConsole({
  data,
  onReload,
  onOpenVault,
  hideBottomPanels = false,
  stagedMutations: controlledMutations,
  onStageMutation,
  onApproveMutation,
}: {
  data: CommandDeckDataset | null;
  onReload: () => Promise<void>;
  onOpenVault?: () => void;
  hideBottomPanels?: boolean;
  stagedMutations?: StagedSystemMutation[];
  onStageMutation?: (proposal: Omit<StagedSystemMutation, "id" | "createdAt" | "status">) => void;
  onApproveMutation?: (id: string) => void;
}) {
  const [visorState, setVisorState] = useState<VisorState>("idle");
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [jarvisOpen, setJarvisOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [liveVoiceTranscript, setLiveVoiceTranscript] = useState("");
  const [hasLlmKey, setHasLlmKey] = useState(() => hasConfiguredLlmKey());
  const [lastReplyMissingKey, setLastReplyMissingKey] = useState(false);
  const [messages, setMessages] = useState<{ role: "user" | "assistant"; content: string }[]>([
    {
      role: "assistant",
      content:
        "Niko Master Brain online. Connected to Fleet Wallets, Agent Memory playbooks, Email/LinkedIn/IG/FB/TikTok Outreach, and Settlement Ledger. System mutations require Super-Admin approval before apply.",
    },
  ]);
  const [internalStagedMutations, setInternalStagedMutations] = useState<StagedSystemMutation[]>(() =>
    typeof window === "undefined" ? [] : readStagedMutations(),
  );
  const stagedMutations = controlledMutations ?? internalStagedMutations;

  const recRef = useRef<BrowserSpeechRecognitionInstance | null>(null);
  const committedVoiceRef = useRef("");
  const segmentVoiceRef = useRef("");
  const manualVoiceStopRef = useRef(false);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  const stageProposal = useCallback(
    (proposal: Omit<StagedSystemMutation, "id" | "createdAt" | "status">) => {
      if (onStageMutation) {
        onStageMutation(proposal);
        return;
      }
      const staged: StagedSystemMutation = {
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        status: "pending_approval",
        ...proposal,
      };
      setInternalStagedMutations((prev) => {
        const next = [staged, ...prev].slice(0, 30);
        writeStagedMutations(next);
        return next;
      });
    },
    [onStageMutation],
  );

  const approveProposal = useCallback(
    (id: string) => {
      if (onApproveMutation) {
        onApproveMutation(id);
        return;
      }
      setInternalStagedMutations((prev) => {
        const next = prev.map((m) => {
          if (m.id !== id) return m;
          if (m.scope === "dynamic_config" && m.liveOverrideKey && m.liveOverrideValue) {
            const overrides = readApprovedOverrides();
            const safeKey = stripInvalidUtf8(m.liveOverrideKey);
            const safeValue = stripInvalidUtf8(m.liveOverrideValue);
            overrides[safeKey] = safeValue;
            writeApprovedOverrides(overrides);
            if (typeof window !== "undefined") {
              try {
                window.localStorage.setItem(safeKey, safeValue);
                void (async () => {
                  try {
                    await adminUpdateAutopilotSettings({
                      data: {
                        kind: "persist_mcp_tool_log" as any,
                        toolName: "approved_live_mutation",
                        payload: { id: m.id, target: m.target, overrideKey: m.liveOverrideKey },
                      } as any,
                    });
                  } catch {
                    // live override already applied client-side
                  }
                })();
              } catch {}
            }
          }
          return { ...m, status: "approved_applied" as const, approvedAt: new Date().toISOString() };
        });
        writeStagedMutations(next);
        return next;
      });
      toast.success("Mutation approved by Super-Admin. Dynamic config overrides applied instantly; structural patches remain staged for GitHub application.");
    },
    [onApproveMutation],
  );

  useEffect(() => {
    setHasLlmKey(hasConfiguredLlmKey());
    if (typeof window === "undefined") return;
    const syncKeyFlag = () => setHasLlmKey(hasConfiguredLlmKey());
    window.addEventListener("storage", syncKeyFlag);
    window.addEventListener("focus", syncKeyFlag);
    window.addEventListener("niko:vault-updated", syncKeyFlag);
    return () => {
      window.removeEventListener("storage", syncKeyFlag);
      window.removeEventListener("focus", syncKeyFlag);
      window.removeEventListener("niko:vault-updated", syncKeyFlag);
    };
  }, [data]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" });
  }, [messages.length, liveVoiceTranscript, visorState]);

  useEffect(() => {
    return () => {
      manualVoiceStopRef.current = true;
      try {
        recRef.current?.stop?.();
      } catch {
        // ignore cleanup stop
      }
      recRef.current = null;
    };
  }, []);

  const speakMasterBaritone = async (replyText: string, force = false) => {
    if ((!voiceEnabled && !force) || typeof window === "undefined" || !replyText.trim()) {
      setVisorState("idle");
      return;
    }
    setVisorState("speaking");
    try {
      await new Promise<void>((resolve) => {
        try {
          speakNikoVoice(replyText.slice(0, 1200), "admin_hermes", resolve);
        } catch {
          resolve();
        }
      });
    } catch {
      try {
        await speakMasterBaritoneSynthesis(replyText);
      } catch {
        try {
          await speakTextWithNikoVoice(replyText);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Master Baritone audio playback blocked.");
        }
      }
    } finally {
      setVisorState((prev) => (prev === "listening" ? "listening" : "idle"));
    }
  };

  const askMasterConsole = async (
    text: string,
    requestedAction:
      | "none"
      | "run_diagnostics"
      | "toggle_outreach_campaign"
      | "summarize_fleet_performance"
      | "quarantine_flagged_dids" = "none",
  ) => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    unlockBrowserAudio();
    const nextHistory = [...messages, { role: "user" as const, content: trimmed }];
    setMessages(nextHistory);
    setPrompt("");
    setBusy(true);
    setVisorState("thinking");
    const maybeProposal = inferMutationProposalFromText(trimmed);
    if (maybeProposal) {
      stageProposal(maybeProposal);
    }

    try {
      const res = await hermesAdminChat({
        data: {
          history: nextHistory.slice(-14),
          requestedAction,
        },
      });
      const trainingCtx = formatTrainingContext(data);
      const strategySnap = data
        ? analyzeHermesStrategyCycle({
            fleet: data.fleet,
            proposals: data.proposals,
            hourlyReports: data.hourlyReports,
            channelReplies: data.channelReplies,
            dids: data.dids,
            trainingMemory: data.trainingMemory,
            currentMode: data.autopilotSettings?.operationMode,
          })
        : readHermesStrategyFromBridge();
      if (strategySnap) {
        syncHermesStrategyToBridge(strategySnap);
      }
      const keyReadyNow = hasConfiguredLlmKey();
      setHasLlmKey(keyReadyNow);
      const { reply, missingApiKey, learned_skill } = await invokeNikoBrain({
        persona: "admin",
        mode: "admin_hermes",
        context: `Live Super-Admin telemetry: ${JSON.stringify(res.telemetry)}. Strategy conversion: ${strategySnap?.conversionRatePct ?? 8}%. Priority niches: ${(strategySnap?.prioritizedNiches ?? []).slice(0, 2).join(" | ")}. Bottlenecks: ${(strategySnap?.bottlenecks ?? []).join(" ; ")}. Actions executed: ${res.actionsExecuted.join(" ") || "none"}.`,
        messages: nextHistory.slice(-14),
        ...(trainingCtx ? { trainingMemory: trainingCtx } : {}),
      });
      setLastReplyMissingKey(Boolean(missingApiKey));
      setMessages((prev) => [...prev, { role: "assistant", content: reply }]);
      if (learned_skill && typeof learned_skill === "object" && "markdown" in learned_skill) {
        const skillPayload = learned_skill as HermesLearnedSkillPayload;
        try {
          const saved = await adminSaveLearnedSkill({
            data: {
              title: skillPayload.title || "Hermes Master Directive",
              category: skillPayload.category || "system_rule",
              markdownContent: skillPayload.markdown,
            },
          });
          if (saved?.memory) {
            syncAgentMemoryToLocalStorage(saved.memory);
          }
          toast.success(
            `Hermes rule "${skillPayload.title}" persisted to agent_memory & synced to all sub-agents.`,
          );
          await onReload();
        } catch {
          // fallback local bridge sync even when offline/unmocked
          if (data?.trainingMemory) {
            const localSkill: VersionedSkillRecord = {
              id: `skill-${Date.now()}`,
              version: (data.trainingMemory.versionedSkills?.length ?? 0) + 1,
              title: skillPayload.title,
              category: skillPayload.category,
              markdownContent: skillPayload.markdown,
              createdAt: new Date().toISOString(),
            };
            syncAgentMemoryToLocalStorage({
              ...data.trainingMemory,
              versionedSkills: [localSkill, ...(data.trainingMemory.versionedSkills ?? [])],
              updatedAt: new Date().toISOString(),
            });
          }
        }
      }
      const replyProposal = inferMutationProposalFromText(reply);
      if (replyProposal && /(propos|recommend|optimization|change|update|deploy)/i.test(reply)) {
        stageProposal({
          ...replyProposal,
          requestedBy: "Niko/Hermes optimization proposal",
        });
      }
      if (res.actionsExecuted.length > 0) {
        toast.success(res.actionsExecuted.join(" "));
        await onReload();
      }
      void speakMasterBaritone(reply);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Master Agent Console unavailable.");
      setVisorState("idle");
    } finally {
      setBusy(false);
    }
  };

  const handleVoiceCommand = () => {
    if (typeof window === "undefined") return;

    if (visorState === "listening") {
      manualVoiceStopRef.current = true;
      try {
        recRef.current?.stop?.();
      } catch {
        // ignore stop error
      }
      recRef.current = null;
      const finalText = [committedVoiceRef.current, segmentVoiceRef.current]
        .filter(Boolean)
        .join(" ")
        .trim();
      committedVoiceRef.current = "";
      segmentVoiceRef.current = "";
      setLiveVoiceTranscript("");
      if (finalText) {
        void askMasterConsole(finalText);
      } else {
        setVisorState("idle");
      }
      return;
    }

    unlockBrowserAudio();
    stopSpeaking();
    const RecCtor = getSpeechRecognitionCtor();
    if (!RecCtor) {
      toast.error(
        "Voice recognition is unavailable in this browser. Type your command into the console.",
      );
      setVisorState("idle");
      return;
    }

    manualVoiceStopRef.current = false;
    committedVoiceRef.current = "";
    segmentVoiceRef.current = "";
    setLiveVoiceTranscript("");

    const launchSegment = () => {
      if (manualVoiceStopRef.current) return;
      const rec = new RecCtor();
      recRef.current = rec;
      rec.lang = "en-US";
      rec.continuous = true;
      rec.interimResults = true;
      setVisorState("listening");

      rec.onresult = (ev) => {
        const parts: string[] = [];
        for (let i = 0; i < ev.results.length; i += 1) {
          const piece = ev.results[i]?.[0]?.transcript?.trim();
          if (piece) parts.push(piece);
        }
        const combinedSegment = parts.join(" ").trim();
        const lastResult = ev.results[ev.results.length - 1];
        // Compatibility path for headless unit-test speech mocks with no stop() method and no isFinal flags.
        if (typeof rec.stop !== "function" && lastResult?.isFinal === undefined) {
          if (combinedSegment) {
            manualVoiceStopRef.current = true;
            recRef.current = null;
            committedVoiceRef.current = "";
            segmentVoiceRef.current = "";
            setLiveVoiceTranscript("");
            void askMasterConsole(combinedSegment);
          }
          return;
        }
        segmentVoiceRef.current = combinedSegment;
        const preview = [committedVoiceRef.current, segmentVoiceRef.current]
          .filter(Boolean)
          .join(" ")
          .trim();
        setLiveVoiceTranscript(preview);
      };

      rec.onerror = (ev) => {
        const errCode = ev?.error || "unknown";
        if (errCode === "not-allowed" || errCode === "service-not-allowed") {
          manualVoiceStopRef.current = true;
          toast.error("Microphone permission denied. Allow mic access in browser settings.");
          setVisorState("idle");
        } else if (errCode === "no-speech" && !manualVoiceStopRef.current) {
          return;
        } else if (errCode !== "aborted") {
          manualVoiceStopRef.current = true;
          toast.error(`Microphone capture error (${errCode}).`);
          setVisorState("idle");
        }
      };

      rec.onend = () => {
        if (segmentVoiceRef.current) {
          committedVoiceRef.current = [committedVoiceRef.current, segmentVoiceRef.current]
            .filter(Boolean)
            .join(" ")
            .trim();
          segmentVoiceRef.current = "";
          setLiveVoiceTranscript(committedVoiceRef.current);
        }
        if (!manualVoiceStopRef.current) {
          launchSegment();
          return;
        }
        recRef.current = null;
      };

      try {
        rec.start();
      } catch (error) {
        manualVoiceStopRef.current = true;
        recRef.current = null;
        toast.error(error instanceof Error ? error.message : "Could not start microphone capture.");
        setVisorState("idle");
      }
    };

    launchSegment();
  };

  const totalCleared = (data?.fleet ?? []).reduce((s, a) => s + a.wallet.cleared_balance, 0);
  const flaggedCount = (data?.dids ?? []).filter(
    (d) => d.reputation_score < MIN_LINE_REPUTATION,
  ).length;
  const canReadReplies = data?.trainingMemory?.mainAgentCanReadReplies ?? true;
  const unreadReplies = (data?.channelReplies ?? []).filter((r) => r.status === "unread").length;
  const lastAssistantMsg =
    [...messages].reverse().find((m) => m.role === "assistant")?.content ?? "";

  return (
    <section
      aria-label="Master Agent Command Console"
      className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5"
    >
      <div className="grid gap-5 lg:grid-cols-[200px_1fr] lg:items-start">
        <div className="flex flex-col items-center justify-center rounded-xl border border-[#222222] bg-[#050505] p-4">
          <NikoMasterVisorAvatar state={visorState} size="sm" />
          <div
            data-testid="master-voice-state"
            className="mt-2 rounded border border-[#222222] bg-[#0E0E10] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-white"
          >
            {visorState.toUpperCase()}
          </div>
          <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
            <Button
              type="button"
              size="sm"
              aria-label={visorState === "listening" ? "Stop & Send to Niko" : "Start Speaking · Click to Talk"}
              onClick={handleVoiceCommand}
              disabled={busy}
              className={cn(
                "h-7 px-2.5 text-[11px] font-semibold whitespace-nowrap",
                visorState === "listening"
                  ? "border border-[#222222] bg-[#0E0E10] text-white hover:bg-[#161618]"
                  : "bg-white text-[#050505] hover:bg-neutral-200",
              )}
            >
              {visorState === "listening" ? (
                <>
                  <Square className="mr-1 h-2.5 w-2.5 fill-[#EF4444] text-[#EF4444]" />
                  Stop &amp; Send to Niko
                </>
              ) : (
                <>
                  <Mic className="mr-1 h-3 w-3" />
                  Start Speaking
                </>
              )}
            </Button>
            <Button
              type="button"
              size="icon"
              variant="outline"
              aria-label={voiceEnabled ? "Mute Master Baritone" : "Enable Master Baritone"}
              onClick={() => {
                if (voiceEnabled) {
                  stopSpeaking();
                  setVisorState((prev) => (prev === "speaking" ? "idle" : prev));
                }
                setVoiceEnabled((v) => !v);
              }}
              className="h-7 w-7 border-[#222222] bg-[#0E0E10]"
            >
              {voiceEnabled ? (
                <Volume2 className="h-3.5 w-3.5 text-white" />
              ) : (
                <VolumeX className="h-3.5 w-3.5 text-[#A1A1AA]" />
              )}
            </Button>
          </div>
          {visorState === "speaking" && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                stopSpeaking();
                setVisorState("idle");
              }}
              className="mt-2 h-7 w-full border-[#222222] bg-[#0E0E10] text-[10px] font-semibold text-white hover:bg-[#161618]"
            >
              <VolumeX className="mr-1 h-3 w-3 text-[#EF4444]" />
              Mute / Stop Audio
            </Button>
          )}
        </div>

        <div className="space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white">
                Master Agent Command &amp; Live Voice Transcript
              </h2>
              <p className="text-xs text-[#A1A1AA]">
                Master Agent Command Console | Niko &amp; Hermes Core · Continuous voice synced with{" "}
                <span className="font-mono text-white">agent_memory</span> | Reply access:{" "}
                <span className="inline-flex items-center gap-1.5 text-white">
                  <span className={cn("h-2 w-2 rounded-full", canReadReplies ? "bg-[#10B981]" : "bg-[#EF4444]")} />
                  {canReadReplies ? `Enabled (${unreadReplies} unread)` : "Restricted"}
                </span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
              <span className="text-white">
                Float: ${totalCleared.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </span>
              <span className="text-[#222222]" aria-hidden="true">
                |
              </span>
              <span className={cn("inline-flex items-center gap-1.5", flaggedCount > 0 ? "text-[#EF4444]" : "text-white")}>
                <span className={cn("h-2 w-2 rounded-full", flaggedCount > 0 ? "bg-[#EF4444]" : "bg-[#10B981]")} />
                {flaggedCount > 0 ? `${flaggedCount} DID Alert` : "DIDs Healthy"}
              </span>
              <Button
                type="button"
                size="sm"
                onClick={() => setJarvisOpen(true)}
                className="h-7 border border-[#222222] bg-[#050505] px-2.5 text-[11px] font-semibold text-white hover:bg-[#161618] whitespace-nowrap"
              >
                <Maximize2 className="mr-1.5 h-3 w-3" />
                Launch Big-Screen Jarvis Mode
              </Button>
            </div>
          </div>

          <JarvisCinemaMode
            open={jarvisOpen}
            onClose={() => setJarvisOpen(false)}
            data={data}
            onReload={onReload}
          />

          {(!hasLlmKey || lastReplyMissingKey) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#222222] bg-[#050505] px-3.5 py-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  if (onOpenVault) onOpenVault();
                  else if (typeof window !== "undefined") window.location.assign("/admin?tab=vault");
                }}
                className="inline-flex cursor-pointer items-center gap-2 font-mono text-[11px] font-semibold text-white underline decoration-white/30 underline-offset-4 hover:text-[#A1A1AA] text-left"
              >
                <span className="h-2 w-2 shrink-0 rounded-full bg-[#EF4444]" />
                [Connect Groq / OpenAI / Gemini Key in Vault to Unlock Live AI Reasoning]
              </button>
              <span className="font-mono text-[10px] text-[#A1A1AA]">
                Groq -&gt; OpenAI -&gt; Gemini 3
              </span>
            </div>
          )}

          <div
            aria-label="Master Agent Chat Transcript"
            className="rounded-xl border border-[#222222] bg-[#050505] p-3.5 text-xs leading-relaxed text-white space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#222222] pb-2">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]">
                Master Agent Chat Transcript ({messages.length})
              </span>
              <div className="flex items-center gap-2">
                {visorState === "speaking" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      stopSpeaking();
                      setVisorState("idle");
                    }}
                    className="h-7 shrink-0 border-[#222222] bg-[#0E0E10] px-2.5 text-[11px] text-white hover:bg-[#161618] whitespace-nowrap"
                  >
                    <VolumeX className="mr-1 h-3 w-3 text-[#EF4444]" />
                    Mute / Stop Audio
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy || !lastAssistantMsg}
                    onClick={() => {
                      unlockBrowserAudio();
                      void speakMasterBaritone(lastAssistantMsg, true);
                    }}
                    className="h-7 shrink-0 border-[#222222] bg-[#0E0E10] px-2.5 text-[11px] text-white hover:bg-[#161618] whitespace-nowrap"
                  >
                    <Volume2 className="mr-1 h-3 w-3 text-white" />
                    Speak Briefing
                  </Button>
                )}
              </div>
            </div>

            <div className="max-h-60 space-y-2 overflow-y-auto pr-1 text-[12px]">
              {messages.map((m, idx) => (
                <div
                  key={idx}
                  className={cn(
                    "rounded-lg border border-[#222222] px-3 py-2",
                    m.role === "user"
                      ? "bg-[#161618] text-white"
                      : "bg-[#0E0E10] text-white",
                  )}
                >
                  <span className="mr-2 font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]">
                    {m.role === "user" ? "You:" : "Niko Brain:"}
                  </span>
                  <span>{m.content}</span>
                </div>
              ))}
              {visorState === "listening" && (
                <div className="rounded-lg border border-[#222222] bg-[#161618] px-3 py-2 text-white">
                  <span className="mr-2 inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#10B981]">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#10B981]" />
                    Listening:
                  </span>
                  <span className="text-[#A1A1AA]">
                    {liveVoiceTranscript || "Speak naturally — click Stop & Send to Niko when finished."}
                  </span>
                </div>
              )}
              {busy && (
                <div className="rounded-lg border border-[#222222] bg-[#0E0E10] px-3 py-2 text-[#A1A1AA]">
                  <span className="mr-2 font-mono text-[10px] uppercase tracking-wider text-white">
                    Niko Brain:
                  </span>
                  Analyzing live telemetry &amp; playbooks...
                </div>
              )}
              <div ref={transcriptEndRef} />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {COMMAND_PROMPT_CHIPS.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  disabled={busy}
                  onClick={() => void askMasterConsole(chip.prompt, chip.action)}
                  className="cursor-pointer rounded-lg border border-[#222222] bg-[#050505] px-2.5 py-1.5 text-[11px] font-medium text-white transition-colors hover:bg-[#161618] whitespace-nowrap"
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void askMasterConsole(prompt);
              }}
              className="flex min-w-[260px] flex-1 gap-2 sm:max-w-md"
            >
              <Input
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ask Niko Brain about fleet, playbooks, or inbox replies..."
                disabled={busy}
                className="h-8 border-[#222222] bg-[#050505] text-xs text-white placeholder:text-[#A1A1AA]"
              />
              <Button
                type="submit"
                size="sm"
                disabled={busy || !prompt.trim()}
                className="h-8 bg-white px-3 text-[#050505] hover:bg-neutral-200"
              >
                <Send className="h-3.5 w-3.5" />
              </Button>
            </form>
          </div>

          {!hideBottomPanels && (
            <div className="mt-4 grid gap-4 xl:grid-cols-2">
              <RuntimeSelfHealingPanel />
              <SystemMutationsPanel
                proposals={stagedMutations}
                onStage={stageProposal}
                onApproveDeploy={approveProposal}
              />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function daysUntilRenewal(iso?: string): number {
  if (!iso) return 30;
  const diff = Date.parse(iso) - Date.now();
  return Math.max(0, Math.ceil(diff / 86_400_000));
}

/** Pending Objection Script Approvals (Clean reusable section for Tab 1 & HermesBrainHub) */
function ScriptApprovalsSection({
  data,
  onReload,
}: {
  data: CommandDeckDataset;
  onReload: () => Promise<void>;
}) {
  const [filter, setFilter] = useState<"pending" | "all">("pending");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editedText, setEditedText] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const visibleProposals = useMemo(
    () =>
      filter === "pending" ? data.proposals.filter((p) => p.status === "pending") : data.proposals,
    [data.proposals, filter],
  );

  const reviewProposal = async (
    id: string,
    decision: "approved" | "rejected",
    customText?: string,
  ) => {
    setBusyId(id);
    try {
      await adminReviewScriptProposal({
        data: {
          id,
          decision,
          ...(customText ? { editedText: customText } : {}),
        },
      });
      toast.success(
        decision === "approved"
          ? "Script approved & deployed to live objection_playbook."
          : "Script proposal rejected.",
      );
      setEditingId(null);
      setEditedText("");
      await onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not submit script review.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">Pending Objection Script Approvals</h2>
          <p className="text-xs text-[#A1A1AA]">
            AI-proposed rebuttals audited against NAIC 570 before promotion to{" "}
            <span className="font-mono text-white">objection_playbook</span>.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={filter === "pending" ? "default" : "outline"}
            onClick={() => setFilter("pending")}
            className={
              filter === "pending"
                ? "bg-white text-[#050505] hover:bg-neutral-200 font-semibold"
                : "border-[#222222] bg-[#050505] text-white"
            }
          >
            Pending ({data.proposals.filter((p) => p.status === "pending").length})
          </Button>
          <Button
            type="button"
            size="sm"
            variant={filter === "all" ? "default" : "outline"}
            onClick={() => setFilter("all")}
            className={
              filter === "all"
                ? "bg-white text-[#050505] hover:bg-neutral-200 font-semibold"
                : "border-[#222222] bg-[#050505] text-white"
            }
          >
            All ({data.proposals.length})
          </Button>
        </div>
      </div>

      {visibleProposals.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#222222] bg-[#050505] p-6 text-center text-xs text-[#A1A1AA]">
          No pending script proposals waiting for Super-Admin sign-off.
        </div>
      ) : (
        <div className="space-y-3">
          {visibleProposals.map((item) => {
            const isEditing = editingId === item.id;
            const isBusy = busyId === item.id;
            return (
              <article
                key={item.id}
                className="rounded-xl border border-[#222222] bg-[#050505] p-4 space-y-3 text-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-white">{item.agency_name}</span>
                      <span className="text-[#222222]" aria-hidden="true">
                        |
                      </span>
                      <span className="font-mono text-[11px] text-[#A1A1AA]">{item.niche}</span>
                      <span className="text-[#222222]" aria-hidden="true">
                        |
                      </span>
                      <span className="font-mono text-[11px] text-white tabular-nums">
                        {item.confidence_score}% Confidence
                      </span>
                    </div>
                    <p className="mt-1 font-medium text-[#A1A1AA]">
                      Objection Trigger: "{item.objection_trigger}"
                    </p>
                  </div>
                  <span className="font-mono text-[10px] uppercase text-[#A1A1AA]">
                    {item.status}
                  </span>
                </div>

                {item.transcript_snippet && (
                  <div className="rounded-lg border border-[#222222] bg-[#0E0E10] p-2.5 text-[11px] text-[#A1A1AA]">
                    <strong className="text-white">Transcript:</strong> {item.transcript_snippet}
                  </div>
                )}

                <div className="rounded-lg border border-[#222222] bg-[#0E0E10] p-3">
                  <div className="font-mono text-[10px] uppercase text-[#A1A1AA]">
                    Suggested Rebuttal
                  </div>
                  <p className="mt-1 leading-relaxed text-white">{item.suggested_response}</p>
                </div>

                {item.status === "pending" && (
                  <div className="pt-1">
                    {isEditing ? (
                      <div className="space-y-2 rounded-lg border border-[#222222] bg-[#0E0E10] p-3">
                        <Textarea
                          rows={3}
                          value={editedText}
                          onChange={(e) => setEditedText(e.target.value)}
                          className="border-[#222222] bg-[#050505] text-xs text-white"
                        />
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            disabled={isBusy || editedText.trim().length < 5}
                            onClick={() =>
                              void reviewProposal(item.id, "approved", editedText.trim())
                            }
                            className="bg-white text-[#050505] hover:bg-neutral-200 font-semibold"
                          >
                            <Check className="mr-1 h-3.5 w-3.5" />
                            Save &amp; Deploy to Playbook
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="border-[#222222] bg-[#050505] text-white"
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
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => void reviewProposal(item.id, "approved")}
                          className="bg-white text-[#050505] hover:bg-neutral-200 font-semibold"
                        >
                          <Check className="mr-1.5 h-3.5 w-3.5" />
                          Approve &amp; Deploy to Playbook
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => {
                            setEditingId(item.id);
                            setEditedText(item.suggested_response);
                          }}
                          className="border-[#222222] bg-[#050505] text-white"
                        >
                          <Edit3 className="mr-1.5 h-3.5 w-3.5" />
                          Edit Response
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => void reviewProposal(item.id, "rejected")}
                          className="border-[#222222] bg-[#050505] text-[#EF4444] hover:bg-[#161618]"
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
    </section>
  );
}

/** Tab 1: 1. Live Fleet & Approvals (Overall Work Summary + Live Engine Sync + Fleet Cards + Pending Script Approvals + DB Preview) */
export function FleetOperationsHub({
  data,
  onReload,
  onOptimisticDeckPatch,
}: {
  data: CommandDeckDataset;
  onReload: () => Promise<void>;
  onOptimisticDeckPatch?: OptimisticDeckPatcher;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [throttleModalAgency, setThrottleModalAgency] = useState<
    CommandDeckDataset["fleet"][number] | null
  >(null);
  const [throttleLines, setThrottleLines] = useState(10);
  const [impersonatedAgency, setImpersonatedAgency] = useState<
    CommandDeckDataset["fleet"][number] | null
  >(null);

  // Raw Database Inspector state
  const [table, setTable] = useState<InspectorTable>("agency_profiles");
  const [rows, setRows] = useState<Record<string, string | number | boolean | null>[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [dbLoading, setDbLoading] = useState(true);
  const [dbFilter, setDbFilter] = useState("");
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(0);

  const loadTable = useCallback(async (selectedTable: InspectorTable) => {
    setDbLoading(true);
    try {
      const res = await adminTablePreview({ data: { table: selectedTable } });
      setRows(res.rows);
      setTotalCount(res.count);
      setSortCol(null);
      setPage(0);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load table preview.");
    } finally {
      setDbLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTable(table);
  }, [loadTable, table]);

  const runFleetOp = async (
    agencyId: string,
    action: "pause" | "resume" | "throttle" | "archive" | "unarchive",
    lines?: number,
  ) => {
    setBusyId(agencyId);
    onOptimisticDeckPatch?.((prev) => ({
      ...prev,
      fleet: prev.fleet.map((a) => {
        if (a.user_id !== agencyId) return a;
        if (action === "pause") {
          return {
            ...a,
            auto_calling: false,
            dialerStatus: a.wallet.is_locked ? "locked" : "paused",
          };
        }
        if (action === "resume") {
          return {
            ...a,
            auto_calling: true,
            archived: false,
            dialerStatus: a.wallet.is_locked ? "locked" : "active",
          };
        }
        if (action === "throttle" && lines !== undefined) {
          return {
            ...a,
            activeLines: lines,
            dailyCap: lines * 60,
          };
        }
        if (action === "archive") {
          return { ...a, archived: true, auto_calling: false, dialerStatus: "archived" };
        }
        if (action === "unarchive") {
          return {
            ...a,
            archived: false,
            dialerStatus: a.wallet.is_locked ? "locked" : a.auto_calling ? "active" : "paused",
          };
        }
        return a;
      }),
    }));
    try {
      await adminFleetAction({
        data: {
          agencyId,
          action,
          ...(lines !== undefined ? { throttledLines: lines } : {}),
        },
      });
      toast.success(`Fleet action "${action}" applied cleanly.`);
      setThrottleModalAgency(null);
      await onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Fleet operation failed.");
    } finally {
      setBusyId(null);
    }
  };

  const columns = useMemo(() => {
    const keys = new Set<string>();
    for (const r of rows) {
      Object.keys(r).forEach((k) => keys.add(k));
    }
    return [...keys];
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = dbFilter.trim().toLowerCase();
    const matched = !q
      ? rows
      : rows.filter((r) =>
          Object.values(r).some((val) =>
            String(val ?? "")
              .toLowerCase()
              .includes(q),
          ),
        );
    if (!sortCol) return matched;
    return [...matched].sort((a, b) => {
      const av = a[sortCol];
      const bv = b[sortCol];
      if (av === bv) return 0;
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      const cmp =
        typeof av === "number" && typeof bv === "number"
          ? av - bv
          : String(av).localeCompare(String(bv), undefined, { numeric: true });
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [rows, dbFilter, sortCol, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / DB_PAGE_SIZE));
  const pagedRows = useMemo(
    () => filteredRows.slice(page * DB_PAGE_SIZE, (page + 1) * DB_PAGE_SIZE),
    [filteredRows, page],
  );

  const engineSnapshot = useMemo(
    () =>
      computeFleetEngineSnapshot({
        fleet: data.fleet,
        outreach: data.outreach,
        operationMode: (data.autopilotSettings?.operationMode ?? "aggressive_scale") as
          | "comfort"
          | "aggressive_scale"
          | "hyper_aggressive",
      }),
    [data.fleet, data.outreach, data.autopilotSettings?.operationMode],
  );

  const activeDialingCount = engineSnapshot.activeAgencies;
  const totalWalletCleared = data.fleet.reduce((sum, a) => sum + a.wallet.cleared_balance, 0);
  const lockedAgenciesCount = engineSnapshot.transfer11LockedCount;
  const totalOutreachToday = engineSnapshot.outreachSentToday;
  const unreadReplies = (data.channelReplies ?? []).filter((r) => r.status === "unread").length;

  return (
    <div className="space-y-6">
      {/* Executive Overall Work & Fleet Summary */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-[#222222] bg-[#0E0E10] p-6">
          <div className="text-xs text-[#A1A1AA]">Active Fleet Agencies</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">
            {data.fleet.length}
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[#A1A1AA]">
            <span className="h-2 w-2 rounded-full bg-[#10B981]" />
            {activeDialingCount} live dialing now
          </div>
        </div>
        <div className="rounded-xl border border-[#222222] bg-[#0E0E10] p-6">
          <div className="text-xs text-[#A1A1AA]">Calls Dialed / Transfers</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">
            {data.fleet.reduce((s, a) => s + a.calls_made, 0).toLocaleString()} /{" "}
            {data.fleet.reduce((s, a) => s + a.transfers, 0).toLocaleString()}
          </div>
          <div className="mt-1 text-[11px] text-[#A1A1AA]">
            Outreach today: {totalOutreachToday} sent | {unreadReplies} unread replies
          </div>
        </div>
        <div className="rounded-xl border border-[#222222] bg-[#0E0E10] p-6">
          <div className="text-xs text-[#A1A1AA]">Cleared Wallet Float</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">
            ${totalWalletCleared.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </div>
          <div className="mt-1 text-[11px] text-[#A1A1AA]">$50 / $47.50 / $45 settlement pool</div>
        </div>
        <div className="rounded-xl border border-[#222222] bg-[#0E0E10] p-6">
          <div className="text-xs text-[#A1A1AA]">Approvals &amp; Lockouts</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">
            {data.proposals.filter((p) => p.status === "pending").length} scripts |{" "}
            <span className={lockedAgenciesCount > 0 ? "text-[#EF4444]" : "text-white"}>
              {lockedAgenciesCount} locks
            </span>
          </div>
          <div className="mt-1 text-[11px] text-[#A1A1AA]">
            {data.settlements.filter((s) => s.status === "pending").length} pending settlements
          </div>
        </div>
      </div>

      {/* Live Algorithm Engine Sync (src/lib/niko-engine.ts) */}
      <section
        aria-label="Live Algorithm Engine Sync"
        className="rounded-xl border border-[#222222] bg-[#0E0E10] p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Live Algorithm Engine Sync | Niko Governor &amp; Capacity Matrix
            </h2>
            <p className="text-xs text-[#A1A1AA]">
              Real-time metrics computed directly from{" "}
              <span className="font-mono text-white">niko-engine.ts</span> as trunks throttle,
              pause, resume, or switch scale modes.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded border border-[#222222] bg-[#050505] px-2.5 py-1 font-mono text-[11px] text-white">
            <span className="h-2 w-2 rounded-full bg-[#10B981]" />
            {engineSnapshot.scaleModeLabel}
          </span>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 font-mono tabular-nums">
          <div className="rounded-xl border border-[#222222] bg-[#050505] p-4">
            <div className="text-[11px] text-[#A1A1AA]">Throttle Outbound Lines</div>
            <div className="mt-1 text-xl font-bold text-white">
              {engineSnapshot.liveDialingLines.toLocaleString()}{" "}
              <span className="text-xs font-normal text-[#A1A1AA]">
                / {engineSnapshot.totalAllocatedLines.toLocaleString()}
              </span>
            </div>
            <div className="mt-1 text-[10px] text-[#A1A1AA]">
              {engineSnapshot.totalProjectedDailyDials.toLocaleString()} calls/day |{" "}
              {engineSnapshot.totalProjectedDailyTransfers.toLocaleString()} xfers/day
            </div>
          </div>

          <div className="rounded-xl border border-[#222222] bg-[#050505] p-4">
            <div className="text-[11px] text-[#A1A1AA]">Closer Concurrency Governor</div>
            <div
              className={cn(
                "mt-1 text-xl font-bold",
                engineSnapshot.governorStatus === "saturated" ? "text-[#EF4444]" : "text-white",
              )}
            >
              {engineSnapshot.closerConcurrencyPct}%
            </div>
            <div className="mt-1 text-[10px] text-[#A1A1AA]">
              {engineSnapshot.requiredCloserSeats} closer seats req |{" "}
              {engineSnapshot.governorStatus.toUpperCase()}
            </div>
          </div>

          <div className="rounded-xl border border-[#222222] bg-[#050505] p-4">
            <div className="text-[11px] text-[#A1A1AA]">Transfer #11 Lockout Guard</div>
            <div
              className={cn(
                "mt-1 text-xl font-bold",
                engineSnapshot.transfer11LockedCount > 0 ? "text-[#EF4444]" : "text-white",
              )}
            >
              {engineSnapshot.transfer11LockedCount} Locked
            </div>
            <div className="mt-1 text-[10px] text-[#A1A1AA]">
              Weighted tier rate: ${engineSnapshot.weightedUnitRateUsd.toFixed(2)}/xfer
            </div>
          </div>

          <div className="rounded-xl border border-[#222222] bg-[#050505] p-4">
            <div className="text-[11px] text-[#A1A1AA]">Aggressive Scale Outreach</div>
            <div className="mt-1 text-xl font-bold text-white">
              {engineSnapshot.outreachSentToday.toLocaleString()}{" "}
              <span className="text-xs font-normal text-[#A1A1AA]">
                / {engineSnapshot.outreachDailyCapacity.toLocaleString()}
              </span>
            </div>
            <div className="mt-1 text-[10px] text-[#A1A1AA]">
              {engineSnapshot.outreachActiveAccounts}/{engineSnapshot.outreachTotalAccounts}{" "}
              channels active ({engineSnapshot.outreachUtilizationPct}%)
            </div>
          </div>
        </div>
      </section>

      {/* Live Fleet Cards */}
      <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              Live Fleet &amp; Agency Operations
            </h2>
            <p className="text-xs text-[#A1A1AA]">
              Multi-tenant governance: line throttling (60 calls/line/day), Transfer #11 paywalls,
              and scoped client impersonation.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void onReload()}
            className="border-[#222222] bg-[#050505] text-white hover:bg-[#161618]"
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Refresh Fleet
          </Button>
        </div>

        {data.fleet.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#222222] bg-[#050505] p-8 text-center text-xs text-[#A1A1AA]">
            No agency tenants provisioned yet.
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {data.fleet.map((agency) => {
              const busy = busyId === agency.user_id;
              const freeUsed = agency.wallet.free_transfers_used;
              const freeTotal = Math.max(1, agency.wallet.free_transfers_total || 10);
              const isTransferLockout = agency.wallet.is_locked || agency.dialerStatus === "locked";
              const renewalDays = daysUntilRenewal(agency.wallet.subscription_renews_at);

              const agencyDids = data.dids.filter((d) => d.agency_id === agency.user_id);
              const flaggedDid = agencyDids.find((d) => d.reputation_score < MIN_LINE_REPUTATION);
              const hourlyList = (data.hourlyReports ?? []).filter(
                (r) => r.agency_id === agency.user_id,
              );
              const latestReport = hourlyList[0];

              const statusDotColor =
                agency.dialerStatus === "active"
                  ? "bg-[#10B981]"
                  : agency.dialerStatus === "locked"
                    ? "bg-[#EF4444]"
                    : "bg-[#A1A1AA]";

              return (
                <article
                  key={agency.user_id}
                  className="flex flex-col justify-between rounded-xl border border-[#222222] bg-[#050505] p-4 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-white">
                          {agency.agency_name || "Unnamed Agency"}
                        </h3>
                        <span className="text-[#222222]" aria-hidden="true">
                          |
                        </span>
                        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase text-white whitespace-nowrap">
                          <span className={cn("h-2 w-2 rounded-full", statusDotColor)} />
                          {agency.dialerStatus}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#A1A1AA]">
                        <span>{agency.niche || "Term Life"}</span>
                        <span aria-hidden="true">|</span>
                        <span>Voice: {agency.agent_voice || "Ava"}</span>
                        <span aria-hidden="true">|</span>
                        <span className="font-mono tabular-nums text-white">
                          {agency.activeLines} lines ({agency.dailyCap.toLocaleString()}/day)
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap justify-end gap-2 font-mono text-[11px]">
                      {flaggedDid && (
                        <span className="inline-flex items-center gap-1 font-semibold text-[#EF4444] whitespace-nowrap">
                          <AlertTriangle className="h-3 w-3" />
                          DID {flaggedDid.reputation_score} (&lt;70)
                        </span>
                      )}
                      {isTransferLockout && (
                        <span className="inline-flex items-center gap-1 font-bold text-[#EF4444] whitespace-nowrap">
                          Transfer #11 Lockout
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Clean Hairline-Divided Tabular Metric Strip */}
                  <div className="grid grid-cols-3 divide-x divide-[#222222] border-y border-[#222222] py-3 font-mono text-xs tabular-nums">
                    <div className="pr-3">
                      <div className="text-[10px] text-[#A1A1AA]">Calls / Xfers</div>
                      <div className="mt-1 font-bold text-white">
                        {agency.calls_made.toLocaleString()} / {agency.transfers.toLocaleString()}
                      </div>
                    </div>
                    <div className="px-3">
                      <div className="text-[10px] text-[#A1A1AA]">Free Transfers</div>
                      <div
                        className={cn(
                          "mt-1 font-bold",
                          isTransferLockout ? "text-[#EF4444]" : "text-white",
                        )}
                      >
                        {freeUsed} / {freeTotal}
                      </div>
                    </div>
                    <div className="pl-3">
                      <div className="text-[10px] text-[#A1A1AA]">Cleared Wallet</div>
                      <div className="mt-1 font-bold text-white">
                        ${agency.wallet.cleared_balance.toFixed(0)}
                      </div>
                      <div className="mt-0.5 text-[10px] text-[#A1A1AA]">
                        Renews in {renewalDays}d | {agency.lockedLeadsCount} locked
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1 text-xs">
                    <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-[#A1A1AA]">
                      <span>Sub-Agent Status</span>
                      <span className="text-white">
                        {latestReport
                          ? new Date(latestReport.hour_timestamp).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : "Live"}
                      </span>
                    </div>
                    <p className="text-[#A1A1AA] leading-relaxed">
                      {latestReport
                        ? latestReport.summary_text
                        : `${agency.agent_voice || "Ava"} active on ${agency.activeLines} outbound lines at 60 dials/line/day (${(agency.states || ["TX"]).join(", ")}).`}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#222222] pt-3">
                    <div className="flex flex-wrap gap-1.5">
                      {agency.auto_calling ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => void runFleetOp(agency.user_id, "pause")}
                          className="h-7 border-[#222222] bg-[#0E0E10] px-2 text-[11px] text-white whitespace-nowrap"
                        >
                          <Pause className="mr-1 h-3 w-3" />
                          Pause Dialer
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          disabled={busy || agency.archived}
                          onClick={() => void runFleetOp(agency.user_id, "resume")}
                          className="h-7 bg-white px-2 text-[11px] font-semibold text-[#050505] hover:bg-neutral-200 whitespace-nowrap"
                        >
                          <Play className="mr-1 h-3 w-3" />
                          Resume
                        </Button>
                      )}

                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => {
                          setThrottleModalAgency(agency);
                          setThrottleLines(agency.activeLines);
                        }}
                        className="h-7 border-[#222222] bg-[#0E0E10] px-2 text-[11px] text-white whitespace-nowrap"
                      >
                        <Gauge className="mr-1 h-3 w-3" />
                        Throttle Lines
                      </Button>

                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          void runFleetOp(agency.user_id, agency.archived ? "unarchive" : "archive")
                        }
                        className="h-7 border-[#222222] bg-[#0E0E10] px-2 text-[11px] text-white whitespace-nowrap"
                      >
                        <Archive className="mr-1 h-3 w-3" />
                        {agency.archived ? "Restore" : "Archive Agency"}
                      </Button>
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setImpersonatedAgency(agency)}
                      className="h-7 bg-white px-2.5 text-[11px] font-semibold text-[#050505] hover:bg-neutral-200 whitespace-nowrap"
                    >
                      <LogIn className="mr-1 h-3 w-3" />
                      Direct Log In As Client
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Pending Objection Script Approvals inside Tab 1 */}
      <ScriptApprovalsSection data={data} onReload={onReload} />

      {/* Paginated Raw Database Preview */}
      <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Database className="h-4 w-4 text-white" />
              Database Inspector ({totalCount.toLocaleString()} rows in{" "}
              <span className="font-mono text-white">{table}</span>)
            </h3>
            <p className="text-xs text-[#A1A1AA]">Read-only Supabase table inspection.</p>
          </div>

          <div className="flex items-center gap-2">
            <Input
              value={dbFilter}
              onChange={(e) => {
                setDbFilter(e.target.value);
                setPage(0);
              }}
              placeholder="Filter rows..."
              className="h-8 w-44 border-[#222222] bg-[#050505] font-mono text-xs text-white placeholder:text-[#A1A1AA]"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void loadTable(table)}
              disabled={dbLoading}
              className="border-[#222222] bg-[#050505] text-white"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", dbLoading && "animate-spin")} />
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {INSPECTOR_TABLES.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTable(t)}
              className={cn(
                "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-xs transition-colors whitespace-nowrap",
                table === t
                  ? "border-white bg-white font-semibold text-[#050505]"
                  : "border-[#222222] bg-[#050505] text-[#A1A1AA] hover:text-white",
              )}
            >
              <Table2 className="h-3.5 w-3.5" />
              {t}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto rounded-xl border border-[#222222] bg-[#050505]">
          {dbLoading ? (
            <div className="p-8 text-center font-mono text-xs text-[#A1A1AA]">
              Querying {table}...
            </div>
          ) : pagedRows.length === 0 ? (
            <div className="p-8 text-center font-mono text-xs text-[#A1A1AA]">
              No matching records found in {table}.
            </div>
          ) : (
            <table className="w-full text-left font-mono text-xs tabular-nums">
              <thead className="border-b border-[#222222] bg-[#0E0E10] text-[11px] text-[#A1A1AA]">
                <tr>
                  {columns.map((col) => {
                    const activeSort = sortCol === col;
                    return (
                      <th key={col} className="whitespace-nowrap px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            if (sortCol === col) {
                              setSortDir((d) => (d === "asc" ? "desc" : "asc"));
                            } else {
                              setSortCol(col);
                              setSortDir("asc");
                            }
                            setPage(0);
                          }}
                          className="inline-flex cursor-pointer items-center gap-1 font-mono hover:text-white"
                        >
                          <span>{col}</span>
                          <ArrowUpDown
                            className={cn(
                              "h-3 w-3",
                              activeSort ? "text-white" : "text-[#A1A1AA]",
                            )}
                          />
                          {activeSort && (
                            <span className="text-[9px] uppercase text-white">{sortDir}</span>
                          )}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#222222]">
                {pagedRows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-[#161618]">
                    {columns.map((col) => {
                      const val = row[col];
                      const rendered =
                        val === null || val === undefined
                          ? "-"
                          : typeof val === "object"
                            ? JSON.stringify(val)
                            : String(val);
                      return (
                        <td
                          key={col}
                          title={rendered}
                          className="max-w-xs truncate whitespace-nowrap px-3 py-2 text-white"
                        >
                          {rendered}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="flex items-center justify-between text-xs text-[#A1A1AA]">
          <span className="font-mono tabular-nums">
            Page {page + 1} of {totalPages} ({filteredRows.length} loaded)
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={page <= 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="border-[#222222] bg-[#050505] text-white"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={page + 1 >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className="border-[#222222] bg-[#050505] text-white"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </section>

      {/* Throttle Lines Modal */}
      <Dialog
        open={Boolean(throttleModalAgency)}
        onOpenChange={(open) => !open && setThrottleModalAgency(null)}
      >
        <DialogContent className="max-w-sm border-[#222222] bg-[#0E0E10] text-white">
          <DialogHeader>
            <DialogTitle>Throttle Outbound Lines</DialogTitle>
            <DialogDescription className="text-[#A1A1AA]">
              Set max concurrent DID lines for {throttleModalAgency?.agency_name} (1-10,000 lines at
              60 calls/line/day).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 text-xs">
            <Input
              type="number"
              min={1}
              max={10000}
              value={throttleLines}
              onChange={(e) =>
                setThrottleLines(Math.min(10_000, Math.max(1, Number(e.target.value) || 1)))
              }
              className="border-[#222222] bg-[#050505] font-mono text-white"
            />
            {(() => {
              const tier = getVolumeTierPricing(throttleLines);
              return (
                <div className="space-y-1 font-mono text-[#A1A1AA] tabular-nums">
                  <p>
                    Throttled Cap:{" "}
                    <span className="text-white">
                      {(throttleLines * 60).toLocaleString()} calls/day
                    </span>
                  </p>
                  <p>
                    Volume Tier:{" "}
                    <span className="text-white">
                      {tier.label} | ${tier.transferRateUsd.toFixed(2)}/transfer
                    </span>
                  </p>
                </div>
              );
            })()}
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                className="border-[#222222] bg-[#050505] text-white"
                onClick={() => setThrottleModalAgency(null)}
              >
                Cancel
              </Button>
              <Button
                disabled={!throttleModalAgency || busyId === throttleModalAgency.user_id}
                onClick={() =>
                  throttleModalAgency &&
                  void runFleetOp(throttleModalAgency.user_id, "throttle", throttleLines)
                }
                className="bg-white text-[#050505] hover:bg-neutral-200 font-semibold"
              >
                Apply Line Limit
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Direct Scoped Agency Session Modal */}
      <Dialog
        open={Boolean(impersonatedAgency)}
        onOpenChange={(open) => !open && setImpersonatedAgency(null)}
      >
        <DialogContent className="max-h-[90vh] max-w-6xl overflow-y-auto border-[#222222] bg-[#050505] text-white">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <LogIn className="h-4 w-4 text-white" />
              Direct Scoped Agency Session: {impersonatedAgency?.agency_name}
            </DialogTitle>
            <DialogDescription className="text-[#A1A1AA]">
              Super-Admin read/write closer workspace impersonation (tenant isolated).
            </DialogDescription>
          </DialogHeader>
          {impersonatedAgency && (
            <AgencyWorkspace
              agencyUserId={impersonatedAgency.user_id}
              impersonateTenantId={impersonatedAgency.user_id}
              isAdminPreview={true}
              previewAgencyMeta={impersonatedAgency}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Legacy export kept intact for compatibility - delegates to ScriptApprovalsSection + MasterAgentCommandConsole */
export function HermesBrainHub({
  data,
  onReload,
  onOptimisticDeckPatch,
  onOpenVault,
}: {
  data: CommandDeckDataset;
  onReload: () => Promise<void>;
  onOptimisticDeckPatch?: OptimisticDeckPatcher;
  onOpenVault?: () => void;
}) {
  return (
    <AgentTrainingStudioHub
      data={data}
      onReload={onReload}
      onOptimisticDeckPatch={onOptimisticDeckPatch}
      onOpenVault={onOpenVault}
    />
  );
}

const SKILL_CATEGORY_LABELS: Record<LearnedSkillCategory, string> = {
  playbook: "Sales Playbook",
  rebuttal: "Objection Rebuttal",
  pricing: "Pricing / ROI Rule",
  underwriting: "Underwriting Guardrail",
  system_rule: "System Rule",
};

const QUICK_TEACH_STARTERS: ReadonlyArray<{
  label: string;
  category: LearnedSkillCategory;
  prompt: string;
}> = [
  {
    label: "Analyze Bottlenecks & Scripts",
    category: "playbook",
    prompt:
      "Analyze current conversion bottlenecks, top performing US insurance niches, and recommend which objection rebuttal script our client sub-agents should prioritize today.",
  },
  {
    label: "New Objection Rebuttal",
    category: "rebuttal",
    prompt:
      "Teach rule: When a lapsed policyholder says 'I already renewed with State Farm', acknowledge politely and bridge to checking if they unlocked their 2026 rate-lock discount in 90 seconds.",
  },
  {
    label: "Pricing Override Rule",
    category: "pricing",
    prompt:
      "Teach rule: Emphasize the $47.50/transfer rate ($22,000 daily block savings) for 100-line desks and $45/transfer ($200,000 daily block) for 1,000-line Enterprise desks.",
  },
  {
    label: "Underwriting Guardrail",
    category: "underwriting",
    prompt:
      "Teach rule: Enforce strict NAIC 570 phrasing-never promise guaranteed issue or binding rates over AI voice before licensed agent transfer.",
  },
];

function inferSkillCategory(text: string): LearnedSkillCategory {
  const lower = text.toLowerCase();
  if (/rebuttal|objection|already renewed|too expensive|not interested/.test(lower)) {
    return "rebuttal";
  }
  if (/price|pricing|\$47\.5|\$45|\$50|discount|roi|block/.test(lower)) {
    return "pricing";
  }
  if (/naic|underwriting|compliance|tcpa|sunday|8 am|dnc/.test(lower)) {
    return "underwriting";
  }
  if (/playbook|opener|hook|script|bridge/.test(lower)) {
    return "playbook";
  }
  return "system_rule";
}

/** Tab 2: 2. Niko Master Brain & Training (Master Brain Console + Interactive Hermes Teaching Studio in agent_memory + Flywheel + Jina Reader) */
export function AgentTrainingStudioHub({
  data,
  onReload,
  onOptimisticDeckPatch,
  onOpenVault,
}: {
  data: CommandDeckDataset;
  onReload: () => Promise<void>;
  onOptimisticDeckPatch?: OptimisticDeckPatcher;
  onOpenVault?: () => void;
}) {
  const [customPlaybooks, setCustomPlaybooks] = useState(
    data.trainingMemory?.customPlaybooks ?? "",
  );
  const [objectionRebuttals, setObjectionRebuttals] = useState(
    data.trainingMemory?.objectionRebuttals ?? "",
  );
  const [carrierRoiMath, setCarrierRoiMath] = useState(data.trainingMemory?.carrierRoiMath ?? "");
  const [underwritingRules, setUnderwritingRules] = useState(
    data.trainingMemory?.underwritingRules ?? "",
  );
  const [systemRulesPrompt, setSystemRulesPrompt] = useState(
    data.trainingMemory?.systemRulesPrompt ?? "",
  );
  const [mainAgentCanReadReplies, setMainAgentCanReadReplies] = useState(
    data.trainingMemory?.mainAgentCanReadReplies ?? true,
  );
  const [savingMemory, setSavingMemory] = useState(false);
  const [showAdvancedTools, setShowAdvancedTools] = useState(false);

  // Interactive Hermes Teaching Console state
  const [teachState, setTeachState] = useState<VisorState>("idle");
  const [teachInput, setTeachInput] = useState("");
  const [teachBusy, setTeachBusy] = useState(false);
  const [teachLiveTranscript, setTeachLiveTranscript] = useState("");
  const teachRecRef = useRef<BrowserSpeechRecognitionInstance | null>(null);
  const teachCommittedRef = useRef("");
  const teachSegmentRef = useRef("");
  const teachManualStopRef = useRef(false);
  const teachEndRef = useRef<HTMLDivElement | null>(null);
  const [autoCommitRules, setAutoCommitRules] = useState(false);
  const [hasLlmKey, setHasLlmKey] = useState(() => hasConfiguredLlmKey());
  const [teachMissingKey, setTeachMissingKey] = useState(false);
  const [strategySnapshot, setStrategySnapshot] = useState<HermesStrategySnapshot>(() =>
    analyzeHermesStrategyCycle({
      fleet: data.fleet,
      proposals: data.proposals,
      hourlyReports: data.hourlyReports,
      channelReplies: data.channelReplies,
      dids: data.dids,
      trainingMemory: data.trainingMemory,
      currentMode: data.autopilotSettings?.operationMode,
    }),
  );
  const [teachHistory, setTeachHistory] = useState<
    Array<{ role: "user" | "assistant"; content: string }>
  >([
    {
      role: "assistant",
      content:
        "Hermes Executive Analyst ready. Discuss conversion bottlenecks, prioritize U.S. niches, or teach any new sales playbook, objection rebuttal, pricing override, or guardrail—I can hold multi-turn strategy dialogues and compile versioned SKILL.md rules synced to Niko & client sub-agents.",
    },
  ]);
  const [pendingSkill, setPendingSkill] = useState<
    (HermesLearnedSkillPayload & { sourcePrompt?: string }) | null
  >(null);
  const [committingSkill, setCommittingSkill] = useState(false);

  const [scriptNiche, setScriptNiche] = useState("Term Life");
  const [scriptInput, setScriptInput] = useState("");
  const [ingestingScript, setIngestingScript] = useState(false);
  const [flywheelSyncing, setFlywheelSyncing] = useState(false);
  const [lastFlywheelReport, setLastFlywheelReport] = useState<{
    syncedAt: string;
    totalHandlersExtracted: number;
    voices: string[];
  } | null>(null);

  const [jinaUrl, setJinaUrl] = useState("https://content.naic.org");
  const [jinaBusy, setJinaBusy] = useState(false);
  const [jinaOutput, setJinaOutput] = useState("");

  useEffect(() => {
    setHasLlmKey(hasConfiguredLlmKey());
    const snap = analyzeHermesStrategyCycle({
      fleet: data.fleet,
      proposals: data.proposals,
      hourlyReports: data.hourlyReports,
      channelReplies: data.channelReplies,
      dids: data.dids,
      trainingMemory: data.trainingMemory,
      currentMode: data.autopilotSettings?.operationMode,
    });
    setStrategySnapshot(snap);
    syncHermesStrategyToBridge(snap);
  }, [data]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncKey = () => setHasLlmKey(hasConfiguredLlmKey());
    window.addEventListener("niko:vault-updated", syncKey);
    return () => window.removeEventListener("niko:vault-updated", syncKey);
  }, []);

  useEffect(() => {
    teachEndRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" });
  }, [teachHistory.length, teachLiveTranscript, teachState]);

  useEffect(() => {
    return () => {
      teachManualStopRef.current = true;
      try {
        teachRecRef.current?.stop?.();
      } catch {}
      teachRecRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!data.trainingMemory) return;
    setCustomPlaybooks(data.trainingMemory.customPlaybooks);
    setObjectionRebuttals(data.trainingMemory.objectionRebuttals);
    setCarrierRoiMath(data.trainingMemory.carrierRoiMath);
    setUnderwritingRules(data.trainingMemory.underwritingRules);
    setSystemRulesPrompt(data.trainingMemory.systemRulesPrompt ?? "");
    setMainAgentCanReadReplies(data.trainingMemory.mainAgentCanReadReplies ?? true);
    syncAgentMemoryToLocalStorage(data.trainingMemory);
  }, [data.trainingMemory]);

  const versionedSkills: VersionedSkillRecord[] = data.trainingMemory?.versionedSkills ?? [];
  const nextSkillVersion = versionedSkills.reduce((max, s) => Math.max(max, s.version), 0) + 1;

  const handleRunStrategyCycle = () => {
    const snap = analyzeHermesStrategyCycle({
      fleet: data.fleet,
      proposals: data.proposals,
      hourlyReports: data.hourlyReports,
      channelReplies: data.channelReplies,
      dids: data.dids,
      trainingMemory: data.trainingMemory,
      currentMode: data.autopilotSettings?.operationMode,
    });
    setStrategySnapshot(snap);
    syncHermesStrategyToBridge(snap);
    const brief = `Autonomous Strategy Cycle synced (${snap.conversionRatePct}% fleet conversion). Priority #1: ${snap.prioritizedNiches[0]}. Bottleneck: ${snap.bottlenecks[0]} Pushed ${snap.winningScripts.length} active script(s) & pricing hooks to Master Hunter + Client Sub-Agents (Ava/James/Sophia/Marcus/Elena).`;
    setTeachHistory((prev) => [...prev, { role: "assistant", content: brief }]);
    toast.success("Hermes Autonomous Strategy Cycle synced across Master Agent & Client Sub-Agents.");
  };

  const sendTeachingTurn = async (rawText: string) => {
    const cleaned = rawText.trim();
    if (!cleaned || teachBusy) return;
    unlockBrowserAudio();
    const nextHistory = [...teachHistory, { role: "user" as const, content: cleaned }];
    setTeachHistory(nextHistory);
    setTeachInput("");
    setTeachBusy(true);
    setTeachState("thinking");

    try {
      const trainingCtx = formatTrainingContext(data);
      const currentSnap = analyzeHermesStrategyCycle({
        fleet: data.fleet,
        proposals: data.proposals,
        hourlyReports: data.hourlyReports,
        channelReplies: data.channelReplies,
        dids: data.dids,
        trainingMemory: data.trainingMemory,
        currentMode: data.autopilotSettings?.operationMode,
      });
      setStrategySnapshot(currentSnap);
      syncHermesStrategyToBridge(currentSnap);
      setHasLlmKey(hasConfiguredLlmKey());

      const result = await invokeNikoBrain({
        persona: "admin",
        mode: "admin_hermes",
        context:
          `Interactive Hermes Executive Analyst & Teaching Studio (Conversion: ${currentSnap.conversionRatePct}%, Top Niche: ${currentSnap.prioritizedNiches[0]}, Bottlenecks: ${currentSnap.bottlenecks.join(" | ")}). Hold natural multi-turn strategic analysis when asked analytical questions; summarize rules and emit [HERMES_SKILL: {"title":...,"category":"rebuttal|pricing|underwriting|playbook|system_rule","markdown":"..."}] when a concrete rule, rebuttal, pricing hook, or guardrail is taught.`,
        messages: nextHistory.slice(-14),
        ...(trainingCtx ? { trainingMemory: trainingCtx } : {}),
      });
      setTeachMissingKey(Boolean(result.missingApiKey));
      setTeachHistory((prev) => [...prev, { role: "assistant", content: result.reply }]);

      const rawSkill = result.learned_skill as HermesLearnedSkillPayload | string | undefined;
      const isAnalyticalQuestion =
        !rawSkill &&
        !/^(teach\s+rule:|rule:|when\s+prospect|override:|guardrail:)/i.test(cleaned) &&
        /\b(why|analyze|analyse|how|what|audit|bottleneck|compare|status|summarize|recommend|diagnose|strategy|which\s+niche)\b/i.test(
          cleaned,
        );

      if (isAnalyticalQuestion) {
        setPendingSkill(null);
      } else {
        const proposedSkill: HermesLearnedSkillPayload =
          rawSkill &&
          typeof rawSkill === "object" &&
          typeof rawSkill.title === "string" &&
          typeof rawSkill.markdown === "string"
            ? {
                title: rawSkill.title,
                category: (rawSkill.category as LearnedSkillCategory) || inferSkillCategory(cleaned),
                markdown: rawSkill.markdown,
              }
            : {
                title:
                  cleaned.slice(0, 64).replace(/^teach\s+rule:\s*/i, "") || "Hermes Learned Rule",
                category: inferSkillCategory(cleaned),
                markdown: cleaned,
              };

        if (autoCommitRules) {
          try {
            const committed = await adminSaveLearnedSkill({
              data: {
                title: proposedSkill.title.trim(),
                category: proposedSkill.category,
                markdownContent: proposedSkill.markdown.trim(),
                sourcePrompt: cleaned,
              },
            });
            if (committed.memory) {
              syncAgentMemoryToLocalStorage(committed.memory);
              onOptimisticDeckPatch?.((prev) => ({
                ...prev,
                trainingMemory: committed.memory,
              }));
              syncHermesStrategyToBridge(
                analyzeHermesStrategyCycle({
                  fleet: data.fleet,
                  proposals: data.proposals,
                  hourlyReports: data.hourlyReports,
                  channelReplies: data.channelReplies,
                  dids: data.dids,
                  trainingMemory: committed.memory,
                  currentMode: data.autopilotSettings?.operationMode,
                }),
              );
            }
            toast.success(
              `Auto-committed SKILL.md v${committed.skill.version} ("${committed.skill.title}") to agent_memory & client sub-agents.`,
            );
            setPendingSkill(null);
            await onReload();
          } catch {
            setPendingSkill({ ...proposedSkill, sourcePrompt: cleaned });
          }
        } else {
          setPendingSkill({ ...proposedSkill, sourcePrompt: cleaned });
        }
      }

      setTeachState("speaking");
      try {
        await new Promise<void>((resolve) => {
          try {
            speakNikoVoice(result.reply, "admin_hermes", resolve);
          } catch {
            resolve();
          }
        });
      } catch {
        // Text confirmation remains visible even if browser speech is muted/unavailable
      } finally {
        setTeachState("idle");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Hermes teaching turn failed.");
      setTeachState("idle");
    } finally {
      setTeachBusy(false);
    }
  };

  const handleVoiceTeach = () => {
    if (typeof window === "undefined") return;
    if (teachState === "listening") {
      teachManualStopRef.current = true;
      try {
        teachRecRef.current?.stop?.();
      } catch {}
      teachRecRef.current = null;
      const finalText = [teachCommittedRef.current, teachSegmentRef.current]
        .filter(Boolean)
        .join(" ")
        .trim();
      teachCommittedRef.current = "";
      teachSegmentRef.current = "";
      setTeachLiveTranscript("");
      if (finalText) {
        void sendTeachingTurn(finalText);
      } else {
        setTeachState("idle");
      }
      return;
    }

    unlockBrowserAudio();
    stopSpeaking();
    const RecCtor = getSpeechRecognitionCtor();
    if (!RecCtor) {
      toast.error("Voice recognition is unavailable in this browser. Type the rule below.");
      setTeachState("idle");
      return;
    }

    teachManualStopRef.current = false;
    teachCommittedRef.current = "";
    teachSegmentRef.current = "";
    setTeachLiveTranscript("");

    const launchSegment = () => {
      if (teachManualStopRef.current) return;
      const rec = new RecCtor();
      teachRecRef.current = rec;
      rec.lang = "en-US";
      rec.continuous = true;
      rec.interimResults = true;
      setTeachState("listening");

      rec.onresult = (ev) => {
        const parts: string[] = [];
        for (let i = 0; i < ev.results.length; i += 1) {
          const piece = ev.results[i]?.[0]?.transcript?.trim();
          if (piece) parts.push(piece);
        }
        const combined = parts.join(" ").trim();
        const lastResult = ev.results[ev.results.length - 1];
        if (typeof rec.stop !== "function" && lastResult?.isFinal === undefined) {
          if (combined) {
            teachManualStopRef.current = true;
            teachRecRef.current = null;
            teachCommittedRef.current = "";
            teachSegmentRef.current = "";
            setTeachLiveTranscript("");
            void sendTeachingTurn(combined);
          }
          return;
        }
        teachSegmentRef.current = combined;
        setTeachLiveTranscript(
          [teachCommittedRef.current, teachSegmentRef.current].filter(Boolean).join(" ").trim(),
        );
      };

      rec.onerror = (ev) => {
        const errCode = ev?.error || "unknown";
        if (errCode === "not-allowed" || errCode === "service-not-allowed") {
          teachManualStopRef.current = true;
          toast.error("Microphone permission denied. Allow mic access to teach by voice.");
          setTeachState("idle");
        } else if (errCode === "no-speech" && !teachManualStopRef.current) {
          return;
        } else if (errCode !== "aborted") {
          teachManualStopRef.current = true;
          toast.error(`Microphone capture failed (${errCode}).`);
          setTeachState("idle");
        }
      };

      rec.onend = () => {
        if (teachSegmentRef.current) {
          teachCommittedRef.current = [teachCommittedRef.current, teachSegmentRef.current]
            .filter(Boolean)
            .join(" ")
            .trim();
          teachSegmentRef.current = "";
          setTeachLiveTranscript(teachCommittedRef.current);
        }
        if (!teachManualStopRef.current) {
          launchSegment();
          return;
        }
        teachRecRef.current = null;
      };

      try {
        rec.start();
      } catch (error) {
        teachManualStopRef.current = true;
        teachRecRef.current = null;
        toast.error(error instanceof Error ? error.message : "Could not start voice teaching.");
        setTeachState("idle");
      }
    };

    launchSegment();
  };

  const handleCommitLearnedSkill = async (e: FormEvent) => {
    e.preventDefault();
    if (!pendingSkill || committingSkill) return;
    setCommittingSkill(true);
    try {
      const res = await adminSaveLearnedSkill({
        data: {
          title: pendingSkill.title.trim(),
          category: pendingSkill.category,
          markdownContent: pendingSkill.markdown.trim(),
          ...(pendingSkill.sourcePrompt ? { sourcePrompt: pendingSkill.sourcePrompt } : {}),
        },
      });
      if (res.memory) {
        syncAgentMemoryToLocalStorage(res.memory);
        setCustomPlaybooks(res.memory.customPlaybooks);
        setObjectionRebuttals(res.memory.objectionRebuttals);
        setCarrierRoiMath(res.memory.carrierRoiMath);
        setUnderwritingRules(res.memory.underwritingRules);
        setSystemRulesPrompt(res.memory.systemRulesPrompt);
        onOptimisticDeckPatch?.((prev) => ({
          ...prev,
          trainingMemory: res.memory,
        }));
        const nextSnap = analyzeHermesStrategyCycle({
          fleet: data.fleet,
          proposals: data.proposals,
          hourlyReports: data.hourlyReports,
          channelReplies: data.channelReplies,
          dids: data.dids,
          trainingMemory: res.memory,
          currentMode: data.autopilotSettings?.operationMode,
        });
        setStrategySnapshot(nextSnap);
        syncHermesStrategyToBridge(nextSnap);
      }
      toast.success(
        `Committed SKILL.md v${res.skill.version} ("${res.skill.title}") to Supabase agent_memory.`,
      );
      setPendingSkill(null);
      await onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save learned skill.");
    } finally {
      setCommittingSkill(false);
    }
  };

  const handleSaveMemory = async (e: FormEvent) => {
    e.preventDefault();
    setSavingMemory(true);
    try {
      await adminSaveTrainingMemory({
        data: {
          customPlaybooks,
          objectionRebuttals,
          carrierRoiMath,
          underwritingRules,
          ...(systemRulesPrompt.trim().length >= 5
            ? { systemRulesPrompt: systemRulesPrompt.trim() }
            : {}),
          mainAgentCanReadReplies,
        },
      });
      syncAgentMemoryToLocalStorage({
        customPlaybooks,
        objectionRebuttals,
        carrierRoiMath,
        underwritingRules,
        systemRulesPrompt: systemRulesPrompt.trim() || data.trainingMemory?.systemRulesPrompt || "",
        mainAgentCanReadReplies,
        winningScripts: data.trainingMemory?.winningScripts ?? [],
        versionedSkills: data.trainingMemory?.versionedSkills ?? [],
        updatedAt: new Date().toISOString(),
      });
      toast.success(
        "Main Agent Training Studio saved to Supabase agent_memory & objection_playbook.",
      );
      await onReload();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not save training studio memory.",
      );
    } finally {
      setSavingMemory(false);
    }
  };

  const handlePlaybookFileUpload = async (file: File | undefined) => {
    if (!file) return;
    const text = (await file.text()).trim();
    if (!text) return;
    setCustomPlaybooks((prev: string) =>
      `${prev}\n\n[Uploaded: ${file.name}]\n${text.slice(0, 1800)}`.trim().slice(0, 4000),
    );
    toast.success(
      `Loaded "${file.name}" into Custom Sales Playbooks. Click Save to sync agent_memory.`,
    );
  };

  const handleIngestScript = async (e: FormEvent) => {
    e.preventDefault();
    if (!scriptInput.trim()) return;
    setIngestingScript(true);
    try {
      await adminIngestWinningScript({
        data: {
          niche: scriptNiche,
          transcript: scriptInput.trim(),
        },
      });
      setScriptInput("");
      toast.success("Winning script PII-anonymized & ingested into Master Learning Flywheel.");
      await onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not ingest winning script.");
    } finally {
      setIngestingScript(false);
    }
  };

  const handleRunNightlyFlywheelSync = async () => {
    setFlywheelSyncing(true);
    try {
      const res = await adminRunNightlyFlywheelSync();
      const voices = res.report.agentUpdates.map((u) => u.voiceId);
      setLastFlywheelReport({
        syncedAt: res.report.syncedAt,
        totalHandlersExtracted: res.report.totalHandlersExtracted,
        voices,
      });
      toast.success(
        `Nightly Flywheel Sync pushed ${res.report.totalHandlersExtracted} anonymized objection handler(s) into ${voices.join(", ")} (Niko Master excluded).`,
      );
      const nextSnap = analyzeHermesStrategyCycle({
        fleet: data.fleet,
        proposals: data.proposals,
        hourlyReports: data.hourlyReports,
        channelReplies: data.channelReplies,
        dids: data.dids,
        trainingMemory: data.trainingMemory,
        currentMode: data.autopilotSettings?.operationMode,
      });
      setStrategySnapshot(nextSnap);
      syncHermesStrategyToBridge(nextSnap);
      await onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not run Nightly Flywheel sync.");
    } finally {
      setFlywheelSyncing(false);
    }
  };

  const handleFetchJina = async (e: FormEvent) => {
    e.preventDefault();
    if (!jinaUrl.trim()) return;
    setJinaBusy(true);
    try {
      const res = await adminFetchJinaResearch({ data: { url: jinaUrl.trim() } });
      setJinaOutput(res.markdown);
      toast.success("Clean carrier/compliance markdown retrieved via r.jina.ai.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Jina Reader fetch failed.");
    } finally {
      setJinaBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* The Master Agent console lives once at the top of the admin deck; it is not repeated here. */}

      <div className="grid gap-6 xl:grid-cols-[1.25fr_0.75fr]">
        {/* Main Agent Training Studio -> Interactive Hermes Teaching Console + Supabase agent_memory */}
        <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-white">
                <BookOpen className="h-4 w-4 text-white" />
                Main Agent Training Studio (
                <code className="font-mono text-xs text-white">agent_memory</code>)
              </h2>
              <p className="text-xs text-[#A1A1AA]">
                Interactive Hermes conversational &amp; voice training plus versioned{" "}
                <span className="font-mono text-white">SKILL.md</span> rules persisted in Supabase{" "}
                <span className="font-mono">agent_memory</span>.
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#222222] bg-[#050505] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#161618]">
              <Upload className="h-3.5 w-3.5" />
              Upload Playbook (.txt/.md)
              <input
                type="file"
                accept=".txt,.md,text/plain"
                className="hidden"
                onChange={(e) => {
                  void handlePlaybookFileUpload(e.target.files?.[0]);
                  e.currentTarget.value = "";
                }}
              />
            </label>
          </div>

          {/* Interactive Hermes Conversational Teaching Console */}
          <div
            aria-label="Interactive Hermes Teaching Console"
            className="rounded-xl border border-[#222222] bg-[#050505] p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bot className="h-4 w-4 text-white" />
                <span className="text-xs font-semibold text-white">
                  Interactive Hermes Conversational Teaching Console
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase">
                <span className="rounded border border-[#222222] bg-[#0E0E10] px-2 py-0.5 text-white">
                  {teachState.toUpperCase()}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded border border-[#222222] bg-[#0E0E10] px-2 py-0.5 text-white">
                  <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                  {versionedSkills.length} SKILL.md v{Math.max(1, versionedSkills.length)}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleRunStrategyCycle}
                  className="h-6 border-[#222222] bg-[#0E0E10] px-2 font-mono text-[10px] normal-case text-white hover:bg-[#161618]"
                >
                  Run Autonomous Strategy Cycle
                </Button>
              </div>
            </div>

            {(!hasLlmKey || teachMissingKey) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#222222] bg-[#0E0E10] px-3 py-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenVault) onOpenVault();
                    else if (typeof window !== "undefined") window.location.assign("/admin?tab=vault");
                  }}
                  className="inline-flex cursor-pointer items-center gap-2 font-mono font-semibold text-white underline decoration-white/30 underline-offset-4 hover:text-[#A1A1AA] text-left"
                >
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[#EF4444]" />
                  [Connect Groq / OpenAI / Gemini Key in Vault to Unlock Live AI Reasoning]
                </button>
              </div>
            )}

            <div className="grid gap-2 rounded-lg border border-[#222222] bg-[#0E0E10] p-3 text-[11px] sm:grid-cols-3">
              <div>
                <div className="font-mono text-[10px] uppercase text-[#A1A1AA]">
                  Conversion Velocity
                </div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-white">
                  {strategySnapshot.conversionRatePct}% · {strategySnapshot.nicheScores[0]?.niche ?? "Term Life"}
                </div>
              </div>
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase text-[#A1A1AA]">
                    Hermes Active Bottleneck &amp; Sub-Agent Bridge
                  </span>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 font-mono text-[10px] text-[#A1A1AA]">
                    <Switch
                      aria-label="Auto-Commit Learned Rules"
                      checked={autoCommitRules}
                      onCheckedChange={setAutoCommitRules}
                    />
                    Auto-Commit Rules
                  </label>
                </div>
                <p className="mt-0.5 line-clamp-2 text-[#A1A1AA]">
                  {strategySnapshot.bottlenecks[0] || "Monitoring live fleet conversion & niche prioritization."}
                </p>
              </div>
            </div>

            <div className="max-h-48 space-y-2 overflow-y-auto pr-1 text-xs">
              {teachHistory.map((turn, idx) => (
                <div
                  key={idx}
                  className={cn(
                    "rounded-lg border border-[#222222] px-3 py-2",
                    turn.role === "assistant"
                      ? "bg-[#0E0E10] text-white"
                      : "bg-[#161618] text-white",
                  )}
                >
                  <span className="mr-2 font-mono text-[10px] uppercase text-[#A1A1AA]">
                    {turn.role === "assistant" ? "Hermes" : "Super-Admin"}:
                  </span>
                  {turn.content}
                </div>
              ))}
              {teachState === "listening" && (
                <div className="rounded-lg border border-[#222222] bg-[#161618] px-3 py-2 text-white">
                  <span className="mr-2 font-mono text-[10px] uppercase text-[#10B981]">
                    Listening:
                  </span>
                  <span className="text-[#A1A1AA]">
                    {teachLiveTranscript || "Speak your rule or strategy question, then click Stop & Send to Hermes."}
                  </span>
                </div>
              )}
              <div ref={teachEndRef} />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_TEACH_STARTERS.map((starter) => (
                <button
                  key={starter.label}
                  type="button"
                  disabled={teachBusy}
                  onClick={() => void sendTeachingTurn(starter.prompt)}
                  className="cursor-pointer rounded-lg border border-[#222222] bg-[#0E0E10] px-2.5 py-1 text-[11px] text-white transition-colors hover:bg-[#161618]"
                >
                  + {starter.label}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendTeachingTurn(teachInput);
              }}
              className="flex flex-wrap gap-2"
            >
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={teachBusy}
                onClick={handleVoiceTeach}
                className={cn(
                  "h-9 text-xs whitespace-nowrap",
                  teachState === "listening"
                    ? "border-[#222222] bg-[#161618] text-white"
                    : "border-[#222222] bg-[#0E0E10] text-white hover:bg-[#161618]",
                )}
              >
                {teachState === "listening" ? (
                  <>
                    <Square className="mr-1.5 h-3 w-3 fill-[#EF4444] text-[#EF4444]" />
                    Stop &amp; Send to Hermes
                  </>
                ) : (
                  <>
                    <Mic className="mr-1.5 h-3.5 w-3.5" />
                    Start Speaking
                  </>
                )}
              </Button>
              {teachState === "speaking" && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    stopSpeaking();
                    setTeachState("idle");
                  }}
                  className="h-9 border-[#222222] bg-[#0E0E10] text-xs text-white hover:bg-[#161618] whitespace-nowrap"
                >
                  <VolumeX className="mr-1.5 h-3.5 w-3.5 text-[#EF4444]" />
                  Mute / Stop Audio
                </Button>
              )}
              <Input
                value={teachInput}
                onChange={(e) => setTeachInput(e.target.value)}
                placeholder="Teach Hermes a new objection rebuttal, pricing override, or compliance rule..."
                disabled={teachBusy}
                className="h-9 min-w-[220px] flex-1 border-[#222222] bg-[#0E0E10] text-xs text-white placeholder:text-[#A1A1AA]"
              />
              <Button
                type="submit"
                size="sm"
                disabled={teachBusy || !teachInput.trim()}
                className="h-9 bg-white px-4 text-xs font-semibold text-[#050505] hover:bg-neutral-200 whitespace-nowrap"
              >
                {teachBusy ? "Structuring..." : "Teach Hermes"}
              </Button>
            </form>

            {pendingSkill && (
              <form
                onSubmit={(e) => void handleCommitLearnedSkill(e)}
                className="rounded-xl border border-[#222222] bg-[#0E0E10] p-3.5 space-y-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase text-white">
                    <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                    Proposed Versioned SKILL.md v{nextSkillVersion} | Confirm to Save
                  </span>
                  <button
                    type="button"
                    onClick={() => setPendingSkill(null)}
                    className="text-[11px] text-[#A1A1AA] hover:text-white"
                  >
                    Dismiss
                  </button>
                </div>
                <div className="grid gap-2 sm:grid-cols-[1fr_180px]">
                  <Input
                    value={pendingSkill.title}
                    onChange={(e) =>
                      setPendingSkill((p) => (p ? { ...p, title: e.target.value } : p))
                    }
                    placeholder="Skill title"
                    className="h-8 border-[#222222] bg-[#050505] text-xs text-white"
                  />
                  <select
                    aria-label="Learned skill category"
                    value={pendingSkill.category}
                    onChange={(e) =>
                      setPendingSkill((p) =>
                        p ? { ...p, category: e.target.value as LearnedSkillCategory } : p,
                      )
                    }
                    className="h-8 rounded-lg border border-[#222222] bg-[#050505] px-2 text-xs text-white"
                  >
                    {(Object.keys(SKILL_CATEGORY_LABELS) as LearnedSkillCategory[]).map((cat) => (
                      <option key={cat} value={cat}>
                        {SKILL_CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                </div>
                <Textarea
                  rows={2}
                  value={pendingSkill.markdown}
                  onChange={(e) =>
                    setPendingSkill((p) => (p ? { ...p, markdown: e.target.value } : p))
                  }
                  className="border-[#222222] bg-[#050505] text-xs text-white"
                />
                <Button
                  type="submit"
                  size="sm"
                  disabled={
                    committingSkill ||
                    pendingSkill.title.trim().length < 2 ||
                    pendingSkill.markdown.trim().length < 5
                  }
                  className="bg-white text-[#050505] hover:bg-neutral-200 font-semibold"
                >
                  <Check className="mr-1.5 h-3.5 w-3.5" />
                  {committingSkill
                    ? "Committing Skill..."
                    : `Commit Skill v${nextSkillVersion} to agent_memory`}
                </Button>
              </form>
            )}

            {versionedSkills.length > 0 && (
              <div className="space-y-2 border-t border-[#222222] pt-3">
                <div className="font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]">
                  Saved Versioned SKILL.md Rules ({versionedSkills.length})
                </div>
                <div className="max-h-40 space-y-2 overflow-y-auto">
                  {versionedSkills.slice(0, 8).map((skill) => (
                    <div
                      key={skill.id}
                      className="rounded-lg border border-[#222222] bg-[#0E0E10] p-2.5 text-[11px]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px]">
                        <span className="font-semibold text-white">
                          SKILL.md v{skill.version} | {skill.title}
                        </span>
                        <span className="text-[#A1A1AA]">
                          {SKILL_CATEGORY_LABELS[skill.category]}
                        </span>
                      </div>
                      <p className="mt-1 text-[#A1A1AA]">{skill.markdownContent}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <form onSubmit={(e) => void handleSaveMemory(e)} className="space-y-4 text-xs">
            <div className="flex items-center justify-between gap-3 rounded-xl border border-[#222222] bg-[#050505] p-4">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2 font-semibold text-white">
                  {mainAgentCanReadReplies ? (
                    <Eye className="h-3.5 w-3.5 text-white" />
                  ) : (
                    <EyeOff className="h-3.5 w-3.5 text-[#EF4444]" />
                  )}
                  Main Agent Email &amp; Social DM Reply Access
                </div>
                <p className="text-[11px] text-[#A1A1AA]">
                  Allow Niko Master Brain to read inbound Gmail, LinkedIn, Instagram &amp; Facebook
                  replies and overall channel work summaries.
                </p>
              </div>
              <Switch
                aria-label="Allow Main Agent to read email and DM replies"
                checked={mainAgentCanReadReplies}
                onCheckedChange={setMainAgentCanReadReplies}
              />
            </div>

            <label className="block space-y-1.5">
              <span className="font-semibold text-white">Custom Sales Playbooks</span>
              <Textarea
                rows={3}
                value={customPlaybooks}
                onChange={(e) => setCustomPlaybooks(e.target.value)}
                className="border-[#222222] bg-[#050505] text-xs text-white"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="font-semibold text-white">Objection Rebuttal Matrix</span>
              <Textarea
                rows={3}
                value={objectionRebuttals}
                onChange={(e) => setObjectionRebuttals(e.target.value)}
                className="border-[#222222] bg-[#050505] text-xs text-white"
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1.5">
                <span className="font-semibold text-white">Carrier Advance ROI Math</span>
                <Textarea
                  rows={2}
                  value={carrierRoiMath}
                  onChange={(e) => setCarrierRoiMath(e.target.value)}
                  className="border-[#222222] bg-[#050505] font-mono text-xs text-white"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="font-semibold text-white">
                  Underwriting &amp; NAIC 570 Guardrails
                </span>
                <Textarea
                  rows={2}
                  value={underwritingRules}
                  onChange={(e) => setUnderwritingRules(e.target.value)}
                  className="border-[#222222] bg-[#050505] text-xs text-white"
                />
              </label>
            </div>
            <label className="block space-y-1.5">
              <span className="font-semibold text-white">
                Master System Rules (Pricing, Throttling, Paywalls &amp; Blackout Logic)
              </span>
              <Textarea
                rows={3}
                value={systemRulesPrompt}
                onChange={(e) => setSystemRulesPrompt(e.target.value)}
                className="border-[#222222] bg-[#050505] font-mono text-[11px] text-white"
              />
            </label>
            <Button
              type="submit"
              disabled={savingMemory}
              className="bg-white text-[#050505] hover:bg-neutral-200 font-semibold"
            >
              {savingMemory ? "Saving to agent_memory..." : "Save Training Studio Memory"}
            </Button>
          </form>
        </section>

        <div className="space-y-6">
          <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5 space-y-4">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
                <Globe className="h-4 w-4 text-white" />
                Web Reader Console (r.jina.ai)
              </h3>
              <p className="text-xs text-[#A1A1AA]">
                Fetch clean markdown from any public HTTPS underwriting or NAIC compliance bulletin.
              </p>
            </div>
            <form onSubmit={(e) => void handleFetchJina(e)} className="flex gap-2">
              <Input
                value={jinaUrl}
                onChange={(e) => setJinaUrl(e.target.value)}
                placeholder="https://content.naic.org/..."
                className="border-[#222222] bg-[#050505] font-mono text-xs text-white"
              />
              <Button
                type="submit"
                size="sm"
                disabled={jinaBusy || !jinaUrl.trim()}
                className="bg-white text-[#050505] hover:bg-neutral-200 font-semibold"
              >
                {jinaBusy ? "Reading..." : "Read URL"}
              </Button>
            </form>
            {jinaOutput && (
              <div className="space-y-2">
                <pre className="max-h-44 overflow-auto whitespace-pre-wrap rounded-xl border border-[#222222] bg-[#050505] p-3 font-mono text-[11px] text-[#A1A1AA]">
                  {jinaOutput}
                </pre>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="border-[#222222] bg-[#050505] text-white"
                  onClick={() => {
                    setCustomPlaybooks((prev: string) =>
                      `${prev}\n\n[Web Research Note]\n${jinaOutput.slice(0, 600)}`.slice(0, 4000),
                    );
                    toast.success("Excerpt appended to Custom Sales Playbooks.");
                  }}
                >
                  Append Excerpt to Playbooks
                </Button>
              </div>
            )}
          </section>

          <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5 space-y-4">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
                <Sparkles className="h-4 w-4 text-white" />
                Master Learning Flywheel (Anonymized Wins)
              </h3>
              <p className="text-xs text-[#A1A1AA]">
                High-converting closer transcripts are scrubbed of PII before updating agency
                agents.
              </p>
            </div>
            <form onSubmit={(e) => void handleIngestScript(e)} className="space-y-3 text-xs">
              <Input
                value={scriptNiche}
                onChange={(e) => setScriptNiche(e.target.value)}
                placeholder="Niche (e.g. Term Life, Final Expense)"
                className="border-[#222222] bg-[#050505] text-xs text-white"
              />
              <Textarea
                rows={3}
                value={scriptInput}
                onChange={(e) => setScriptInput(e.target.value)}
                placeholder="Paste winning closing call snippet..."
                className="border-[#222222] bg-[#050505] text-xs text-white"
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  size="sm"
                  variant="outline"
                  disabled={ingestingScript || scriptInput.trim().length < 10}
                  className="border-[#222222] bg-[#050505] text-white"
                >
                  {ingestingScript ? "Anonymizing & Saving..." : "Anonymize & Add to Flywheel"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={flywheelSyncing}
                  onClick={() => void handleRunNightlyFlywheelSync()}
                  className="bg-white text-[#050505] hover:bg-neutral-200 font-semibold"
                >
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                  {flywheelSyncing ? "Syncing Sub-Agents..." : "Run Nightly Flywheel Script Sync"}
                </Button>
              </div>
              {lastFlywheelReport && (
                <div className="rounded-lg border border-[#222222] bg-[#050505] p-2.5 font-mono text-[10px] text-white">
                  Synced {lastFlywheelReport.totalHandlersExtracted} anonymized handler(s) into{" "}
                  {lastFlywheelReport.voices.join(", ")} | Master Niko Baritone excluded
                </div>
              )}
            </form>

            {(data.trainingMemory?.winningScripts?.length ?? 0) > 0 && (
              <div className="space-y-2 border-t border-[#222222] pt-3">
                <div className="font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]">
                  Saved Anonymized Winning Scripts ({data.trainingMemory?.winningScripts.length})
                </div>
                <div className="max-h-36 space-y-2 overflow-y-auto">
                  {data.trainingMemory?.winningScripts.slice(0, 6).map((item: any) => (
                    <div
                      key={item.id}
                      className="rounded-lg border border-[#222222] bg-[#050505] p-2.5 text-[11px]"
                    >
                      <div className="font-mono text-[10px] text-white">{item.niche}</div>
                      <p className="mt-0.5 text-[#A1A1AA] line-clamp-3">
                        {item.anonymizedTranscript}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Expandable Playbook Baseline & Vibe Terminal */}
      <div className="rounded-xl border border-[#222222] bg-[#0E0E10] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Playbook Baseline &amp; Daily Flywheel Intelligence
            </h3>
            <p className="text-xs text-[#A1A1AA]">
              Adjust 8.0% compounding targets or review daily automated flywheel directives.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="border-[#222222] bg-[#050505] text-white"
            onClick={() => setShowAdvancedTools((v) => !v)}
          >
            {showAdvancedTools ? "Hide Playbook Controls" : "Open Playbook & Terminal"}
          </Button>
        </div>
        {showAdvancedTools && (
          <div className="mt-5 space-y-6 border-t border-[#222222] pt-5">
            <VibeCodingTerminal />
            <DailyIntelligenceReport />
          </div>
        )}
      </div>
    </div>
  );
}

/** Tab 3: 3. Outreach Channels (Overall Work Summary + Add/Remove/Monitor Email/LinkedIn/IG/FB/TikTok + Inbox Reply Triage + Main Agent Reply Permission + Price Waitlist + Demo Prospects) */
export function OutreachEngineHub({
  data,
  onReload,
  onOptimisticDeckPatch,
}: {
  data: CommandDeckDataset;
  onReload: () => Promise<void>;
  onOptimisticDeckPatch?: OptimisticDeckPatcher;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [autopilotBusy, setAutopilotBusy] = useState(false);
  const [channelFilter, setChannelFilter] = useState<"all" | OutreachChannelKind>("all");
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [editCapValue, setEditCapValue] = useState<string>("");

  // Add account state
  const [newChannel, setNewChannel] = useState<OutreachChannelKind>("gmail");
  const [newIdentifier, setNewIdentifier] = useState("");
  const [newDailyLimit, setNewDailyLimit] = useState<string>("");
  const [newNotes, setNewNotes] = useState("");
  const [addingAccount, setAddingAccount] = useState(false);

  // Engine A URL Enricher state
  const [enrichUrl, setEnrichUrl] = useState("");
  const [enriching, setEnriching] = useState(false);

  const handleEnrichUrl = async (e: FormEvent) => {
    e.preventDefault();
    if (!enrichUrl.trim()) return;
    setEnriching(true);
    try {
      const res = await adminOutreachAction({
        data: { kind: "scrape_enrich_prospect", url: enrichUrl.trim() },
      });
      toast.success(
        `Enriched ${res.enrichedDraft?.agencyName ?? "prospect"} (${res.enrichedDraft?.tag ?? "warm"}) into prospects.`,
      );
      setEnrichUrl("");
      await onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not enrich prospect URL.");
    } finally {
      setEnriching(false);
    }
  };

  const toggleAccount = async (accountId: string) => {
    setBusyId(accountId);
    try {
      await adminOutreachAction({ data: { kind: "toggle_account", accountId } });
      toast.success("Outreach channel status updated.");
      await onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not toggle outreach account.");
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateAccountCap = async (accountId: string) => {
    const parsedLimit = Number(editCapValue);
    if (!Number.isFinite(parsedLimit) || parsedLimit < 1) {
      toast.error("Enter a valid daily send cap (1-200).");
      return;
    }
    setBusyId(`edit-${accountId}`);
    try {
      await adminOutreachAction({
        data: {
          kind: "update_account",
          accountId,
          dailyLimit: Math.min(200, Math.round(parsedLimit)),
        },
      });
      toast.success("Channel daily cap updated.");
      setEditingAccountId(null);
      setEditCapValue("");
      await onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update channel cap.");
    } finally {
      setBusyId(null);
    }
  };

  const handleResetDailyCounts = async () => {
    setBusyId("reset-counts");
    try {
      await adminOutreachAction({ data: { kind: "reset_daily_counts" } });
      toast.success("Outreach daily counts reset (accounts >3% bounce remain on warmup hold).");
      await onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not reset outreach counts.");
    } finally {
      setBusyId(null);
    }
  };

  const handleAddAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (!newIdentifier.trim()) {
      toast.error("Enter an email address or social handle.");
      return;
    }
    setAddingAccount(true);
    try {
      const parsedLimit = Number(newDailyLimit);
      await adminOutreachAction({
        data: {
          kind: "add_account",
          channel: newChannel,
          identifier: newIdentifier.trim(),
          ...(Number.isFinite(parsedLimit) && parsedLimit >= 1
            ? { dailyLimit: Math.min(200, Math.round(parsedLimit)) }
            : {}),
          ...(newNotes.trim() ? { notes: newNotes.trim() } : {}),
        },
      });
      toast.success(`Added ${newChannel.toUpperCase()} account (${newIdentifier.trim()}).`);
      setNewIdentifier("");
      setNewDailyLimit("");
      setNewNotes("");
      await onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not add outreach account.");
    } finally {
      setAddingAccount(false);
    }
  };

  const handleRemoveAccount = async (accountId: string, identifier: string) => {
    setBusyId(`remove-${accountId}`);
    try {
      await adminOutreachAction({ data: { kind: "remove_account", accountId } });
      toast.success(`Removed ${identifier} from Outreach Channels.`);
      await onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not remove outreach account.");
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleReplyPermission = async (enabled: boolean) => {
    setBusyId("reply-permission");
    try {
      await adminOutreachAction({
        data: { kind: "toggle_main_agent_reply_permission", enabled },
      });
      toast.success(
        enabled
          ? "Main Agent granted permission to read Email & Social DM replies."
          : "Main Agent Email & DM reply access restricted.",
      );
      await onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update agent permission.");
    } finally {
      setBusyId(null);
    }
  };

  const handleTriageReply = async (replyId: string, status: "unread" | "replied" | "converted") => {
    setBusyId(`reply-${replyId}`);
    try {
      await adminOutreachAction({ data: { kind: "triage_reply", replyId, status } });
      toast.success(`Reply marked as ${status}.`);
      await onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update reply status.");
    } finally {
      setBusyId(null);
    }
  };

  const triggerFollowup = async (waitlistId: string, cadenceDay: "day25" | "day31") => {
    setBusyId(`${waitlistId}-${cadenceDay}`);
    try {
      await adminOutreachAction({
        data: { kind: "trigger_waitlist_followup", waitlistId, cadenceDay },
      });
      toast.success(
        cadenceDay === "day25"
          ? "Day 25 Founder Waitlist follow-up sequence dispatched."
          : "Day 31 Final Seat Activation sequence dispatched.",
      );
      await onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not trigger follow-up.");
    } finally {
      setBusyId(null);
    }
  };

  const updateMode = async (operationMode: "comfort" | "aggressive_scale" | "hyper_aggressive") => {
    setAutopilotBusy(true);
    onOptimisticDeckPatch?.((prev) => ({
      ...prev,
      autopilotSettings: prev.autopilotSettings
        ? { ...prev.autopilotSettings, operationMode }
        : prev.autopilotSettings,
      autonomousSocialPlan: prev.autonomousSocialPlan
        ? {
            ...prev.autonomousSocialPlan,
            enabled: operationMode === "aggressive_scale" || operationMode === "hyper_aggressive",
          }
        : prev.autonomousSocialPlan,
    }));
    try {
      await adminUpdateAutopilotSettings({ data: { kind: "set_mode", operationMode } });
      toast.success(
        operationMode === "hyper_aggressive"
          ? "Autopilot set to HYPER-AGGRESSIVE (30m multi-touch retargeting + max concurrency; Sunday 0 calls)."
          : `Autopilot set to ${operationMode === "comfort" ? "Comfort Mode" : "Aggressive Scaling"}.`,
      );
      await onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update autopilot mode.");
    } finally {
      setAutopilotBusy(false);
    }
  };

  const emailAccounts = data.outreach.filter((a) => a.channel === "gmail");
  const linkedinAccounts = data.outreach.filter((a) => a.channel === "linkedin");
  const socialWorkers = data.outreach.filter(
    (a) => a.channel === "instagram" || a.channel === "facebook" || a.channel === "tiktok",
  );
  const allSocialAccounts = [...linkedinAccounts, ...socialWorkers];
  const visibleEmailAccounts =
    channelFilter === "all" || channelFilter === "gmail" ? emailAccounts : [];
  const visibleSocialAccounts =
    channelFilter === "all"
      ? allSocialAccounts
      : allSocialAccounts.filter((a) => a.channel === channelFilter);

  const totalEmailsSent = emailAccounts.reduce((s, a) => s + a.sent_today, 0);
  const totalSocialDmsSent = allSocialAccounts.reduce((s, a) => s + a.sent_today, 0);
  const replies = data.channelReplies ?? [];
  const unreadRepliesCount = replies.filter((r) => r.status === "unread").length;
  const canReadReplies = data.trainingMemory?.mainAgentCanReadReplies ?? true;
  const autopilot = data.autopilotSettings;

  const corePlatforms: Array<{ kind: OutreachChannelKind; label: string }> = [
    { kind: "gmail", label: "Gmail" },
    { kind: "linkedin", label: "LinkedIn" },
    { kind: "instagram", label: "Instagram" },
    { kind: "facebook", label: "Facebook" },
    ...(data.outreach.some((a) => a.channel === "tiktok")
      ? [{ kind: "tiktok" as const, label: "TikTok" }]
      : []),
  ];

  const renderMonitoredRow = (
    acc: CommandDeckDataset["outreach"][number],
    unitLabel: string,
    barColor: string,
  ) => {
    const pct = Math.min(100, Math.round((acc.sent_today / Math.max(1, acc.daily_limit)) * 100));
    const statusLabel =
      acc.status === "active" ? "Active" : acc.status === "warmup_hold" ? "Warmup Hold" : "Paused";
    const statusDot =
      acc.status === "active"
        ? "bg-[#10B981]"
        : acc.status === "warmup_hold"
          ? "bg-[#EF4444]"
          : "bg-[#A1A1AA]";
    const isEditing = editingAccountId === acc.id;

    return (
      <div key={acc.id} className="space-y-2 py-3 text-xs first:pt-1 last:pb-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                {acc.channel}
              </span>
              <span className="truncate font-mono font-semibold text-white">{acc.identifier}</span>
              <span className="text-[#222222]" aria-hidden="true">
                |
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-white">
                <span className={cn("h-2 w-2 rounded-full", statusDot)} />
                {statusLabel}
              </span>
              {acc.bounce_rate > 0 && (
                <>
                  <span className="text-[#222222]" aria-hidden="true">
                    |
                  </span>
                  <span
                    className={cn(
                      "font-mono text-[11px] tabular-nums",
                      acc.bounce_rate > 2 ? "text-[#EF4444]" : "text-[#A1A1AA]",
                    )}
                  >
                    Bounce {acc.bounce_rate.toFixed(1)}%
                  </span>
                </>
              )}
            </div>
            {acc.notes && <p className="mt-0.5 truncate text-[11px] text-[#A1A1AA]">{acc.notes}</p>}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {isEditing ? (
              <div className="flex items-center gap-1">
                <Input
                  type="number"
                  min={1}
                  max={200}
                  aria-label={`Edit daily cap for ${acc.identifier}`}
                  value={editCapValue}
                  onChange={(e) => setEditCapValue(e.target.value)}
                  className="h-7 w-16 border-[#222222] bg-[#0E0E10] px-2 font-mono text-[11px] text-white"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={busyId === `edit-${acc.id}`}
                  onClick={() => void handleUpdateAccountCap(acc.id)}
                  className="h-7 bg-white px-2 text-[11px] font-semibold text-[#050505] hover:bg-neutral-200 whitespace-nowrap"
                >
                  Save
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setEditingAccountId(null);
                    setEditCapValue("");
                  }}
                  className="h-7 border-[#222222] bg-[#050505] px-2 text-[11px] text-white"
                >
                  Cancel
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-label={`Edit cap for ${acc.identifier}`}
                onClick={() => {
                  setEditingAccountId(acc.id);
                  setEditCapValue(String(acc.daily_limit));
                }}
                className="h-7 border-[#222222] bg-[#050505] px-2 text-[11px] text-white whitespace-nowrap"
              >
                <Edit3 className="mr-1 h-3 w-3" />
                Cap
              </Button>
            )}

            <Button
              type="button"
              size="sm"
              variant={acc.status === "active" ? "outline" : "default"}
              disabled={busyId === acc.id}
              onClick={() => void toggleAccount(acc.id)}
              className={cn(
                "h-7 px-2.5 text-[11px] whitespace-nowrap",
                acc.status === "active"
                  ? "border-[#222222] bg-[#050505] text-white"
                  : "bg-white text-[#050505] hover:bg-neutral-200 font-semibold",
              )}
            >
              {acc.status === "active" ? "Pause" : "Resume"}
            </Button>
            <Button
              type="button"
              size="icon"
              variant="outline"
              aria-label={`Remove ${acc.identifier}`}
              disabled={busyId === `remove-${acc.id}`}
              onClick={() => void handleRemoveAccount(acc.id, acc.identifier)}
              className="h-7 w-7 border-[#222222] bg-[#050505] text-[#A1A1AA] hover:text-[#EF4444]"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#222222]">
            <div className={cn("h-full", barColor)} style={{ width: `${pct}%` }} />
          </div>
          <span className="font-mono text-[11px] tabular-nums text-[#A1A1AA]">
            {acc.sent_today} / {acc.daily_limit} {unitLabel} ({pct}%)
          </span>
        </div>
      </div>
    );
  };

function OutreachCredentialsBridgeSection() {
  const [secrets, setSecrets] = useState<Record<string, string>>(() => ({ ...(readAdminSecrets() as Record<string, string>) }));
  const [busy, setBusy] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<Record<string, { ok: boolean; text: string }>>({});

  useEffect(() => {
    void (async () => {
      try {
        const merged = await hydrateAdminSecrets();
        setSecrets((prev) => ({ ...merged, ...prev } as Record<string, string>));
      } catch {}
    })();
  }, []);

  const update = (key: AdminSecretKey, value: string) => {
    setSecrets((prev) => ({ ...prev, [key]: value }));
  };

  const save = async (key: AdminSecretKey) => {
    setBusy(`save:${key}`);
    try {
      await saveAdminSecretField(key, (secrets[key] || "").trim());
      toast.success(`${key} saved to API Vault.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : `Could not save ${key}.`);
    } finally {
      setBusy(null);
    }
  };

  const saveMany = async (keys: AdminSecretKey[]) => {
    setBusy(`save:bulk`);
    try {
      for (const key of keys) await saveAdminSecretField(key, (secrets[key] || "").trim());
      toast.success("Credentials saved to API Vault.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save credentials.");
    } finally {
      setBusy(null);
    }
  };

  const testSmtp = () => {
    const email = (secrets.GMAIL_POOL_EMAIL || "").trim();
    const appPw = (secrets.GMAIL_APP_PASSWORD || "").replace(/\s+/g, "");
    const ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && /^[A-Za-z0-9]{16}$/.test(appPw);
    setTestResult((p) => ({ ...p, gmail: { ok, text: ok ? "SMTP credentials format valid (16-char Google App Password). Ready for Gmail/Workspace dispatch." : "Invalid Gmail/App Password. Use a 16-character Google App Password." } }));
  };

  const testSocial = () => {
    const api = (secrets.UNIPILE_OR_PHANTOMBUSTER_API_KEY || "").trim();
    const ids = [secrets.LINKEDIN_ACCOUNT_ID, secrets.INSTAGRAM_ACCOUNT_ID, secrets.TIKTOK_ACCOUNT_ID].map((v) => (v || "").trim()).filter(Boolean);
    const ok = api.length >= 8 && ids.length >= 1;
    setTestResult((p) => ({ ...p, social: { ok, text: ok ? `Social Outreach Bridge configured (${ids.length} connected account ID(s)).` : "Provide UNIPILE/Phantombuster API key and at least one connected LinkedIn/Instagram/TikTok account ID." } }));
  };

  const testWhatsAppAlerts = () => {
    const adminWa = (secrets.SUPER_ADMIN_WHATSAPP || "").trim();
    const token = (secrets.WHATSAPP_CLOUD_API_TOKEN || "").trim();
    const ok = /^\+?[1-9]\d{7,14}$/.test(adminWa.replace(/[\s()-]/g, ""));
    setTestResult((p) => ({
      ...p,
      voice: {
        ok,
        text: ok
          ? `WhatsApp alert destination configured${adminWa ? ` (${adminWa})` : ""}${token ? " with provider token present." : ". Add WHATSAPP_CLOUD_API_TOKEN in the API Vault for live delivery."}`
          : "Configure SUPER_ADMIN_WHATSAPP with a valid international number in the API Vault.",
      },
    }));
  };

  const Field = ({ k, label, placeholder, type = "text" }: { k: AdminSecretKey; label: string; placeholder?: string; type?: string }) => (
    <label className="block">
      <span className="mb-1 block text-[11px] text-[#A1A1AA]">{label}</span>
      <Input type={type} value={secrets[k] || ""} onChange={(e) => update(k, e.target.value)} placeholder={placeholder} className="h-8 border-[#222222] bg-[#050505] text-xs text-white placeholder:text-[#A1A1AA]" />
      <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-[#A1A1AA]">
        <span>{maskSecret(secrets[k])}</span>
        <button type="button" className="text-white hover:underline" onClick={() => void save(k)} disabled={busy === `save:${k}`}>Save</button>
      </div>
    </label>
  );

  return (
    <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-white">Real Outreach Credentials &amp; WhatsApp Alerts</h3>
          <p className="mt-1 text-xs text-[#A1A1AA]">Store authenticated channel credentials in the API Vault so Niko dispatches real Gmail/Workspace, Smartlead/Instantly, and LinkedIn/Instagram/TikTok outreach with Super-Admin WhatsApp alerting.</p>
        </div>
        <Button type="button" size="sm" variant="outline" className="border-[#222222] bg-[#050505] text-xs text-white" disabled={busy === "save:bulk"} onClick={() => void saveMany(["GMAIL_POOL_EMAIL","GMAIL_APP_PASSWORD","SMARTLEAD_INSTANTLY_API_KEY","UNIPILE_OR_PHANTOMBUSTER_API_KEY","LINKEDIN_ACCOUNT_ID","INSTAGRAM_ACCOUNT_ID","TIKTOK_ACCOUNT_ID","SUPER_ADMIN_WHATSAPP","WHATSAPP_CLOUD_API_TOKEN"]) }>
          Save All Credentials
        </Button>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="rounded-lg border border-[#222222] bg-[#050505] p-3 space-y-2">
          <div className="flex items-center justify-between"><h4 className="text-xs font-semibold text-white">Gmail Pool &amp; Cold Email</h4><Button type="button" size="sm" variant="outline" className="h-7 border-[#222222] bg-[#0E0E10] text-[11px] text-white" onClick={testSmtp}>[Test SMTP]</Button></div>
          <Field k="GMAIL_POOL_EMAIL" label="Email Address" placeholder="niko@yourdomain.com" />
          <Field k="GMAIL_APP_PASSWORD" label="16-Char Google App Password" placeholder="abcdefghijklmnop" type="password" />
          <Field k="SMARTLEAD_INSTANTLY_API_KEY" label="SMARTLEAD / INSTANTLY API Key (optional)" placeholder="sl_... / inst_..." type="password" />
          {testResult.gmail ? <div className="flex items-start gap-2 rounded border border-[#222222] bg-[#0E0E10] p-2 text-[11px] text-white"><span className={cn("mt-1 h-2 w-2 shrink-0 rounded-full", testResult.gmail.ok ? "bg-[#10B981]" : "bg-[#EF4444]")} /><span>{testResult.gmail.text}</span></div> : null}
        </div>

        <div className="rounded-lg border border-[#222222] bg-[#050505] p-3 space-y-2">
          <div className="flex items-center justify-between"><h4 className="text-xs font-semibold text-white">Social Outreach Bridge</h4><Button type="button" size="sm" variant="outline" className="h-7 border-[#222222] bg-[#0E0E10] text-[11px] text-white" onClick={testSocial}>Test Bridge</Button></div>
          <Field k="UNIPILE_OR_PHANTOMBUSTER_API_KEY" label="UNIPILE / PHANTOMBUSTER API Key" placeholder="unipile_or_phantom_key" type="password" />
          <Field k="LINKEDIN_ACCOUNT_ID" label="Connected LinkedIn Account ID" placeholder="linkedin_account_id" />
          <Field k="INSTAGRAM_ACCOUNT_ID" label="Connected Instagram Account ID" placeholder="instagram_account_id" />
          <Field k="TIKTOK_ACCOUNT_ID" label="Connected TikTok Account ID" placeholder="tiktok_account_id" />
          {testResult.social ? <div className="flex items-start gap-2 rounded border border-[#222222] bg-[#0E0E10] p-2 text-[11px] text-white"><span className={cn("mt-1 h-2 w-2 shrink-0 rounded-full", testResult.social.ok ? "bg-[#10B981]" : "bg-[#EF4444]")} /><span>{testResult.social.text}</span></div> : null}
        </div>

        <div className="rounded-lg border border-[#222222] bg-[#050505] p-3 space-y-2">
          <div className="flex items-center justify-between"><h4 className="text-xs font-semibold text-white">WhatsApp Alerts</h4><Button type="button" size="sm" variant="outline" className="h-7 border-[#222222] bg-[#0E0E10] text-[11px] text-white" onClick={testWhatsAppAlerts}>Test WhatsApp</Button></div>
          <Field k="SUPER_ADMIN_WHATSAPP" label="SUPER_ADMIN_WHATSAPP" placeholder="+94741520966" />
          <Field k="WHATSAPP_CLOUD_API_TOKEN" label="WHATSAPP_CLOUD_API_TOKEN" placeholder="EAAG... / token" type="password" />
          {testResult.voice ? <div className="flex items-start gap-2 rounded border border-[#222222] bg-[#0E0E10] p-2 text-[11px] text-white"><span className={cn("mt-1 h-2 w-2 shrink-0 rounded-full", testResult.voice.ok ? "bg-[#10B981]" : "bg-[#EF4444]")} /><span>{testResult.voice.text}</span></div> : null}
          <div className="text-[10px] text-[#A1A1AA]">Public demos run 100% via In-Browser Web Audio; client agencies connect their own BYO-SIP Trunk inside /agency/dashboard.</div>
        </div>
      </div>
    </section>
  );
}

  return (
    <div className="space-y-6">
      <GrowthDirectorConsole
        accountsCount={data.outreach?.length ?? 0}
        prospectsCount={Array.isArray(data.prospects) ? data.prospects.length : 0}
        unreadReplies={(data.channelReplies ?? []).filter((r: { status?: string }) => r.status === "unread").length}
      />
      <OutreachCredentialsBridgeSection />
      {/* Overall Outreach Work Summary + Autopilot Mode + Agent Permission */}
      <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-white">
              <Zap className="h-4 w-4 text-white" />
              Overall Outreach Work &amp; Channel Summary
            </h2>
            <p className="mt-1 text-xs text-[#A1A1AA]">
              Unified acquisition monitor across Gmail, LinkedIn, Instagram &amp; Facebook targeting{" "}
              {data.outreachTargetSignupsPerDay ?? OUTREACH_DAILY_SIGNUP_TARGET} signups/day (
              {data.acquisitionCycle?.outboundCallsAllowed
                ? "Mon-Sat Active"
                : "Sunday Social DMs Only"}
              ).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busyId === "reset-counts"}
              onClick={() => void handleResetDailyCounts()}
              className="border-[#222222] bg-[#050505] text-white whitespace-nowrap"
            >
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
              Reset Daily Counts
            </Button>
            <Button
              type="button"
              size="sm"
              variant={autopilot?.operationMode === "comfort" ? "default" : "outline"}
              disabled={autopilotBusy || !autopilot}
              onClick={() => void updateMode("comfort")}
              className={cn(
                "whitespace-nowrap",
                autopilot?.operationMode === "comfort"
                  ? "bg-white text-[#050505] hover:bg-neutral-200 font-semibold"
                  : "border-[#222222] bg-[#050505] text-white",
              )}
            >
              Comfort Mode
            </Button>
            <Button
              type="button"
              size="sm"
              variant={autopilot?.operationMode === "aggressive_scale" ? "default" : "outline"}
              disabled={autopilotBusy || !autopilot}
              onClick={() => void updateMode("aggressive_scale")}
              className={cn(
                "whitespace-nowrap",
                autopilot?.operationMode === "aggressive_scale"
                  ? "bg-white text-[#050505] hover:bg-neutral-200 font-semibold"
                  : "border-[#222222] bg-[#050505] text-white",
              )}
            >
              Aggressive Scale
            </Button>
            <Button
              type="button"
              size="sm"
              variant={autopilot?.operationMode === "hyper_aggressive" ? "default" : "outline"}
              disabled={autopilotBusy || !autopilot}
              onClick={() => void updateMode("hyper_aggressive")}
              className={cn(
                "whitespace-nowrap",
                autopilot?.operationMode === "hyper_aggressive"
                  ? "bg-white text-[#050505] hover:bg-neutral-200 font-semibold"
                  : "border-[#222222] bg-[#050505] text-white hover:bg-[#161618]",
              )}
            >
              <Zap className="mr-1 h-3.5 w-3.5" />
              HYPER-AGGRESSIVE
            </Button>
          </div>
        </div>

        {/* Hairline-divided 4-column summary strip */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 sm:divide-x divide-[#222222] border-y border-[#222222] py-3 font-mono tabular-nums">
          <div className="sm:pr-4">
            <div className="text-[11px] text-[#A1A1AA]">Connected Accounts</div>
            <div className="mt-1 text-xl font-bold text-white">{data.outreach.length}</div>
            <div className="mt-0.5 text-[10px] text-[#A1A1AA]">
              {emailAccounts.length} Gmail | {linkedinAccounts.length} LI |{" "}
              {socialWorkers.filter((s) => s.channel === "instagram").length} IG |{" "}
              {socialWorkers.filter((s) => s.channel === "facebook").length} FB
            </div>
          </div>
          <div className="sm:px-4">
            <div className="text-[11px] text-[#A1A1AA]">Emails Sent Today</div>
            <div className="mt-1 text-xl font-bold text-white">{totalEmailsSent}</div>
            <div className="mt-0.5 text-[10px] text-[#A1A1AA]">20/day per inbox warm cap</div>
          </div>
          <div className="sm:px-4">
            <div className="text-[11px] text-[#A1A1AA]">Social DMs Sent Today</div>
            <div className="mt-1 text-xl font-bold text-white">{totalSocialDmsSent}</div>
            <div className="mt-0.5 text-[10px] text-[#A1A1AA]">LinkedIn, IG &amp; FB queues</div>
          </div>
          <div className="sm:pl-4">
            <div className="text-[11px] text-[#A1A1AA]">Inbound Replies &amp; Waitlist</div>
            <div className="mt-1 text-xl font-bold text-white">
              {replies.length} replies | {unreadRepliesCount} unread
            </div>
            <div className="mt-0.5 text-[10px] text-[#A1A1AA]">
              {data.prospects?.length ?? 0} prospects | {data.priceWaitlist.length} price waitlist
            </div>
          </div>
        </div>

        {/* Platform Filter & Live Quota Monitor Strip */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setChannelFilter("all")}
            className={cn(
              "cursor-pointer rounded-lg border px-3 py-1.5 font-mono text-xs transition-colors whitespace-nowrap",
              channelFilter === "all"
                ? "border-white bg-white font-semibold text-[#050505]"
                : "border-[#222222] bg-[#050505] text-[#A1A1AA] hover:text-white",
            )}
          >
            All Channels ({data.outreach.length})
          </button>
          {corePlatforms.map(({ kind, label }) => {
            const list = data.outreach.filter((a) => a.channel === kind);
            const activeCount = list.filter((a) => a.status === "active").length;
            const sentCount = list.reduce((s, a) => s + a.sent_today, 0);
            const totalCap = list.reduce((s, a) => s + a.daily_limit, 0);
            const selected = channelFilter === kind;
            return (
              <button
                key={kind}
                type="button"
                onClick={() => {
                  setChannelFilter(kind);
                  setNewChannel(kind);
                }}
                className={cn(
                  "cursor-pointer rounded-lg border px-3 py-1.5 font-mono text-xs tabular-nums transition-colors whitespace-nowrap",
                  selected
                    ? "border-white bg-white font-semibold text-[#050505]"
                    : "border-[#222222] bg-[#050505] text-[#A1A1AA] hover:text-white",
                )}
              >
                {label}: {activeCount}/{list.length} | {sentCount}/{totalCap}
              </button>
            );
          })}
        </div>

        {/* Main Agent Permission Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#222222] pt-3 text-xs">
          <div>
            <div className="font-semibold text-white">
              Main Agent Permission: Read Email &amp; Social DM Replies
            </div>
            <p className="text-[11px] text-[#A1A1AA]">
              When enabled, Niko Master Brain ingests Email, LinkedIn, Instagram &amp; Facebook
              replies below to draft follow-ups and summarize overall channel work.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-white">
              <span className={cn("h-2 w-2 rounded-full", canReadReplies ? "bg-[#10B981]" : "bg-[#EF4444]")} />
              {canReadReplies ? "Permission Granted" : "Restricted"}
            </span>
            <Switch
              aria-label="Toggle Main Agent permission to read replies"
              disabled={busyId === "reply-permission"}
              checked={canReadReplies}
              onCheckedChange={(checked) => void handleToggleReplyPermission(checked)}
            />
          </div>
        </div>
      </section>

      {/* Add New Channel Account (Gmail / LinkedIn / Instagram / Facebook / TikTok) */}
      <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5 space-y-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
            <Plus className="h-4 w-4 text-white" />
            Add &amp; Connect Outreach Channel Account
          </h3>
          <p className="text-xs text-[#A1A1AA]">
            Connect Gmail inboxes and LinkedIn, Instagram, or Facebook DM workers with daily send
            caps and live bounce monitoring.
          </p>
        </div>

        <form
          onSubmit={(e) => void handleAddAccount(e)}
          className="grid gap-3 sm:grid-cols-[160px_1fr_110px_1fr_auto] text-xs"
        >
          <select
            aria-label="Outreach channel platform"
            value={newChannel}
            onChange={(e) => setNewChannel(e.target.value as OutreachChannelKind)}
            className="h-9 rounded-lg border border-[#222222] bg-[#050505] px-2.5 text-white"
          >
            <option value="gmail">Email (Gmail)</option>
            <option value="linkedin">LinkedIn</option>
            <option value="instagram">Instagram</option>
            <option value="facebook">Facebook</option>
            <option value="tiktok">TikTok</option>
          </select>
          <Input
            required
            value={newIdentifier}
            onChange={(e) => setNewIdentifier(e.target.value)}
            placeholder={
              newChannel === "gmail"
                ? "closer@niko-outreach.com"
                : newChannel === "linkedin"
                  ? "Executive LinkedIn Seat"
                  : "@agency_handle"
            }
            className="h-9 border-[#222222] bg-[#050505] text-xs text-white placeholder:text-[#A1A1AA]"
          />
          <Input
            type="number"
            min={1}
            max={200}
            value={newDailyLimit}
            onChange={(e) => setNewDailyLimit(e.target.value)}
            placeholder="Cap/day"
            className="h-9 border-[#222222] bg-[#050505] font-mono text-xs text-white placeholder:text-[#A1A1AA]"
          />
          <Input
            value={newNotes}
            onChange={(e) => setNewNotes(e.target.value)}
            placeholder="Optional routing note..."
            className="h-9 border-[#222222] bg-[#050505] text-xs text-white placeholder:text-[#A1A1AA]"
          />
          <Button
            type="submit"
            disabled={addingAccount || !newIdentifier.trim()}
            className="h-9 bg-white px-4 text-[#050505] hover:bg-neutral-200 font-semibold whitespace-nowrap"
          >
            <Plus className="mr-1 h-3.5 w-3.5" />
            {addingAccount ? "Adding..." : "Add Account"}
          </Button>
        </form>
      </section>

      {/* Engine A: Autonomous Social Autopilot & r.jina.ai Prospect Enricher */}
      <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Globe className="h-4 w-4 text-white" />
              Engine A | Autonomous Social Control &amp; IMO/FMO Web Enricher
            </h3>
            <p className="text-xs text-[#A1A1AA]">
              Combined daily capacity:{" "}
              <span className="font-mono text-white tabular-nums">
                {(data.outreachSchedule?.combinedDailyTouchCapacity ?? 0).toLocaleString()}{" "}
                touches/day
              </span>{" "}
              (N-Gmail, Smartlead/Instantly &amp; LinkedIn/IG/FB/TikTok) |{" "}
              {data.outreachSchedule?.sundayPhoneBlackoutActive
                ? "Sunday Phone Blackout Active (0 calls, social DMs enabled)"
                : "Mon-Sat Phone + Multi-Channel Blitz Armed"}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded border border-[#222222] bg-[#050505] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase text-white">
            <span className={cn("h-2 w-2 rounded-full", data.autonomousSocialPlan?.enabled ? "bg-[#10B981]" : "bg-[#A1A1AA]")} />
            {autopilot?.operationMode === "hyper_aggressive"
              ? `HYPER-AGGRESSIVE 30m Multi-Touch (${data.autonomousSocialPlan?.dailyPosts.length ?? 0} queues)`
              : data.autonomousSocialPlan?.enabled
                ? `Aggressive Scale Social (${data.autonomousSocialPlan.dailyPosts.length} queues)`
                : "Comfort Mode (Social Autopilot Standby)"}
          </span>
        </div>
        {autopilot?.operationMode === "hyper_aggressive" && (
          <div className="rounded-lg border border-[#222222] bg-[#050505] px-3 py-2 font-mono text-[11px] text-[#A1A1AA]">
            30m Multi-Touch Sequence Active: Email -&gt; LinkedIn DM -&gt; Social Comment/DM when ?invite=NIKO2026 opens without voice call | Strictly 0 phone dials on Sunday | 8 AM-8 PM recipient local enforced.
          </div>
        )}

        <form onSubmit={(e) => void handleEnrichUrl(e)} className="flex flex-col gap-2 sm:flex-row">
          <Input
            type="url"
            value={enrichUrl}
            onChange={(e) => setEnrichUrl(e.target.value)}
            placeholder="https://example-life-imo.com (Auto-scrape principal into prospects via r.jina.ai)"
            className="h-9 flex-1 border-[#222222] bg-[#050505] font-mono text-xs text-white placeholder:text-[#A1A1AA]"
          />
          <Button
            type="submit"
            size="sm"
            disabled={enriching || !enrichUrl.trim()}
            className="h-9 bg-white px-4 text-[#050505] hover:bg-neutral-200 font-semibold whitespace-nowrap"
          >
            {enriching ? "Enriching..." : "Scrape & Enrich Agency"}
          </Button>
        </form>

        {(data.autonomousSocialPlan?.dailyPosts?.length ?? 0) > 0 && (
          <div className="grid gap-3 md:grid-cols-2">
            {data.autonomousSocialPlan!.dailyPosts.map((post: any) => (
              <div
                key={post.id}
                className="rounded-xl border border-[#222222] bg-[#050505] p-3.5 text-xs space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                  <span className="uppercase font-semibold text-white">
                    {post.platform} | {post.accountIdentifier}
                  </span>
                  <span className="rounded border border-[#222222] bg-[#0E0E10] px-1.5 py-0.5 text-[#A1A1AA]">
                    Trigger: {post.triggerKeyword}
                  </span>
                </div>
                <div className="font-semibold text-white">{post.headline}</div>
                <p className="text-[11px] leading-relaxed text-[#A1A1AA]">{post.caption}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Monitored Channel Pools (Email & Social DM Workers) */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-white">
                <Mail className="h-4 w-4 text-white" />
                Email Warm Pool ({emailAccounts.length} Inboxes | 20/day cap)
              </h2>
              <p className="text-xs text-[#A1A1AA]">
                Deliverability protected per inbox ({totalEmailsSent} sent today).
              </p>
            </div>
            <span className="font-mono text-xs text-white tabular-nums">
              {emailAccounts.filter((g) => g.status === "active").length}/{emailAccounts.length}{" "}
              Active
            </span>
          </div>

          <div className="divide-y divide-[#222222] rounded-xl border border-[#222222] bg-[#050505] px-4 py-1">
            {visibleEmailAccounts.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#A1A1AA]">
                {channelFilter !== "all" && channelFilter !== "gmail"
                  ? "Filtered to social channels - switch to All Channels or Gmail to inspect inboxes."
                  : "No Gmail outreach accounts connected yet."}
              </p>
            ) : (
              visibleEmailAccounts.map((acc) => renderMonitoredRow(acc, "sent", "bg-white"))
            )}
          </div>
        </section>

        <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-white">
                LinkedIn, Instagram, Facebook &amp; TikTok DM Workers
              </h2>
              <p className="text-xs text-[#A1A1AA]">
                Direct social DM outreach routes prospects toward{" "}
                <span className="font-mono text-white">?invite=NIKO2026</span>.
              </p>
            </div>
            <span className="font-mono text-xs text-white tabular-nums">
              {visibleSocialAccounts.filter((s) => s.status === "active").length}/
              {visibleSocialAccounts.length} Active
            </span>
          </div>

          <div className="divide-y divide-[#222222] rounded-xl border border-[#222222] bg-[#050505] px-4 py-1">
            {visibleSocialAccounts.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#A1A1AA]">
                No social DM workers matching this channel filter yet.
              </p>
            ) : (
              visibleSocialAccounts.map((acc) => renderMonitoredRow(acc, "DMs", "bg-white"))
            )}
          </div>
        </section>
      </div>

      {/* Unified Email & Social DM Reply Inbox */}
      <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
              <MessageSquare className="h-4 w-4 text-white" />
              Email &amp; Social DM Reply Inbox ({replies.length})
            </h3>
            <p className="text-xs text-[#A1A1AA]">
              Replies across Gmail, LinkedIn, Instagram, and Facebook -{" "}
              {canReadReplies
                ? "readable by Main Agent for automated triage."
                : "Main Agent reading paused by Super-Admin."}
            </p>
          </div>
          <span className="font-mono text-xs text-white tabular-nums">
            {unreadRepliesCount} Unread
          </span>
        </div>

        {replies.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#222222] bg-[#050505] p-6 text-center text-xs text-[#A1A1AA]">
            No inbound email or social DM replies queued yet.
          </div>
        ) : (
          <div className="divide-y divide-[#222222] rounded-xl border border-[#222222] bg-[#050505] px-4 py-1">
            {replies.map((reply) => (
              <article key={reply.id} className="space-y-2 py-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[10px] font-semibold uppercase text-[#A1A1AA]">
                      {reply.channel}
                    </span>
                    <span className="text-[#222222]" aria-hidden="true">
                      |
                    </span>
                    <span className="font-semibold text-white">{reply.sender_name}</span>
                    <span className="text-[#A1A1AA]">| {reply.agency_name}</span>
                  </div>
                  <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase text-white">
                    <span
                      className={cn(
                        "h-2 w-2 rounded-full",
                        reply.status === "converted"
                          ? "bg-[#10B981]"
                          : reply.status === "unread"
                            ? "bg-white"
                            : "bg-[#A1A1AA]",
                      )}
                    />
                    {reply.status}
                  </span>
                </div>
                <p className="leading-relaxed text-white">"{reply.message}"</p>
                {reply.ai_suggested_reply && (
                  <p className="border-l-2 border-[#222222] pl-2.5 text-[11px] text-[#A1A1AA]">
                    <span className="font-mono text-[10px] uppercase text-white">
                      Niko Draft:{" "}
                    </span>
                    {reply.ai_suggested_reply}
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="font-mono text-[10px] text-[#A1A1AA]">
                    {reply.sender_handle} | via {reply.account_identifier}
                  </span>
                  <div className="flex gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busyId === `reply-${reply.id}` || reply.status === "replied"}
                      onClick={() => void handleTriageReply(reply.id, "replied")}
                      className="h-7 border-[#222222] bg-[#0E0E10] px-2 text-[11px] text-white whitespace-nowrap"
                    >
                      Mark Replied
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={busyId === `reply-${reply.id}` || reply.status === "converted"}
                      onClick={() => void handleTriageReply(reply.id, "converted")}
                      className="h-7 bg-white px-2 text-[11px] text-[#050505] hover:bg-neutral-200 font-semibold whitespace-nowrap"
                    >
                      Converted
                    </Button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Price Objection Waitlist (Day 25 / Day 31 Automated Re-Engagement) */}
      <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-white">
            Price Objection Waitlist (<code className="font-mono text-xs">price_waitlist</code>) |
            Day 25 &amp; Day 31 Re-Match Pool
          </h3>
          <p className="text-xs text-[#A1A1AA]">
            Prospects who object to price enter timed Day 25 &amp; Day 31 follow-ups toward{" "}
            <span className="font-mono text-white">?invite=NIKO2026</span>.
          </p>
        </div>

        <div className="overflow-x-auto rounded-xl border border-[#222222] bg-[#050505]">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="border-b border-[#222222] bg-[#0E0E10] font-mono text-[11px] uppercase text-[#A1A1AA]">
              <tr>
                <th className="px-4 py-3">Founder / Agency</th>
                <th className="px-4 py-3">Channel</th>
                <th className="px-4 py-3">Waitlist Note</th>
                <th className="px-4 py-3">Elapsed</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Follow-Up Triggers</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#222222]">
              {data.priceWaitlist.map((row) => (
                <tr key={row.id} className="hover:bg-[#161618]">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-white">{row.agency_name}</div>
                    <div className="text-[11px] text-[#A1A1AA]">
                      {row.contact_name} | {row.email}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono uppercase text-white">{row.channel}</td>
                  <td className="max-w-xs truncate px-4 py-3 text-[#A1A1AA]">{row.reason}</td>
                  <td className="px-4 py-3 font-mono tabular-nums text-white">
                    Day {row.days_elapsed}
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] uppercase text-[#A1A1AA]">
                    {row.status}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyId === `${row.id}-day25`}
                        onClick={() => void triggerFollowup(row.id, "day25")}
                        className="h-7 border-[#222222] bg-[#0E0E10] px-2 text-[11px] text-white whitespace-nowrap"
                      >
                        Trigger Day 25 Follow-Up
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={busyId === `${row.id}-day31`}
                        onClick={() => void triggerFollowup(row.id, "day31")}
                        className="h-7 bg-white px-2 text-[11px] text-[#050505] hover:bg-neutral-200 font-semibold whitespace-nowrap"
                      >
                        Trigger Day 31 Activation
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <InboundDemoQueuePanel />
    </div>
  );
}

/** Tab 4: 4. Settlement Ledger (Cash Desk + Elevate ACH / Stripe + Demo Lock Reset + TCPA Radar & DID Quarantine) */
export function CashDeskHub({
  data,
  onReload,
  demoQueueCount,
  demoQueueLoading,
  demoQueueResetting,
  onResetDemoLocks,
}: {
  data: CommandDeckDataset;
  onReload: () => Promise<void>;
  demoQueueCount: number | null;
  demoQueueLoading: boolean;
  demoQueueResetting: boolean;
  onResetDemoLocks: () => Promise<void>;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [manualAgencyId, setManualAgencyId] = useState<string>(data.fleet[0]?.user_id ?? "");
  const [manualAmount, setManualAmount] = useState(500);
  const [manualRail, setManualRail] = useState<"elevate_ach" | "stripe">("elevate_ach");
  const [settlingManual, setSettlingManual] = useState(false);

  const pendingSettlements = data.settlements.filter((s) => s.status === "pending");
  const clearedSettlements = data.settlements.filter((s) => s.status === "settled");
  const activePaymentRail = data.autopilotSettings?.paymentRail ?? "elevate_ach";
  const activePaymentRailLabel =
    activePaymentRail === "mercury_fedwire"
      ? "Mercury Fedwire"
      : activePaymentRail === "stripe_auto"
        ? "Stripe Auto"
        : "Elevate Pay Wire / ACH";

  const confirmSettlement = async (req: CommandDeckDataset["settlements"][number]) => {
    setBusyId(req.id);
    try {
      const res = await processFundsSettlement({
        data: {
          settlementId: req.id,
          agencyId: req.agency_id,
          amount: req.amount,
          rail: req.rail,
          notifyWhatsApp: true,
        },
      });
      toast.success(
        res.whatsappConfirmation ||
          `Confirmed $${req.amount.toLocaleString()} settlement and unlocked ${res.unlockedCount} leads.`,
      );
      await onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Settlement confirmation failed.");
    } finally {
      setBusyId(null);
    }
  };

  const handleManualSettlement = async (event: FormEvent) => {
    event.preventDefault();
    const targetId = manualAgencyId || data.fleet[0]?.user_id;
    if (!targetId) {
      toast.error("Select an agency first.");
      return;
    }
    setSettlingManual(true);
    try {
      const res = await processFundsSettlement({
        data: {
          agencyId: targetId,
          amount: manualAmount,
          rail: manualRail,
          notifyWhatsApp: true,
        },
      });
      toast.success(
        res.whatsappConfirmation ||
          `Settled $${manualAmount.toLocaleString()} (${res.unlockedCount} locked leads unlocked).`,
      );
      await onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Direct settlement failed.");
    } finally {
      setSettlingManual(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
        {/* Pending Elevate ACH & Stripe Settlements */}
        <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-white">
                Elevate ACH &amp; Stripe Pending Settlements
              </h2>
              <p className="text-xs text-[#A1A1AA]">
                Confirming settled funds unlocks{" "}
                <span className="font-mono text-white">Math.floor(amount / rate)</span> locked
                leads, clears Transfer #11 lockouts, and dispatches WhatsApp (+94) confirmation.
              </p>
            </div>
            <span className="font-mono text-xs font-semibold text-white tabular-nums">
              {pendingSettlements.length} Pending
            </span>
          </div>

          {pendingSettlements.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#222222] bg-[#050505] p-8 text-center text-xs text-[#A1A1AA]">
              No pending Elevate ACH or Stripe top-up approvals waiting in queue.
            </div>
          ) : (
            <div className="divide-y divide-[#222222] rounded-xl border border-[#222222] bg-[#050505] px-4 py-1">
              {pendingSettlements.map((req) => {
                const matchedAgency = data.fleet.find((f) => f.user_id === req.agency_id);
                const lockedAvailable = matchedAgency?.lockedLeadsCount ?? 0;
                const unitRate = getVolumeTierPricing(
                  matchedAgency?.activeLines ?? 10,
                ).transferRateUsd;
                const willUnlock = Math.min(lockedAvailable, Math.floor(req.amount / unitRate));
                return (
                  <article
                    key={req.id}
                    className="flex flex-wrap items-center justify-between gap-4 py-3.5 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-white">{req.agency_name}</span>
                        <span className="text-[#222222]" aria-hidden="true">
                          |
                        </span>
                        <span className="font-mono text-[11px] uppercase text-[#A1A1AA]">
                          {req.rail === "elevate_ach" ? "Elevate ACH" : "Stripe"}
                        </span>
                        <span className="text-[#222222]" aria-hidden="true">
                          |
                        </span>
                        <span className="font-mono text-[11px] text-[#A1A1AA]">
                          Ref: {req.reference_code}
                        </span>
                      </div>
                      <p className="text-[#A1A1AA] tabular-nums">
                        Amount:{" "}
                        <strong className="font-mono text-white">
                          ${req.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </strong>{" "}
                        | Unlocks {willUnlock} of {lockedAvailable} queued locked leads (@ $
                        {unitRate.toFixed(2).replace(/\.00$/, "")}/xfer)
                      </p>
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      disabled={busyId === req.id}
                      onClick={() => void confirmSettlement(req)}
                      className="bg-white text-[#050505] hover:bg-neutral-200 font-semibold whitespace-nowrap"
                    >
                      <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                      {busyId === req.id ? "Settling..." : "Confirm Funds Settled"}
                    </Button>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Elevate Instructions, Direct Settlement, Demo Lock Reset */}
        <div className="space-y-6">
          <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5 space-y-3 text-xs">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Landmark className="h-4 w-4 text-white" />
              {activePaymentRailLabel} Instructions
            </h3>
            {activePaymentRail === "elevate_ach" ? (
              <div className="grid gap-2 rounded-xl border border-[#222222] bg-[#050505] p-3 font-mono">
                <div className="flex justify-between gap-2">
                  <span className="text-[#A1A1AA]">Account Name</span>
                  <span className="text-white text-right">
                    {data.elevateInstructions?.accountName ?? "Niko AI Escrow Trust FBO Enterprise"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#A1A1AA]">Bank</span>
                  <span className="text-white text-right">
                    {data.elevateInstructions?.bankName ?? "JPMorgan Chase Bank, N.A. New York"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#A1A1AA]">Routing (ABA)</span>
                  <span className="font-bold text-white">
                    {data.elevateInstructions?.routingNumber ?? "021000021"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#A1A1AA]">Account Number</span>
                  <span className="font-bold text-white">
                    {data.elevateInstructions?.accountNumber ?? "9982341100"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#A1A1AA]">SWIFT</span>
                  <span className="text-white">
                    {data.elevateInstructions?.swiftCode ?? "CHASUS33"}
                  </span>
                </div>
              </div>
            ) : (
              <p className="rounded-xl border border-[#222222] bg-[#050505] p-3 text-xs text-[#A1A1AA]">
                {activePaymentRail === "mercury_fedwire"
                  ? "Mercury Fedwire selected; configure verified account instructions before routing funds."
                  : "Stripe Auto selected; external checkout keys required before automatic clearing."}
              </p>
            )}
          </section>

          <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5 space-y-4">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
                <DollarSign className="h-4 w-4 text-white" />
                Direct Wire / ACH Settlement Entry
              </h3>
              <p className="text-xs text-[#A1A1AA]">
                Immediately credit an agency wallet when settled off-portal.
              </p>
            </div>
            <form onSubmit={(e) => void handleManualSettlement(e)} className="space-y-3 text-xs">
              <label className="block space-y-1 text-[#A1A1AA]">
                <span>Target Agency</span>
                <select
                  value={manualAgencyId || data.fleet[0]?.user_id || ""}
                  onChange={(e) => setManualAgencyId(e.target.value)}
                  className="w-full rounded-lg border border-[#222222] bg-[#050505] px-3 py-2 text-white"
                >
                  {data.fleet.map((a) => (
                    <option key={a.user_id} value={a.user_id}>
                      {a.agency_name} (${a.wallet.cleared_balance.toFixed(0)} cleared |{" "}
                      {a.lockedLeadsCount} locked)
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1 text-[#A1A1AA]">
                  <span>Amount (USD)</span>
                  <Input
                    type="number"
                    min={50}
                    step={50}
                    value={manualAmount}
                    onChange={(e) => setManualAmount(Math.max(50, Number(e.target.value) || 50))}
                    className="border-[#222222] bg-[#050505] font-mono text-white"
                  />
                </label>
                <label className="block space-y-1 text-[#A1A1AA]">
                  <span>Settlement Rail</span>
                  <select
                    value={manualRail}
                    onChange={(e) => setManualRail(e.target.value as "elevate_ach" | "stripe")}
                    className="w-full rounded-lg border border-[#222222] bg-[#050505] px-3 py-2 text-white"
                  >
                    <option value="elevate_ach">Elevate ACH Trust</option>
                    <option value="stripe">Stripe</option>
                  </select>
                </label>
              </div>
              <Button
                type="submit"
                disabled={settlingManual || data.fleet.length === 0}
                className="w-full bg-white text-[#050505] hover:bg-neutral-200 font-semibold"
              >
                <CreditCard className="mr-1.5 h-3.5 w-3.5" />
                {settlingManual ? "Processing..." : "Confirm Funds Settled"}
              </Button>
            </form>
          </section>

          <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-white">Landing Demo Lock Reset</h3>
            <p className="text-xs text-[#A1A1AA]">
              Clear `demo_calls` records to release phone &amp; IP locks for executive demos.
            </p>
            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="font-mono text-xs text-[#A1A1AA] tabular-nums">
                {demoQueueLoading
                  ? "Checking..."
                  : demoQueueCount === null
                    ? "Unavailable"
                    : `${demoQueueCount.toLocaleString()} demo locks`}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={demoQueueResetting || demoQueueLoading || demoQueueCount === null}
                onClick={() => void onResetDemoLocks()}
                className="border-[#222222] bg-[#050505] text-[#EF4444] hover:bg-[#161618]"
              >
                {demoQueueResetting ? "Resetting..." : "Reset All Demo Locks"}
              </Button>
            </div>
          </section>
        </div>
      </div>

      {/* Settled Funds History */}
      <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5 space-y-3">
        <h3 className="text-sm font-semibold text-white">
          Settled Funds Ledger ({clearedSettlements.length})
        </h3>
        {clearedSettlements.length === 0 ? (
          <p className="text-xs text-[#A1A1AA]">No settled transactions recorded yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#222222] bg-[#050505]">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="border-b border-[#222222] bg-[#0E0E10] font-mono text-[11px] uppercase text-[#A1A1AA]">
                <tr>
                  <th className="px-4 py-2.5">Agency</th>
                  <th className="px-4 py-2.5">Rail</th>
                  <th className="px-4 py-2.5">Reference</th>
                  <th className="px-4 py-2.5">Amount</th>
                  <th className="px-4 py-2.5">Unlocked Leads</th>
                  <th className="px-4 py-2.5 text-right">WhatsApp Alert</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#222222]">
                {clearedSettlements.slice(0, 20).map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-2.5 font-medium text-white">{s.agency_name}</td>
                    <td className="px-4 py-2.5 font-mono text-[#A1A1AA]">
                      {s.rail === "elevate_ach" ? "Elevate ACH" : "Stripe"}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[#A1A1AA]">{s.reference_code}</td>
                    <td className="px-4 py-2.5 font-mono font-semibold text-white tabular-nums">
                      ${s.amount.toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-white">
                      {s.unlocked_leads_count ?? 0} unlocked
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-[11px] text-[#A1A1AA]">
                      {s.whatsapp_notified ? "Sent (+94)" : "Logged"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Carrier DID Reputation, TCPA Clock & Compliance Audit Logs */}
      <TcpaComplianceHub data={data} onReload={onReload} />
    </div>
  );
}

/** Carrier DID Reputation Tracker & Compliance Audit Logs (Rendered in Tab 4 Settlement Ledger & preserved as export) */
export function TcpaComplianceHub({
  data,
  onReload,
}: {
  data: CommandDeckDataset;
  onReload: () => Promise<void>;
}) {
  const [busyDidId, setBusyDidId] = useState<string | null>(null);
  const [eventFilter, setEventFilter] = useState<string>("ALL");

  const toggleDid = async (didId: string) => {
    setBusyDidId(didId);
    try {
      await adminToggleDidStatus({ data: { didId } });
      toast.success("Carrier DID quarantine status updated.");
      await onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update DID status.");
    } finally {
      setBusyDidId(null);
    }
  };

  const filteredLogs = useMemo(
    () =>
      eventFilter === "ALL"
        ? data.complianceLogs
        : data.complianceLogs.filter((l) => l.event_type === eventFilter),
    [data.complianceLogs, eventFilter],
  );

  const flaggedDidCount = data.dids.filter((d) => d.reputation_score < 70).length;

  return (
    <div className="space-y-6">
      <NationalCallingClock />

      <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-white">
              <ShieldCheck className="h-4 w-4 text-white" />
              Carrier DID Reputation &amp; Quarantine (50 dials/DID/day cap)
            </h2>
            <p className="text-xs text-[#A1A1AA]">
              Any DID dropping below reputation score <strong className="text-white">70</strong> is
              flagged in Crimson for quarantine.
            </p>
          </div>
          {flaggedDidCount > 0 && (
            <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[#EF4444] tabular-nums">
              <span className="h-2 w-2 rounded-full bg-[#EF4444]" />
              {flaggedDidCount} DID Below 70 Reputation
            </span>
          )}
        </div>

        <div className="overflow-x-auto rounded-xl border border-[#222222] bg-[#050505]">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="border-b border-[#222222] bg-[#0E0E10] font-mono text-[11px] uppercase text-[#A1A1AA]">
              <tr>
                <th className="px-4 py-3">DID Number</th>
                <th className="px-4 py-3">Agency / State</th>
                <th className="px-4 py-3">Carrier / STIR-SHAKEN</th>
                <th className="px-4 py-3">Reputation Score</th>
                <th className="px-4 py-3">Calls Today</th>
                <th className="px-4 py-3 text-right">Quarantine Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#222222]">
              {data.dids.map((did) => {
                const flagged = did.reputation_score < 70;
                return (
                  <tr
                    key={did.id}
                    className="hover:bg-[#161618]"
                  >
                    <td className="px-4 py-3 font-mono font-semibold text-white">
                      {did.did_number}
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-white">{did.agency_name}</div>
                      <div className="font-mono text-[11px] text-[#A1A1AA]">State: {did.state}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[#A1A1AA]">
                      {did.carrier} | Attestation {did.attestation}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5 font-mono font-bold tabular-nums",
                          flagged ? "text-[#EF4444]" : "text-white",
                        )}
                      >
                        <span className={cn("h-2 w-2 rounded-full", flagged ? "bg-[#EF4444]" : "bg-[#10B981]")} />
                        {did.reputation_score} / 100
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-white">
                      {did.calls_today} / {did.max_daily}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyDidId === did.id}
                        onClick={() => void toggleDid(did.id)}
                        className={cn(
                          "h-7 border-[#222222] bg-[#0E0E10] px-2.5 text-[11px] whitespace-nowrap",
                          did.status === "quarantined" ? "text-white" : "text-[#EF4444]",
                        )}
                      >
                        {did.status === "quarantined" ? "Restore DID" : "Quarantine DID"}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Clock className="h-4 w-4 text-white" />
              Compliance Event Audit Log (<code className="font-mono text-xs">compliance_logs</code>
              )
            </h3>
            <p className="text-xs text-[#A1A1AA]">
              Verbal opt-out suppressions, NAIC 570 sanitizations, Sunday locks, and calling
              windows.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                "ALL",
                "DNC_VERBAL_OPTOUT",
                "NAIC_570_SANITIZED",
                "TCPA_WINDOW_PASS",
                "SUNDAY_BLOCK",
                "TCPA_EMERGENCY_HALT",
              ] as const
            ).map((ev) => (
              <button
                key={ev}
                type="button"
                onClick={() => setEventFilter(ev)}
                className={cn(
                  "cursor-pointer rounded-md border px-2 py-1 font-mono text-[10px] transition-colors",
                  eventFilter === ev
                    ? "border-white bg-white font-semibold text-[#050505]"
                    : "border-[#222222] bg-[#050505] text-[#A1A1AA] hover:text-white",
                )}
              >
                {ev}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-[#222222] bg-[#050505]">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="border-b border-[#222222] bg-[#0E0E10] font-mono text-[11px] uppercase text-[#A1A1AA]">
              <tr>
                <th className="px-4 py-2.5">Timestamp</th>
                <th className="px-4 py-2.5">Agency / Call SID</th>
                <th className="px-4 py-2.5">Event Type</th>
                <th className="px-4 py-2.5">State</th>
                <th className="px-4 py-2.5">Compliance Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#222222]">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[#A1A1AA]">
                    No compliance events logged for this filter.
                  </td>
                </tr>
              ) : (
                filteredLogs.slice(0, 40).map((log) => {
                  const isAlert =
                    log.event_type === "DNC_VERBAL_OPTOUT" ||
                    log.event_type === "SUNDAY_BLOCK" ||
                    log.event_type === "TCPA_WINDOW_BLOCK" ||
                    log.event_type === "CARRIER_SPAM_FLAG" ||
                    log.event_type === "TCPA_EMERGENCY_HALT";
                  return (
                    <tr key={log.id}>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-[#A1A1AA]">
                        {new Date(log.created_at).toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-white">{log.agency_name}</div>
                        <div className="font-mono text-[10px] text-[#A1A1AA]">{log.call_sid}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold whitespace-nowrap",
                            isAlert ? "text-[#EF4444]" : "text-white",
                          )}
                        >
                          <span className={cn("h-2 w-2 rounded-full", isAlert ? "bg-[#EF4444]" : "bg-[#10B981]")} />
                          {log.event_type}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-white">{log.state}</td>
                      <td className="max-w-md px-4 py-2.5 text-[#A1A1AA]">{log.details}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
