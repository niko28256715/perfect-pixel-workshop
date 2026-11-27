import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import {
  Activity,
  AlertTriangle,
  Brain,
  Check,
  CheckCircle2,
  CreditCard,
  KeyRound,
  LayoutDashboard,
  Mail,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  Users,
  Volume2,
  Wallet,
  Zap,
} from "lucide-react";
import { ApiSecretsVault } from "@/components/admin/ApiSecretsVault";
import { ChatHistoryButton } from "@/components/admin/ChatHistoryButton";
import { FounderWaitlistDesk } from "@/components/admin/FounderWaitlistDesk";
import { LaunchReadiness } from "@/components/admin/LaunchReadiness";
import { SipWaitlistDesk } from "@/components/admin/SipWaitlistDesk";
import { SupportRequestsInbox } from "@/components/admin/SupportRequestsInbox";
import { SetupPaymentApprovals } from "@/components/admin/SetupPaymentApprovals";
import { NotificationChannelsSelector } from "@/components/common/NotificationChannelsSelector";
import { NikoAlgorithmStatus } from "@/components/common/NikoAlgorithmStatus";
import { SUPER_ADMIN_EMAILS } from "@/lib/admin-identity";
import {
  CashDeskHub,
  FleetOperationsHub,
  HermesBrainHub,
  MasterAgentCommandConsole,
  OutreachEngineHub,
  RuntimeSelfHealingPanel,
  SystemMutationsPanel,
  TcpaComplianceHub,
  readApprovedOverrides,
  readStagedMutations,
  writeApprovedOverrides,
  writeStagedMutations,
  type CommandDeckDataset,
  type StagedSystemMutation,
} from "@/components/admin/SuperAdminHubs";
import { NikoUrgentCallMonitor } from "@/components/admin/harness-panels";
import {
  ConversionVelocityList,
  DailyTransfersChart,
  SettledRevenueCurve,
} from "@/components/admin/CommandTelemetryCharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { requireAdmin } from "@/lib/auth-guard";
import { getAdminSecret, hydrateAdminSecrets } from "@/lib/admin-secrets-vault";
import {
  clearCorruptedNikoLocalStorage,
  deepSanitizeUtf8,
  hasInvalidUtf8,
  stripInvalidUtf8,
} from "@/lib/utf8-sanitize";
import {
  adminGetCommandDeckData,
  adminUpdateAutopilotSettings,
  adminEmergencyStopAllTrunks,
  adminResumeAllTrunks,
  adminResetDailyCounters,
} from "@/lib/platform.functions";
import { cn } from "@/lib/utils";
import {
  analyzeHermesStrategyCycle,
  syncAgentMemoryToLocalStorage,
  syncHermesStrategyToBridge,
} from "@/lib/hermes/strategy-engine";
import { speakNikoVoice } from "@/lib/niko-brain-client";
import {
  ensureAutonomousHunterRunning,
  runAutonomousHunterCycle,
  stopAutonomousHunter,
  type HunterFeedEvent,
} from "../../niko-brain/autopilot/hunter";

type AdminSubPage =
  | "home"
  | "harness"
  | "brain"
  | "you"
  | "memory"
  | "skills"
  | "tools"
  | "channels"
  | "look"
  | "approvals"
  | "agencies"
  | "database"
  | "hermes"
  | "inquiries"
  | "vault";

type AdminView = "overview" | "fleet" | "brain" | "cash" | "outreach" | "compliance" | "vault";

function DailyScalingIntelligence({ data }: { data: CommandDeckDataset }) {
  const todayUtc = new Date().toISOString().slice(0, 10);
  const outreachTouches = data.outreach.reduce(
    (total, account) => total + Number(account.sent_today || 0),
    0,
  );
  const outreachCapacity = Number(data.outreachSchedule?.totalDailyCapacity || 0);
  const settledToday = data.settlements.filter(
    (settlement) => settlement.status === "settled" && settlement.settled_at?.startsWith(todayUtc),
  );
  const settledAgencyCount = new Set(settledToday.map((settlement) => settlement.agency_id)).size;
  const revenueToday = settledToday.reduce((total, settlement) => total + settlement.amount, 0);
  const agencyTarget = Number(data.acquisitionCycle?.targetSignups || 0);
  const revenueTarget = agencyTarget * 2500;
  const nicheStats = new Map<string, { calls: number; transfers: number }>();
  for (const agency of data.fleet) {
    const niche = agency.niche?.trim() || "";
    if (!niche) continue;
    const stats = nicheStats.get(niche) ?? { calls: 0, transfers: 0 };
    stats.calls += Number(agency.calls_made || 0);
    stats.transfers += Number(agency.transfers || 0);
    nicheStats.set(niche, stats);
  }
  const topNiche = [...nicheStats.entries()]
    .filter(([, stats]) => stats.calls > 0)
    .sort((a, b) => b[1].transfers / b[1].calls - a[1].transfers / a[1].calls)[0];
  const topStates = new Map<string, number>();
  for (const agency of data.fleet) {
    for (const state of agency.states ?? []) {
      topStates.set(state, (topStates.get(state) ?? 0) + 1);
    }
  }
  const stateCoverage = [...topStates.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([state]) => state)
    .join(", ");
  const latestSavedHook = [...(data.trainingMemory?.winningScripts ?? [])]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const totalCalls = data.fleet.reduce((total, agency) => total + Number(agency.calls_made || 0), 0);
  const totalTransfers = data.fleet.reduce((total, agency) => total + Number(agency.transfers || 0), 0);
  const transferRate = totalCalls > 0 ? (totalTransfers / totalCalls) * 100 : null;
  const activeSenders = data.outreach.filter((account) => account.status === "active");
  const senderHealthOk =
    activeSenders.length > 0 && activeSenders.every((account) => account.bounce_rate <= 3);
  const scaleTriggerMet =
    transferRate !== null && transferRate >= 8 && outreachTouches >= outreachCapacity * 0.8 && senderHealthOk;

  const metrics = [
    {
      label: "Outreach Touches",
      target: outreachCapacity > 0 ? `${outreachCapacity.toLocaleString()} capacity` : "Not configured",
      achieved: outreachTouches.toLocaleString(),
    },
    {
      label: "Live Demos",
      target: "Not configured",
      achieved: Number(data.demoCallsTodayCount ?? 0).toLocaleString(),
    },
    {
      label: "Settled Agencies",
      target: agencyTarget > 0 ? agencyTarget.toLocaleString() : "Not configured",
      achieved: settledAgencyCount.toLocaleString(),
    },
    {
      label: "Settled Revenue",
      target: agencyTarget > 0 ? `$${revenueTarget.toLocaleString()}` : "Not configured",
      achieved: `$${revenueToday.toLocaleString()}`,
    },
  ];

  return (
    <section className="bento-tile space-y-3 p-4">
      <div>
        <h2 className="text-sm font-semibold text-white">
          Daily Target vs. Achieved &amp; 100x Scaling Intelligence
        </h2>
        <p className="text-[11px] text-[#A1A1AA]">
          Measured UTC-day activity; targets are shown only where capacity or acquisition goals are
          configured.
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((metric) => (
          <div className="rounded-lg border border-[#222222] bg-[#050505] p-3" key={metric.label}>
            <p className="text-[10px] uppercase tracking-wide text-[#A1A1AA]">{metric.label}</p>
            <p className="mt-1 text-[11px] text-[#A1A1AA]">Target: {metric.target}</p>
            <p className="text-sm font-semibold tabular-nums text-white">
              Achieved: {metric.achieved}
            </p>
          </div>
        ))}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-lg border border-[#222222] bg-[#050505] p-3 text-[11px]">
          <h3 className="mb-2 font-semibold text-white">Detected Patterns</h3>
          <p className="text-[#A1A1AA]">
            {topNiche
              ? `Highest observed fleet transfer rate by niche: ${topNiche[0]} (${((topNiche[1].transfers / topNiche[1].calls) * 100).toFixed(1)}% across ${topNiche[1].calls.toLocaleString()} calls).`
              : "Niche-level call outcomes are not available yet."}
          </p>
          <p className="mt-1 text-[#A1A1AA]">
            Active agency state coverage: {stateCoverage || "not reported"}; state-level transfer
            outcomes and email-hook attribution are not currently recorded.
          </p>
          <p className="mt-1 text-[#A1A1AA]">
            Latest saved closer hook:{" "}
            {latestSavedHook?.anonymizedTranscript || "No saved hook available."}
          </p>
        </div>
        <div className="rounded-lg border border-[#222222] bg-[#050505] p-3 text-[11px]">
          <h3 className="mb-2 font-semibold text-white">Next 100x Scaling Triggers</h3>
          <p className="text-[#A1A1AA]">
            {scaleTriggerMet
              ? "Trigger met: fleet conversion is at least 8%, active senders are at or below 3% bounce, and 80% of configured daily outreach capacity is used; add verified, consent-authorized capacity."
              : "Scale trigger: reach at least 8% fleet transfer conversion, keep every active sender at or below 3% bounce, and use 80% of configured daily outreach capacity before adding verified senders."}
          </p>
          <p className="mt-1 text-[#A1A1AA]">
            Keep DNC/consent checks and recipient-local calling windows in force; rank states and
            email hooks only after outcome attribution is captured.
          </p>
        </div>
      </div>
    </section>
  );
}

// Every legacy or deep-linked ?tab= value maps cleanly onto one of the admin rail views.
const ADMIN_TAB_PANELS: Record<AdminSubPage, AdminView> = {
  home: "overview",
  you: "overview",
  look: "overview",
  agencies: "fleet",
  database: "fleet",
  hermes: "brain",
  brain: "brain",
  harness: "brain",
  memory: "brain",
  skills: "brain",
  approvals: "cash",
  channels: "outreach",
  inquiries: "outreach",
  tools: "compliance",
  vault: "vault",
};

const VALID_TABS: AdminSubPage[] = [
  "home",
  "harness",
  "brain",
  "you",
  "memory",
  "skills",
  "tools",
  "channels",
  "look",
  "approvals",
  "agencies",
  "database",
  "hermes",
  "inquiries",
  "vault",
];

export const Route = createFileRoute("/admin")({
  ssr: false,
  beforeLoad: () => requireAdmin(),
  validateSearch: (s: Record<string, unknown>) => ({
    tab:
      typeof s.tab === "string" && VALID_TABS.includes(s.tab as AdminSubPage)
        ? (s.tab as AdminSubPage)
        : "home",
  }),
  head: () => ({
    meta: [
      { title: "Super-Admin Sniper Command Deck | Niko AI" },
      {
        name: "description",
        content:
          "Master Operations Deck: Fleet governance, Hermes Brain & Script Approvals, Elevate ACH Cash Desk, Multi-Channel Outreach, and TCPA Radar.",
      },
      { property: "og:title", content: "Super-Admin Command Deck | Niko AI" },
      {
        property: "og:description",
        content:
          "Master Operations Deck: Fleet governance, Hermes Brain & Script Approvals, Cash Desk, Outreach, and TCPA Radar.",
      },
    ],
  }),
  component: EnterpriseAdmin,
});

async function requestDemoCallQueue(method: "GET"): Promise<{ count: number }>;
async function requestDemoCallQueue(method: "POST"): Promise<{ cleared: number }>;
async function requestDemoCallQueue(
  method: "GET" | "POST",
): Promise<{ count: number } | { cleared: number }> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error("Your session expired. Sign in again to manage demo locks.");

  const response = await fetch("/api/admin/demo-calls", {
    method,
    headers: { authorization: `Bearer ${accessToken}` },
  });
  const result = (await response.json()) as {
    count?: unknown;
    cleared?: unknown;
    error?: unknown;
  };
  if (!response.ok) {
    throw new Error(
      typeof result.error === "string" ? result.error : "Demo call queue request failed.",
    );
  }
  if (method === "GET" && typeof result.count === "number") {
    return { count: result.count };
  }
  if (method === "POST" && typeof result.cleared === "number") {
    return { cleared: result.cleared };
  }
  throw new Error("Demo call queue returned an invalid response.");
}

interface HubNavItem {
  tabId: AdminSubPage;
  hub: AdminView;
  label: string;
  subtitle: string;
  icon: typeof Activity;
  badge?: string;
}

interface AdminHubErrorBoundaryProps {
  children: ReactNode;
}

interface AdminHubErrorBoundaryState {
  error: Error | null;
}

export class AdminHubErrorBoundary extends Component<
  AdminHubErrorBoundaryProps,
  AdminHubErrorBoundaryState
> {
  override state: AdminHubErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): AdminHubErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Admin hub panel crashed.", error, info);
  }

  override render() {
    if (this.state.error) {
      return (
        <div
          role="alert"
          className="rounded-2xl border border-crimson/40 bg-crimson/10 p-6 text-sm text-crimson"
        >
          <h2 className="font-semibold">This admin panel could not be displayed.</h2>
          <p className="mt-1 text-muted-foreground">
            The rest of the Command Deck is still available. Try this panel again or select another
            hub.
          </p>
          <Button
            type="button"
            variant="outline"
            className="mt-4"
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

function normalizeAutopilotModeInput(value: unknown): "comfort" | "hyper_aggressive" {
  const v = String(value ?? "")
    .trim()
    .toLowerCase();
  if (v === "comfort" || v === "basic") return "comfort";
  if (v === "aggressive" || v === "aggressive_scale" || v === "aggressive-scaling")
    return "hyper_aggressive";
  if (v === "hyper" || v === "hyper_aggressive" || v === "hyper-aggressive")
    return "hyper_aggressive";
  return "hyper_aggressive";
}

function EnterpriseAdmin() {
  const { tab: searchTab } = Route.useSearch();
  const navigate = useNavigate();

  useEffect(() => {
    // Proactively clear corrupted localStorage keys matching /niko_/i so /admin can render without decode crashes.
    try {
      clearCorruptedNikoLocalStorage();
    } catch {
      // ignore
    }
  }, []);

  const [activeTab, setActiveTab] = useState<AdminSubPage>(searchTab || "home");
  const [deckData, setDeckData] = useState<CommandDeckDataset | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hydratedAutopilotMode, setHydratedAutopilotMode] = useState<
    "comfort" | "hyper_aggressive"
  >(() => {
      try {
        if (typeof window === "undefined") return "hyper_aggressive";
        const raw = window.localStorage.getItem("niko_admin_autopilot_mode");
        if (raw != null && hasInvalidUtf8(raw)) {
          window.localStorage.removeItem("niko_admin_autopilot_mode");
          return "hyper_aggressive";
        }
        return normalizeAutopilotModeInput(stripInvalidUtf8(raw || "hyper"));
      } catch {
      try {
        window.localStorage.removeItem("niko_admin_autopilot_mode");
      } catch {}
        return "hyper_aggressive";
      }
  });

  const [demoQueueCount, setDemoQueueCount] = useState<number | null>(null);
  const [demoQueueLoading, setDemoQueueLoading] = useState(false);
  const [demoQueueResetting, setDemoQueueResetting] = useState(false);
  const [autopilotBusy, setAutopilotBusy] = useState(false);
  const [emergencyHalted, setEmergencyHalted] = useState(false);
  const [resumingTrunks, setResumingTrunks] = useState(false);
  const [lastResetConfirmation, setLastResetConfirmation] = useState<string | null>(null);
  const [hunterFeedEvents, setHunterFeedEvents] = useState<HunterFeedEvent[]>([]);
  const haltOverrideRef = useRef<boolean | null>(null);
  const hunterBusyRef = useRef(false);
  const previousPendingCount = useRef<number | null>(null);

  useEffect(() => {
    if (searchTab) {
      setActiveTab(searchTab);
    }
  }, [searchTab]);

  const loadCommandDeck = useCallback(async (showToast = false) => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = deepSanitizeUtf8(await adminGetCommandDeckData());
      setDeckData(res as any);
      const remoteHalted = Boolean((res as { emergencyHalted?: boolean } | null)?.emergencyHalted);
      if (haltOverrideRef.current !== null) {
        setEmergencyHalted(haltOverrideRef.current);
      } else {
        setEmergencyHalted(remoteHalted);
      }
      const mode = normalizeAutopilotModeInput(
        (res as any)?.autopilot?.operationMode ||
          (res as any)?.autopilotSettings?.operationMode ||
          hydratedAutopilotMode ||
          "hyper_aggressive",
      );
      setHydratedAutopilotMode(mode);
      try {
        localStorage.setItem("niko_admin_autopilot_mode", stripInvalidUtf8(mode));
      } catch {}
      if (showToast) {
        toast.success("Fleet, outreach & ledger telemetry refreshed.");
      }
    } catch (error) {
      const msg = stripInvalidUtf8(
        error instanceof Error ? error.message : "Could not load Command Deck telemetry.",
      );
      setLoadError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCommandDeck();
    const timer = window.setInterval(() => {
      if (!document.hidden) void loadCommandDeck();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [loadCommandDeck]);

  useEffect(() => {
    // Immediate mount hydration from localStorage and best-effort Supabase admin_settings/app_settings.
    try {
      const raw = window.localStorage.getItem("niko_admin_autopilot_mode");
      if (raw != null && hasInvalidUtf8(raw)) {
        window.localStorage.removeItem("niko_admin_autopilot_mode");
        window.localStorage.setItem("niko_admin_autopilot_mode", "hyper_aggressive");
        setHydratedAutopilotMode("hyper_aggressive");
      } else if (!raw) {
        window.localStorage.setItem("niko_admin_autopilot_mode", "hyper_aggressive");
        setHydratedAutopilotMode("hyper_aggressive");
      } else {
        setHydratedAutopilotMode(normalizeAutopilotModeInput(stripInvalidUtf8(raw || "hyper")));
      }
    } catch {
      try {
        window.localStorage.removeItem("niko_admin_autopilot_mode");
      } catch {}
      setHydratedAutopilotMode("hyper_aggressive");
    }

    let cancelled = false;
    (async () => {
      try {
        // Best-effort: read admin_settings/autopilot mode if present
        const { data: adminSettings, error } = await (supabase as any)
          .from("admin_settings")
          .select("key,value")
          .in("key", ["niko_admin_autopilot_mode", "autopilot_mode", "operation_mode"]);
        if (error) throw error;
        const rows = Array.isArray(adminSettings) ? deepSanitizeUtf8(adminSettings) : [];
        const match =
          rows.find(
            (r: any) => stripInvalidUtf8(String(r?.key ?? "")) === "niko_admin_autopilot_mode",
          ) || rows[0];
        const rawValue = match?.value;
        const remoteRaw =
          typeof rawValue === "string"
            ? rawValue
            : rawValue && typeof rawValue === "object"
              ? (rawValue as any).mode || (rawValue as any).operationMode
              : null;
        if (!cancelled && remoteRaw) {
          const m = normalizeAutopilotModeInput(stripInvalidUtf8(String(remoteRaw)));
          setHydratedAutopilotMode(m);
          try {
            window.localStorage.setItem("niko_admin_autopilot_mode", m);
          } catch {}
        }
      } catch {
        // ignore: localStorage/default hydration already applied
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    void hydrateAdminSecrets();
  }, []);

  useEffect(() => {
    let active = true;
    setDemoQueueLoading(true);
    void requestDemoCallQueue("GET")
      .then((res) => {
        if (active) setDemoQueueCount(res.count);
      })
      .catch(() => {
        if (active) setDemoQueueCount(null);
      })
      .finally(() => {
        if (active) setDemoQueueLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const resetDemoCallLocks = async () => {
    if (!window.confirm("Clear all demo_calls entries and release every phone/IP demo lock?")) {
      return;
    }
    setDemoQueueResetting(true);
    try {
      const result = await requestDemoCallQueue("POST");
      setDemoQueueCount(0);
      toast.success(`Cleared ${result.cleared} demo call lock(s).`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to reset demo call locks.");
    } finally {
      setDemoQueueResetting(false);
    }
  };

  const playMasterVoiceTest = async () => {
    const phrase = "Niko Master Baritone online. Super-Admin audio channels operational.";
    try {
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        try {
          speakNikoVoice(phrase, "admin_hermes", () => {
            if (!settled) {
              settled = true;
              resolve();
            }
          });
          // In case onEnd is never fired by browser APIs, resolve after a short ceiling.
          window.setTimeout(() => {
            if (!settled) {
              settled = true;
              resolve();
            }
          }, 8000);
        } catch (err) {
          if (!settled) {
            settled = true;
            reject(err);
          }
        }
      });
      toast.success("Niko Master Baritone audio verified.");
    } catch (error) {
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(phrase);
        utterance.rate = 0.82;
        utterance.pitch = 0.72;
        window.speechSynthesis.speak(utterance);
        toast.success("Niko Master Baritone browser fallback verified.");
      } catch {
        toast.error(
          error instanceof Error ? error.message : "Could not play Niko Master Baritone.",
        );
      }
    }
  };

  const playApprovalChime = () => {
    try {
      const AudioContextConstructor = window.AudioContext;
      const audioContext = new AudioContextConstructor();
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(880, audioContext.currentTime);
      oscillator.frequency.setValueAtTime(1174, audioContext.currentTime + 0.12);
      gain.gain.setValueAtTime(0.0001, audioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.18, audioContext.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + 0.42);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start();
      oscillator.stop(audioContext.currentTime + 0.43);
      oscillator.onended = () => void audioContext.close();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Approval alert audio is unavailable.");
    }
  };

  const updateAutopilot = async (
    input:
      | { kind: "set_mode"; operationMode: "comfort" | "hyper_aggressive" }
      | {
          kind: "set_readiness";
          key: "stripeAtlasDelawareLlc" | "simpleBooksSlTin" | "mercuryUsBank" | "slUsdBfca";
          ready: boolean;
        }
      | {
          kind: "set_payment_rail";
          paymentRail: "elevate_ach" | "mercury_fedwire" | "stripe_auto";
        },
  ) => {
    setAutopilotBusy(true);
    try {
      await adminUpdateAutopilotSettings({ data: deepSanitizeUtf8(input) as any });
      if (input.kind === "set_mode") {
        const safeMode = normalizeAutopilotModeInput(stripInvalidUtf8(input.operationMode));
        setHydratedAutopilotMode(safeMode);
        try {
          localStorage.setItem("niko_admin_autopilot_mode", safeMode);
          void (supabase as any)
            .from("admin_settings")
            .upsert(
              deepSanitizeUtf8({
                key: "niko_admin_autopilot_mode",
                value: safeMode,
                updated_at: new Date().toISOString(),
              }),
            { onConflict: "key" },
          );
        } catch {}
      }
      await loadCommandDeck();
      toast.success("Autopilot and payment readiness settings saved.");
    } catch (error) {
      toast.error(
        stripInvalidUtf8(
          error instanceof Error ? error.message : "Could not update autopilot settings.",
        ),
      );
    } finally {
      setAutopilotBusy(false);
    }
  };

  const handleTabChange = (tabId: AdminSubPage) => {
    setActiveTab(tabId);
    void navigate({ to: "/admin", search: { tab: tabId }, replace: true });
  };

  const [stagedMutations, setStagedMutations] = useState<StagedSystemMutation[]>(() =>
    typeof window === "undefined" ? [] : readStagedMutations(),
  );

  const handleStageMutation = useCallback(
    (proposal: Omit<StagedSystemMutation, "id" | "createdAt" | "status">) => {
      const staged: StagedSystemMutation = {
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        status: "pending_approval",
        ...proposal,
      };
      setStagedMutations((prev) => {
        const next = [staged, ...prev].slice(0, 30);
        writeStagedMutations(next);
        return next;
      });
    },
    [],
  );

  const handleApproveMutation = useCallback((id: string) => {
    setStagedMutations((prev) => {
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
    toast.success(
      "Mutation approved by Super-Admin. Dynamic config overrides applied instantly; structural patches remain staged for GitHub application.",
    );
  }, []);

  const pendingProposalsCount =
    deckData?.proposals.filter((p) => p.status === "pending").length ?? 0;
  const pendingSettlementsCount =
    deckData?.settlements.filter((s) => s.status === "pending").length ?? 0;
  const pendingSettlementsUsd =
    deckData?.settlements
      .filter((settlement) => settlement.status === "pending")
      .reduce((total, settlement) => total + settlement.amount, 0) ?? 0;
  const flaggedDidsCount = deckData?.dids.filter((d) => d.reputation_score < 70).length ?? 0;
  const autopilot = deckData?.autopilotSettings;
  const effectiveAutopilotMode = normalizeAutopilotModeInput(
    autopilot?.operationMode || hydratedAutopilotMode || "hyper_aggressive",
  );
  const queuedRetentionActions =
    deckData?.retentionActions?.filter((action) => action.status === "queued") ?? [];

  useEffect(() => {
    if (previousPendingCount.current === null) {
      previousPendingCount.current = pendingSettlementsCount;
      return;
    }
    if (pendingSettlementsCount > previousPendingCount.current) playApprovalChime();
    previousPendingCount.current = pendingSettlementsCount;
  }, [pendingSettlementsCount]);

  const deckDataRef = useRef(deckData);
  deckDataRef.current = deckData;

  useEffect(() => {
    if (!deckData) return;
    try {
      if (deckData.trainingMemory) {
        syncAgentMemoryToLocalStorage(deckData.trainingMemory);
      }
      const snap = analyzeHermesStrategyCycle({
        fleet: deckData.fleet,
        proposals: deckData.proposals,
        hourlyReports: deckData.hourlyReports,
        channelReplies: deckData.channelReplies,
        dids: deckData.dids,
        trainingMemory: deckData.trainingMemory,
        currentMode: deckData.autopilotSettings?.operationMode,
      });
      syncHermesStrategyToBridge(snap);
    } catch {
      // non-fatal strategy bridge update
    }
  }, [deckData]);

  // 15-second live /admin heartbeat + 24/7 cron backup: resume ticking automatically (default HYPER)
  useEffect(() => {
    if (effectiveAutopilotMode === "comfort") {
      try {
        stopAutonomousHunter();
      } catch {}
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    const tick = async () => {
      if (cancelled) return;
      const latestDeck = deckDataRef.current;
      if (latestDeck) {
        try {
          syncHermesStrategyToBridge(
            analyzeHermesStrategyCycle({
              fleet: latestDeck.fleet,
              proposals: latestDeck.proposals,
              hourlyReports: latestDeck.hourlyReports,
              channelReplies: latestDeck.channelReplies,
              dids: latestDeck.dids,
              trainingMemory: latestDeck.trainingMemory,
              currentMode: effectiveAutopilotMode,
            }),
          );
        } catch {
          // non-fatal strategy bridge update
        }
      }
      const brainLlmKey =
        getAdminSecret("GROQ_API_KEY") ||
        getAdminSecret("OPENAI_API_KEY") ||
        getAdminSecret("GEMINI_API_KEY") ||
        ((import.meta.env.VITE_GROQ_API_KEY as string | undefined) ?? "") ||
        ((import.meta.env.VITE_OPENAI_API_KEY as string | undefined) ?? "") ||
        ((import.meta.env.VITE_GEMINI_API_KEY as string | undefined) ?? "");
      try {
        ensureAutonomousHunterRunning({
          intervalMs: 15_000,
          nichesPerCycle: 1,
          geminiApiKey: brainLlmKey,
          getMode: () => {
            try {
              const raw = window.localStorage.getItem("niko_admin_autopilot_mode");
              if (raw != null && hasInvalidUtf8(raw)) {
                try {
                  window.localStorage.removeItem("niko_admin_autopilot_mode");
                } catch {}
                return effectiveAutopilotMode;
              }
              return normalizeAutopilotModeInput(stripInvalidUtf8(raw || effectiveAutopilotMode));
            } catch {
              return effectiveAutopilotMode;
            }
          },
        });
      } catch {
        // best-effort singleton heartbeat
      }
      // Best-effort live cycle/feed update if hunter exports cycle runner
      if (hunterBusyRef.current) return;
      hunterBusyRef.current = true;
      try {
        await runAutonomousHunterCycle?.({
          mode: normalizeAutopilotModeInput(effectiveAutopilotMode),
          geminiApiKey: brainLlmKey,
          supabase,
          signal: controller.signal,
          nichesPerCycle: 1,
          onFeedEvent: (evt: HunterFeedEvent) => {
            if (cancelled) return;
            setHunterFeedEvents((prev) => [evt, ...prev].slice(0, 25));
          },
        } as any);
      } catch {
        // keep heartbeat resilient
      } finally {
        hunterBusyRef.current = false;
      }
    };
    void tick();
    const id = window.setInterval(() => {
      void tick();
    }, 15_000);
    return () => {
      cancelled = true;
      controller.abort();
      window.clearInterval(id);
    };
  }, [effectiveAutopilotMode]);

  const totalFleetLines = useMemo(
    () => (deckData?.fleet ?? []).reduce((sum, a) => sum + (a.activeLines || 0), 0),
    [deckData],
  );
  const totalLiveTransfersToday = useMemo(
    () => (deckData?.fleet ?? []).reduce((sum, a) => sum + Number(a.transfers ?? 0), 0),
    [deckData],
  );
  const totalSettledRevenueUsd = useMemo(() => {
    const fleetCleared = (deckData?.fleet ?? []).reduce(
      (sum, a) => sum + Number(a.clearedBalance ?? 0),
      0,
    );
    const clearedSettlements = (deckData?.settlements ?? [])
      .filter((s) => s.status === "cleared" || s.status === "approved")
      .reduce((sum, s) => sum + Number(s.amount ?? 0), 0);
    return Math.max(fleetCleared, clearedSettlements);
  }, [deckData]);
  const complianceNow = useMemo(() => {
    const isSunday = new Date().getDay() === 0;
    const hour = new Date().getHours();
    const withinWindow = !isSunday && hour >= 8 && hour < 20;
    return { isSunday, withinWindow };
  }, []);

  const liveReplies = (deckData?.channelReplies ?? [])
    .filter((r) => r.status !== "converted")
    .slice(0, 12);
  const pendingWaitlist = (deckData?.priceWaitlist ?? [])
    .filter((w) => w.status !== "converted")
    .slice(0, 10);
  const lemonApprovals = (deckData?.settlements ?? [])
    .filter(
      (s) =>
        s.status === "pending" ||
        String(s.rail || "")
          .toLowerCase()
          .includes("stripe"),
    )
    .slice(0, 10);

  const railItems: Array<{
    view: AdminView;
    tab: AdminSubPage;
    icon: typeof Activity;
    label: string;
    badge?: string;
  }> = [
    { view: "overview", tab: "home", icon: LayoutDashboard, label: "Command Overview" },
    {
      view: "fleet",
      tab: "agencies",
      icon: Users,
      label: "Client Fleet & Live Inspection",
      badge: deckData ? String(deckData.fleet.length) : undefined,
    },
    {
      view: "outreach",
      tab: "channels",
      icon: Mail,
      label: "Outreach Channels & Accounts",
      badge: liveReplies.length ? String(liveReplies.length) : undefined,
    },
    {
      view: "cash",
      tab: "approvals",
      icon: CreditCard,
      label: "Settlement & Revenue Ledger",
      badge: pendingSettlementsCount > 0 ? String(pendingSettlementsCount) : undefined,
    },
    { view: "vault", tab: "vault", icon: KeyRound, label: "API Keys & Secrets Vault" },
    {
      view: "brain",
      tab: "hermes",
      icon: Brain,
      label: "Master Brain & Teaching",
      badge: pendingProposalsCount > 0 ? String(pendingProposalsCount) : undefined,
    },
    {
      view: "compliance",
      tab: "tools",
      icon: ShieldCheck,
      label: "Compliance Shield",
      badge: flaggedDidsCount > 0 ? String(flaggedDidsCount) : undefined,
    },
  ];
  const activeView: AdminView = ADMIN_TAB_PANELS[activeTab] ?? "overview";
  const activeLabel =
    railItems.find((item) => item.view === activeView)?.label ?? "Command Overview";
  const dedicatedSimPhone = useMemo(() => {
    try {
      const configured = getAdminSecret("NIKO_DEDICATED_PHONE");
      return configured && configured !== "+94741520966" ? configured : "+94759700966";
    } catch {
      return "+94759700966";
    }
  }, [activeTab, deckData]);

  const liveFeed = (
    <div className="space-y-2.5">
                  <section className="rounded-2xl border border-[#222222] bg-[#050505] p-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold text-white">Autonomous Hunter Stream</h3>
                      <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase text-[#A1A1AA]">
                        <span
                          className={cn(
                            "h-2 w-2 rounded-full",
                            autopilot?.operationMode === "hyper_aggressive" ||
                              autopilot?.operationMode === "aggressive_scale"
                              ? "bg-[#10B981]"
                              : "bg-neutral-600",
                          )}
                        />
                        {autopilot?.operationMode === "hyper_aggressive" ||
                        autopilot?.operationMode === "aggressive_scale"
                          ? "20s Heartbeat"
                          : "Standby"}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {hunterFeedEvents.length === 0 ? (
                        <p className="text-[11px] text-[#A1A1AA]">
                          {autopilot?.operationMode === "hyper_aggressive" ||
                          autopilot?.operationMode === "aggressive_scale"
                            ? "Running initial discovery & compliance sweep..."
                            : "Switch to Hyper mode to activate the 20s hunter heartbeat."}
                        </p>
                      ) : (
                        hunterFeedEvents.slice(0, 8).map((evt) => (
              <div key={evt.id} className="rounded-lg border border-[#222222] bg-[#0E0E10] p-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-[11px] font-semibold text-white">
                                {evt.prospect?.agency_name || evt.prospect?.owner_name || "Hunter"}
                              </span>
                              <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase text-[#A1A1AA]">
                                <span
                                  className={cn(
                                    "h-1.5 w-1.5 rounded-full",
                                    evt.type === "contacted" ? "bg-[#10B981]" : "bg-white",
                                  )}
                                />
                                {evt.type.replace("_", " ")}
                              </span>
                            </div>
                <p className="mt-1 line-clamp-2 text-[11px] text-[#A1A1AA]">{evt.message}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </section>

                  <section className="rounded-2xl border border-[#222222] bg-[#050505] p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <h3 className="text-xs font-semibold text-white">Live Replies</h3>
                      <span className="font-mono text-[10px] text-[#A1A1AA]">{liveReplies.length}</span>
                    </div>
                    <div className="space-y-2">
                      {liveReplies.length === 0 ? (
                        <p className="text-[11px] text-[#A1A1AA]">No active replies in queue.</p>
          ) : (
            liveReplies.map((reply) => (
                        <div key={reply.id} className="rounded-lg border border-[#222222] bg-[#0E0E10] p-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-[11px] font-semibold text-white">
                              {reply.sender_name || reply.agency_name || reply.sender_handle || "Inbound"}
                            </span>
                  <span className="font-mono text-[10px] uppercase text-[#A1A1AA]">
                    {reply.channel}
                  </span>
                          </div>
                          <p className="mt-1 line-clamp-2 text-[11px] text-[#A1A1AA]">
                            {reply.message || "Inbound reply"}
                          </p>
                          {reply.ai_suggested_reply ? (
                            <p className="mt-1 line-clamp-2 text-[10px] text-[#A1A1AA]">
                              Suggested: {reply.ai_suggested_reply}
                            </p>
                          ) : null}
                        </div>
            ))
          )}
                    </div>
                  </section>

                  <section className="rounded-2xl border border-[#222222] bg-[#050505] p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <h3 className="text-xs font-semibold text-white">price_waitlist</h3>
                      <span className="font-mono text-[10px] text-[#A1A1AA]">{pendingWaitlist.length}</span>
                    </div>
                    <div className="space-y-2">
                      {pendingWaitlist.length === 0 ? (
                        <p className="text-[11px] text-[#A1A1AA]">No pending price_waitlist entries.</p>
          ) : (
            pendingWaitlist.map((entry) => (
              <div
                key={entry.id}
                className="rounded-lg border border-[#222222] bg-[#0E0E10] p-2.5 text-[11px]"
              >
                          <div className="font-semibold text-white">
                            {entry.agency_name || entry.contact_name || entry.email || "Waitlist prospect"}
                          </div>
                          <div className="mt-0.5 font-mono text-[#A1A1AA]">
                            {(entry.status || "waiting").replace(/_/g, " ")} | {entry.channel}
                            {entry.days_elapsed ? ` | Day ${entry.days_elapsed}` : ""}
                          </div>
                          {entry.reason ? (
                            <p className="mt-1 line-clamp-2 text-[10px] text-[#A1A1AA]">{entry.reason}</p>
                          ) : null}
                        </div>
            ))
          )}
                    </div>
                  </section>

                  <section className="rounded-2xl border border-[#222222] bg-[#050505] p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <h3 className="text-xs font-semibold text-white">Lemon Squeezy Auto-Approvals</h3>
                      <span className="font-mono text-[10px] text-[#A1A1AA]">{lemonApprovals.length}</span>
                    </div>
                    <div className="space-y-2">
                      {lemonApprovals.length === 0 ? (
                        <p className="text-[11px] text-[#A1A1AA]">No pending settlement approvals.</p>
          ) : (
            lemonApprovals.map((s) => (
              <div
                key={s.id}
                className="rounded-lg border border-[#222222] bg-[#0E0E10] p-2.5 text-[11px]"
              >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-white">{s.agency_name || "Agency"}</span>
                            <span className="font-mono text-white">${(s.amount || 0).toLocaleString()}</span>
                          </div>
                          <div className="mt-0.5 font-mono text-[#A1A1AA]">
                  {(s.rail || "settlement").replace(/_/g, " ")} | {s.status} |{" "}
                  {s.reference_code || "pending"}
                          </div>
                        </div>
            ))
          )}
                    </div>
                  </section>
    </div>
  );

  const hubBody = (() => {
    if (!deckData) return null;
    switch (activeView) {
      case "fleet":
        return (
          <div className="space-y-2.5">
            <AdminHubErrorBoundary key="fleet-detail">
              <FleetOperationsHub data={deckData} onReload={loadCommandDeck} />
            </AdminHubErrorBoundary>
            <div className="grid gap-2.5 xl:grid-cols-2">
              <AdminHubErrorBoundary key="founder-waitlist-desk">
                <FounderWaitlistDesk />
              </AdminHubErrorBoundary>
              <AdminHubErrorBoundary key="sip-waitlist-desk">
                <SipWaitlistDesk />
              </AdminHubErrorBoundary>
            </div>
          </div>
        );
      case "cash":
        return (
          <AdminHubErrorBoundary key="cash-detail">
            <CashDeskHub
              data={deckData}
              onReload={loadCommandDeck}
              demoQueueCount={demoQueueCount}
              demoQueueLoading={demoQueueLoading}
              demoQueueResetting={demoQueueResetting}
              onResetDemoLocks={resetDemoCallLocks}
            />
          </AdminHubErrorBoundary>
        );
      case "outreach":
        return (
          <AdminHubErrorBoundary key="outreach-detail">
            <OutreachEngineHub data={deckData} onReload={loadCommandDeck} />
          </AdminHubErrorBoundary>
        );
      case "compliance":
        return (
          <AdminHubErrorBoundary key="compliance-detail">
            <TcpaComplianceHub data={deckData} onReload={loadCommandDeck} />
          </AdminHubErrorBoundary>
        );
      case "brain":
        return (
          <div className="space-y-2.5">
            <AdminHubErrorBoundary key="brain-console">
              <MasterAgentCommandConsole
                data={deckData}
                onReload={loadCommandDeck}
                onOpenVault={() => handleTabChange("vault")}
                stagedMutations={stagedMutations}
                onStageMutation={handleStageMutation}
                onApproveMutation={handleApproveMutation}
              />
            </AdminHubErrorBoundary>
            <AdminHubErrorBoundary key="hermes-teaching">
              <HermesBrainHub
                data={deckData}
                onReload={loadCommandDeck}
                onOpenVault={() => handleTabChange("vault")}
              />
            </AdminHubErrorBoundary>
          </div>
        );
      default:
        return null;
    }
  })();

  return (
    <div className="space-y-3">
      <span className="sr-only">Niko Command Deck</span>
      <div className="flex justify-end">
        <ChatHistoryButton />
      </div>
      <NikoUrgentCallMonitor />

      <div className="bento-frame text-foreground">
        <div className="flex gap-2.5">
          {/* Slim icon rail */}
          <aside className="bento-tile flex w-16 shrink-0 flex-col items-center py-4">
            <span
              className={cn(
                "mb-1 h-2.5 w-2.5 rounded-full",
                pendingSettlementsCount > 0 ? "bg-primary" : "bg-emerald",
              )}
              title={pendingSettlementsCount > 0 ? "Action required" : "System nominal"}
            />
            <span className="mb-4 font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
              Live
            </span>
            <div className="mb-3 h-px w-8 bg-border" />
            <nav aria-label="Admin sections" className="flex flex-1 flex-col items-center gap-2">
              {railItems.map((item) => {
                const Icon = item.icon;
                const active = activeView === item.view;
                return (
                  <button
                    key={item.tab}
                    type="button"
                    title={item.label}
                    aria-label={item.label}
                    aria-current={active ? "page" : undefined}
                    onClick={() => handleTabChange(item.tab)}
                    className={cn(
                      "relative flex h-10 w-10 items-center justify-center rounded-xl transition-colors",
                      active
                        ? "bg-foreground text-background"
                        : "text-muted-foreground hover:bg-surface-hover hover:text-foreground",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    {item.badge ? (
                      <span className="absolute -right-1 -top-1 min-w-[16px] rounded-full bg-primary px-1 text-center font-mono text-[9px] font-bold text-primary-foreground">
                        {item.badge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </nav>
            <div className="mt-4 flex flex-col items-center gap-2 border-t border-border pt-3">
              <button
                type="button"
                title="Sync telemetry"
                aria-label="Sync Telemetry"
                disabled={loading}
                onClick={() => void loadCommandDeck(true)}
                className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-surface-hover hover:text-foreground"
              >
                <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
              </button>
              <button
                type="button"
                title="Emergency stop all trunks"
                aria-label="EMERGENCY STOP ALL TRUNKS"
                onClick={async () => {
                  try {
                    await adminEmergencyStopAllTrunks();
                    haltOverrideRef.current = true;
                    setEmergencyHalted(true);
                    toast.error("TCPA BLACKOUT: Emergency trunk halt applied to every tenant.");
                    await loadCommandDeck();
                  } catch (error) {
                    toast.error(
                      error instanceof Error ? error.message : "Emergency trunk halt failed.",
                    );
                  }
                }}
                className={cn(
                  "flex h-9 w-9 items-center justify-center rounded-full text-crimson hover:bg-crimson/10",
                  emergencyHalted && "bg-crimson/20 ring-1 ring-crimson/60",
                )}
              >
                <AlertTriangle className="h-4 w-4" />
              </button>
              <button
                type="button"
                title="Reset demo & daily trial counters"
                aria-label="RESET COUNTERS"
                onClick={async () => {
                  try {
                    await adminResetDailyCounters();
                    const ts = new Date().toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    });
                    setLastResetConfirmation(`Sandbox & daily trial counters reset (${ts})`);
                    await loadCommandDeck();
                    toast.success("Sandbox trial & daily DID/outreach counters reset cleanly.");
                  } catch (error) {
                    toast.error(error instanceof Error ? error.message : "Counter reset failed.");
                  }
                }}
                className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-surface-hover hover:text-foreground"
              >
                <Zap className="h-4 w-4" />
              </button>
            </div>
          </aside>

          <div className="min-w-0 flex-1 space-y-2.5">
            {emergencyHalted && (
              <div
                role="alert"
                aria-label="Emergency Trunk Halt Active"
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#222222] bg-[#0E0E10] px-5 py-3 text-xs text-white"
              >
                <div className="flex items-center gap-2.5">
                  <span className="h-2 w-2 rounded-full bg-[#EF4444]" aria-hidden="true" />
                  <AlertTriangle className="h-4 w-4 shrink-0 text-[#EF4444]" />
                  <div>
                    <span className="font-mono font-bold uppercase tracking-wider text-[#EF4444]">
                      EMERGENCY TRUNK HALT ACTIVE
                    </span>
                    <span className="ml-2 text-[#A1A1AA]">
                      All outbound SIP calling trunks and outreach senders are paused globally.
                    </span>
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={resumingTrunks}
                  onClick={async () => {
                    setResumingTrunks(true);
                    try {
                      await adminResumeAllTrunks();
                      haltOverrideRef.current = false;
                      setEmergencyHalted(false);
                      toast.success("All eligible outbound SIP trunks & outreach senders resumed.");
                      await loadCommandDeck();
                    } catch (error) {
                      toast.error(
                        error instanceof Error ? error.message : "Could not resume trunks.",
                      );
                    } finally {
                      setResumingTrunks(false);
                    }
                  }}
                  className="h-8 bg-white px-3 text-xs font-semibold text-[#050505] hover:bg-neutral-200 whitespace-nowrap"
                >
                  {resumingTrunks ? "Resuming..." : "Resume All Trunks"}
                </Button>
              </div>
            )}

            {/* Stage header */}
            <header className="bento-tile flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
              <div className="min-w-0">
                <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#A1A1AA]">
                  Super-Admin | {SUPER_ADMIN_EMAILS.join(" · ")}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="truncate text-base font-semibold text-white">{activeLabel}</h1>
                  {dedicatedSimPhone && (
                    <span
                      title={`Dedicated SIM Alert Number: ${dedicatedSimPhone}`}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#222222] bg-[#050505] px-2 py-0.5 font-mono text-[10px] font-medium text-white"
                    >
                      <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                      [Dedicated SIM Active]
                    </span>
                  )}
                  {lastResetConfirmation && (
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-[#222222] bg-[#050505] px-2 py-0.5 font-mono text-[10px] text-white">
                      <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                      {lastResetConfirmation}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums">
                <span className="bento-pill px-3 py-1">
                  Fleet Lines {totalFleetLines.toLocaleString()}
                </span>
                <span className="bento-pill inline-flex items-center gap-1.5 px-3 py-1">
                  Window{" "}
                  <span
                    className={cn(
                      "h-2 w-2 rounded-full",
                      complianceNow.withinWindow ? "bg-[#10B981]" : "bg-[#EF4444]",
                    )}
                  />
                  <span className="text-white">
                    {complianceNow.isSunday
                      ? "Sunday off"
                      : complianceNow.withinWindow
                        ? "Open"
                        : "Closed"}
                  </span>
                </span>
                <span className="bento-pill px-3 py-1">
                  Mode: {effectiveAutopilotMode === "comfort" ? "BASIC" : "HYPER"}
                </span>
                <span className="bento-pill inline-flex items-center gap-1.5 px-3 py-1 text-white">
                  <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                  NAIC 570/613
                </span>
              </div>
            </header>

            {activeView === "vault" ? (
              <div className="space-y-2.5">
                <section className="bento-tile p-4">
                  <AdminHubErrorBoundary key="api-secrets-vault">
                    <ApiSecretsVault />
                  </AdminHubErrorBoundary>
                </section>
                <AdminHubErrorBoundary key="admin-alert-channels">
                  <NotificationChannelsSelector mode="admin" />
                </AdminHubErrorBoundary>
                <AdminHubErrorBoundary key="launch-readiness">
                  <LaunchReadiness />
                </AdminHubErrorBoundary>
              </div>
            ) : loading && !deckData ? (
              <div className="bento-tile p-10 text-center text-sm text-muted-foreground">
                Loading live command telemetry...
              </div>
            ) : loadError && !deckData ? (
              <div role="alert" className="bento-tile border-crimson/40 p-6 text-sm text-crimson">
                <p>{loadError}</p>
                <Button
                  type="button"
                  variant="outline"
                  className="mt-4"
                  onClick={() => void loadCommandDeck()}
                >
                  Try again
                </Button>
              </div>
            ) : deckData && activeView === "overview" ? (
              <>
                {/* Top Row: Master Agent Command & Live Voice Transcript + Live Hunter & Waitlist Feed */}
                <div className="grid gap-2.5 xl:grid-cols-[minmax(0,1fr)_360px]">
                  <section className="bento-tile min-w-0 p-2">
                    <AdminHubErrorBoundary key="brain-stage">
                      <MasterAgentCommandConsole
                        data={deckData}
                        onReload={loadCommandDeck}
                        onOpenVault={() => handleTabChange("vault")}
                        hideBottomPanels
                        stagedMutations={stagedMutations}
                        onStageMutation={handleStageMutation}
                        onApproveMutation={handleApproveMutation}
                      />
                    </AdminHubErrorBoundary>
                  </section>
                  <aside className="bento-tile p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-foreground">
                        Live Hunter &amp; Waitlist Feed
                      </h2>
                      <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        Hunter | Waitlist | Cash
                      </span>
                    </div>
                    <div className="max-h-[480px] overflow-y-auto pr-1">{liveFeed}</div>
                  </aside>
                </div>

                <DailyScalingIntelligence data={deckData} />
                <SetupPaymentApprovals />
                <SupportRequestsInbox />
                <section className="bento-tile space-y-3 p-4">
                  <div>
                    <h2 className="text-sm font-semibold text-white">
                      Core Telephony &amp; Compliance Algorithm
                    </h2>
                    <p className="text-[11px] text-[#A1A1AA]">
                      Engine limits and recipient-state calling window status.
                    </p>
                  </div>
                  <NikoAlgorithmStatus
                    states={deckData.fleet.flatMap((agency) => agency.states ?? [])}
                  />
                </section>

                {/* Bottom Row: Fleet Revenue & Conversion Charts + Runtime Watchdog & Admin-Approved Mutations */}
                <div className="grid gap-2.5 xl:grid-cols-2">
                  <section className="bento-tile p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-semibold text-white">
                          Fleet Revenue &amp; Conversion Charts
                        </h2>
                        <p className="text-[11px] text-[#A1A1AA]">
                          Live daily transfers, 8% conversion velocity, settled float &amp;
                          compliance controls
                        </p>
                      </div>
                      <span className="font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]">
                        {totalFleetLines.toLocaleString()} Active Lines
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
                      <div className="rounded-xl border border-[#222222] bg-[#050505] p-3">
                        <h3 className="text-xs font-semibold text-white">
                          Daily transfers by client
                        </h3>
                        <p className="mb-2 text-[10px] text-[#A1A1AA]">
                          Live transfers delivered today
                        </p>
                        <DailyTransfersChart data={deckData} />
                      </div>
                      <div className="rounded-xl border border-[#222222] bg-[#050505] p-3">
                        <h3 className="text-xs font-semibold text-white">Conversion velocity</h3>
                        <p className="mb-2 text-[10px] text-[#A1A1AA]">
                          Transfers / calls | 8% baseline
                        </p>
                        <ConversionVelocityList data={deckData} />
                      </div>
                      <div className="rounded-xl border border-[#222222] bg-[#050505] p-3">
                        <h3 className="text-xs font-semibold text-white">Settled revenue</h3>
                        <p className="mb-2 text-[10px] text-[#A1A1AA]">
                          Cumulative cleared payments
                        </p>
                        <SettledRevenueCurve data={deckData} />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
                      <div className="rounded-xl border border-[#222222] bg-[#050505] p-3.5">
                        <div className="mb-2 flex items-center justify-between">
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
                            Global Fleet Telemetry
                          </h3>
                          <Activity className="h-4 w-4 text-[#A1A1AA]" />
                        </div>
                        <div className="space-y-2 text-[11px] font-mono tabular-nums">
                          <div className="flex items-center justify-between rounded-lg border border-[#222222] bg-[#0E0E10] px-2.5 py-2">
                            <span className="text-[#A1A1AA]">Total Active Client Lines</span>
                            <span className="text-sm font-semibold text-white">
                              {totalFleetLines.toLocaleString()}
                            </span>
                          </div>
                          <div className="flex items-center justify-between rounded-lg border border-[#222222] bg-[#0E0E10] px-2.5 py-2">
                            <span className="text-[#A1A1AA]">Live Transfers Today</span>
                            <span className="text-sm font-semibold text-white">
                              {totalLiveTransfersToday.toLocaleString()}
                            </span>
                          </div>
                          <div className="flex items-center justify-between rounded-lg border border-[#222222] bg-[#0E0E10] px-2.5 py-2">
                            <span className="text-[#A1A1AA]">Settled Revenue</span>
                            <span className="text-sm font-semibold text-white">
                              ${totalSettledRevenueUsd.toLocaleString()}
                            </span>
                          </div>
                          <div className="flex items-center justify-between rounded-lg border border-[#222222] bg-[#0E0E10] px-2.5 py-2">
                            <span className="text-[#A1A1AA]">Baseline Transfer Target</span>
                            <span className="text-sm font-semibold text-white">8.0%</span>
                          </div>
                        </div>
                      </div>

                      <div className="rounded-xl border border-[#222222] bg-[#050505] p-3.5">
                        <div className="mb-2 flex items-center justify-between">
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
                            Whop Wallet &amp; Volume Tiers
                          </h3>
                          <Wallet className="h-4 w-4 text-[#A1A1AA]" />
                        </div>
                        <p className="text-[11px] text-[#A1A1AA]">
                          Custom deposit (min $500, partial unlock floor).
                        </p>
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          <span className="rounded-md border border-[#222222] bg-[#0E0E10] px-2 py-0.5 font-mono text-[10px] text-white">
                            $47.50 @ 100
                          </span>
                          <span className="rounded-md border border-[#222222] bg-[#0E0E10] px-2 py-0.5 font-mono text-[10px] text-white">
                            $45 @ 1k
                          </span>
                          <span className="rounded-md border border-[#222222] bg-[#0E0E10] px-2 py-0.5 font-mono text-[10px] text-[#A1A1AA]">
                            $50 base
                          </span>
                        </div>
                        <div className="mt-2.5 rounded-lg border border-[#222222] bg-[#0E0E10] p-2 text-[11px] text-[#A1A1AA]">
                          Pending approvals:{" "}
                          <span className="font-mono font-semibold text-white">
                            {pendingSettlementsCount}
                          </span>{" "}
                          (${pendingSettlementsUsd.toLocaleString()})
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="mt-2.5 h-8 w-full border-[#222222] bg-[#0E0E10] text-xs text-white hover:bg-[#161618]"
                          onClick={() => handleTabChange("approvals")}
                        >
                          Open Wallet &amp; Approvals
                        </Button>
                      </div>

                      <div className="rounded-xl border border-[#222222] bg-[#050505] p-3.5">
                        <div className="mb-2 flex items-center justify-between">
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
                            Autopilot &amp; Compliance Shield
                          </h3>
                          <ShieldCheck className="h-4 w-4 text-[#A1A1AA]" />
                        </div>
                        <div className="space-y-2 text-[11px]">
                          <div className="flex items-center justify-between rounded-lg border border-[#222222] bg-[#0E0E10] p-2">
                            <span className="text-[#A1A1AA]">State Clock</span>
                            <span className="inline-flex items-center gap-1.5 font-mono text-white">
                              <span
                                className={cn(
                                  "h-2 w-2 rounded-full",
                                  complianceNow.withinWindow ? "bg-[#10B981]" : "bg-[#EF4444]",
                                )}
                              />
                              {complianceNow.withinWindow ? "Active" : "Closed"}
                            </span>
                          </div>
                          <div className="flex items-center justify-between rounded-lg border border-[#222222] bg-[#0E0E10] p-2">
                            <span className="text-[#A1A1AA]">Sunday Blackout</span>
                            <span className="inline-flex items-center gap-1.5 font-mono text-white">
                              <span
                                className={cn(
                                  "h-2 w-2 rounded-full",
                                  complianceNow.isSunday ? "bg-[#EF4444]" : "bg-[#10B981]",
                                )}
                              />
                              {complianceNow.isSunday ? "ENFORCED" : "Clear"}
                            </span>
                          </div>
                          <div
                            role="radiogroup"
                            aria-label="Autopilot mode"
                            className="grid grid-cols-2 gap-1 rounded-full border border-[#222222] bg-[#0E0E10] p-1"
                          >
                            {(
                              [
                                { mode: "comfort", label: "Basic" },
                                { mode: "hyper_aggressive", label: "Hyper" },
                              ] as const
                            ).map((option) => {
                              const selected =
                                option.mode === "comfort"
                                  ? effectiveAutopilotMode === "comfort"
                                  : effectiveAutopilotMode === "hyper_aggressive";
                              return (
                                <button
                                  key={option.mode}
                                  type="button"
                                  role="radio"
                                  aria-checked={selected}
                                  disabled={autopilotBusy || !autopilot}
                                  onClick={() => {
                                    if (selected) return;
                                    void updateAutopilot({
                                      kind: "set_mode",
                                      operationMode: option.mode,
                                    });
                                  }}
                                  className={cn(
                                    "rounded-full px-2 py-1 text-[10px] font-medium transition-colors",
                                    selected
                                      ? "bg-white font-semibold text-[#050505]"
                                      : "text-[#A1A1AA] hover:text-white",
                                  )}
                                >
                                  {option.label}
                                </button>
                              );
                            })}
                          </div>
                          <p className="font-mono text-[10px] text-[#A1A1AA]">
                            {effectiveAutopilotMode === "comfort"
                              ? "Basic: Safe warmup · 2h retarget · Sunday Blackout & 8 AM-8 PM local."
                              : "Hyper: 60 dials/line/day · 8% target · 5m retarget · Sunday Blackout."}
                          </p>
                        </div>
                      </div>
                    </div>
                  </section>

                  <section className="bento-tile p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-semibold text-white">
                          Runtime Watchdog &amp; Admin-Approved Mutations
                        </h2>
                        <p className="text-[11px] text-[#A1A1AA]">
                          Self-healing API recovery log &amp; staged config/code approvals
                        </p>
                      </div>
                      <span className="font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]">
                        {stagedMutations.filter((m) => m.status === "pending_approval").length}{" "}
                        Pending
                      </span>
                    </div>
                    <AdminHubErrorBoundary key="watchdog-mutations-overview">
                      <div className="space-y-3">
                        <RuntimeSelfHealingPanel />
                        <SystemMutationsPanel
                          proposals={stagedMutations}
                          onApproveDeploy={handleApproveMutation}
                        />
                      </div>
                    </AdminHubErrorBoundary>
                  </section>
                </div>

                <section className="bento-tile p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-foreground">
                      Teach Niko Naturally | Hermes &amp; SKILL.md Playbook Memory
                    </h2>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      Admin-approved rules only
                    </span>
                  </div>
                  <div className="max-h-[460px] overflow-y-auto pr-1">
                    <AdminHubErrorBoundary key="hermes-teaching-overview">
                      <HermesBrainHub
                        data={deckData}
                        onReload={loadCommandDeck}
                        onOpenVault={() => handleTabChange("vault")}
                      />
                    </AdminHubErrorBoundary>
                  </div>
                </section>
              </>
            ) : deckData ? (
              <section className="bento-tile p-4">{hubBody}</section>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
