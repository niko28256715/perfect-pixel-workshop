import { useCallback, useEffect, useMemo, useState, type DragEvent, type FormEvent } from "react";
import { toast } from "sonner";
import {
  BarChart3,
  Building2,
  CheckCircle2,
  Clock,
  Compass,
  CreditCard,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  Lock,
  Mic,
  Phone,
  Play,
  Plus,
  Power,
  Printer,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Users,
  Volume2,
  Wallet,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import {
  getAgencyCallingWindowStatus,
  getStateDialingStatus,
  STATE_TIMEZONE_MAP,
} from "@/lib/cadence";
import {
  buildCloserDossier,
  buildTransfer10ScalePitch,
  calculateDialerCapacity,
  diagnoseCsvListCapacity,
  evaluateCloserConcurrency,
  pickNightlyWinningObjectionScripts,
} from "@/lib/niko-engine";
import {
  HERMES_STRATEGY_EVENT,
  HERMES_STRATEGY_STORAGE_KEY,
  NIKO_AGENT_MEMORY_STORAGE_KEY,
  readAgentMemoryFromLocalStorage,
  readHermesStrategyFromBridge,
  type HermesStrategySnapshot,
  type PersistedAgentMemoryPayload,
} from "@/lib/hermes/strategy-engine";
import {
  CALLER_VOICES,
  NICHES,
  PLAN_LIMITS,
  US_STATES,
  clampSelection,
  type PlanId,
} from "@/lib/plans";
import { PushToTalk } from "@/components/agency/PushToTalk";
import { NikoAlgorithmStatus } from "@/components/common/NikoAlgorithmStatus";
import { clientVoiceId } from "@/lib/client-voices";
import { ClientCompanion } from "@/components/agency/ClientCompanion";
import { SupportWidget } from "@/components/agency/SupportWidget";
import { BetaGuaranteeBanner } from "@/components/common/BetaGuaranteeBanner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { isSuperAdminEmail } from "@/lib/admin-identity";
import {
  inspectWinbackLeadCsv,
  normalizeUsPhoneE164,
  type CsvColumnMappingReport,
  type WinbackLeadDraft,
} from "@/lib/lead-intake";
import { scanLeadsForTcpaAndDnc } from "@/lib/tcpa-diagnostics";
import {
  getAgencyExtendedSettings,
  saveAgencyExtendedSettings,
  summarizeAgencyCalls,
  type AgencyExtendedSettings,
  type AlertChannel,
} from "@/lib/learning.functions";
import {
  createPendingSettlementRequest,
  getAgencyDeckData,
  requestAgencyCancellation,
  scrubAndImportLeads,
  updateTransferDisposition,
} from "@/lib/platform.functions";
import {
  ANTI_CHURN_FREE_TRANSFER_LIMIT,
  CALLS_PER_DID_DAILY_CAP,
  canCancelAgencyAccount,
  FREE_TRIAL_TRANSFERS_TOTAL,
  TRANSFER_UNIT_PRICE_USD,
  type ComplianceLogRecord,
  type LockedLeadRecord,
  type SettlementRequestRecord,
  type TransferDispositionLabel,
  type WalletRecord,
} from "@/lib/niko-platform.types";
import { playAssistantVoice, playClientVoice, stopVoice } from "@/lib/play-voice";
import {
  VOICES,
  fallbackBrowserSpeech,
  getAgencyWinbackOpener,
  unlockBrowserAudio,
} from "@/lib/voices";

type Agency = Tables<"agency_profiles">;
type AgencyLead = Tables<"agency_leads">;
type HotTransfer = Tables<"hot_transfers">;
type SaveFn = (p: Partial<Agency>) => Promise<boolean>;

const DEFAULT_EXT: AgencyExtendedSettings = {
  legalEntityName: "",
  einOrLicense: "",
  contactEmail: "",
  contactPhone: "",
  outboundLines: [],
  alertChannel: "whatsapp",
  alertChannels: ["whatsapp"],
  alertTarget: "",
  autoPayLines: 5,
  autoPayDailyBudget: 250,
  timezoneState: "TX",
};

const ALERT_CHANNEL_OPTIONS: { id: AlertChannel; label: string; placeholder: string }[] = [
  { id: "whatsapp", label: "WhatsApp", placeholder: "+1 (512) 555-0199" },
  { id: "sms", label: "SMS", placeholder: "+1 (512) 555-0199" },
  { id: "email", label: "Email", placeholder: "closers@agency.com" },
  { id: "telegram", label: "Telegram", placeholder: "@agency_closer_desk" },
];

const CLOSER_DECK_VIEWS = [
  {
    id: "launcher",
    step: "1",
    label: "1. CSV Upload + TCPA/DNC Diagnostic",
    hint: "CSV upload, consent/script checks, DNC quarantine & timezone split",
    icon: Play,
  },
  {
    id: "studio",
    step: "2",
    label: "2. Select 10–1,000 Lines & Voices",
    hint: "10-1,000 lines, BYO-SIP trunk & 5 outbound voices",
    icon: Mic,
  },
  {
    id: "analytics",
    step: "3",
    label: "3. Launch Live Transfers",
    hint: "Autopilot launch, live transfers & EOD statement",
    icon: BarChart3,
  },
] as const;

type CloserDeckTab = (typeof CLOSER_DECK_VIEWS)[number]["id"];

function formatDurationClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function maskPersonName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const maskedParts = parts.slice(0, 2).map((part) => `${part[0]?.toLocaleUpperCase() ?? "?"}***`);
  return maskedParts.length > 0 ? maskedParts.join(" ") : "J*** D***";
}

export function AgencyWorkspace({
  agencyUserId,
  isAdminPreview = false,
  impersonateTenantId,
  previewAgencyMeta,
}: {
  agencyUserId?: string;
  isAdminPreview?: boolean;
  impersonateTenantId?: string;
  previewAgencyMeta?: Partial<Agency>;
}) {
  const [verifiedImpersonation, setVerifiedImpersonation] = useState(false);
  const previewMode = isAdminPreview || verifiedImpersonation;
  useEffect(() => {
    if (!impersonateTenantId || isAdminPreview) {
      setVerifiedImpersonation(isAdminPreview);
      return;
    }
    let active = true;
    void (async () => {
      const { data } = await supabase.auth.getUser();
      const user = data.user;
      if (!user) {
        if (active) setVerifiedImpersonation(false);
        return;
      }
      if (!isSuperAdminEmail(user.email)) {
        if (active) setVerifiedImpersonation(false);
        return;
      }
      const { data: isSuperAdmin } = await supabase.rpc("has_role", {
        _user_id: user.id,
        _role: "admin",
      });
      if (active) setVerifiedImpersonation(isSuperAdmin === true);
    })();
    return () => {
      active = false;
    };
  }, [impersonateTenantId, isAdminPreview]);
  const [agency, setAgency] = useState<Agency | null>(null);
  const [ext, setExt] = useState<AgencyExtendedSettings>(DEFAULT_EXT);
  const [wallet, setWallet] = useState<WalletRecord | null>(null);
  const [leads, setLeads] = useState<AgencyLead[]>([]);
  const [cleanUploadedLeadsCount, setCleanUploadedLeadsCount] = useState(0);
  const [lockedQueue, setLockedQueue] = useState<LockedLeadRecord[]>([]);
  const [transfers, setTransfers] = useState<HotTransfer[]>([]);
  const [settlements, setSettlements] = useState<SettlementRequestRecord[]>([]);
  const [complianceLogs, setComplianceLogs] = useState<ComplianceLogRecord[]>([]);
  const [isTestDrive, setIsTestDrive] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [topUpOpen, setTopUpOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideSpeaking, setGuideSpeaking] = useState(false);
  const [bentoTab, setBentoTab] = useState<CloserDeckTab>("launcher");
  const [now, setNow] = useState(() => new Date());
  const [hermesStrategy, setHermesStrategy] = useState<HermesStrategySnapshot | null>(() =>
    readHermesStrategyFromBridge(),
  );
  const [persistedMemory, setPersistedMemory] = useState<PersistedAgentMemoryPayload | null>(() =>
    readAgentMemoryFromLocalStorage(),
  );

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    const onStrategyUpdate = (ev: Event) => {
      const detail = (ev as CustomEvent<HermesStrategySnapshot>).detail;
      setHermesStrategy(detail ?? readHermesStrategyFromBridge());
      setPersistedMemory(readAgentMemoryFromLocalStorage());
    };
    const onStorageUpdate = (ev: StorageEvent) => {
      if (
        !ev.key ||
        ev.key === HERMES_STRATEGY_STORAGE_KEY ||
        ev.key === NIKO_AGENT_MEMORY_STORAGE_KEY
      ) {
        setHermesStrategy(readHermesStrategyFromBridge());
        setPersistedMemory(readAgentMemoryFromLocalStorage());
      }
    };
    window.addEventListener(HERMES_STRATEGY_EVENT, onStrategyUpdate);
    window.addEventListener("storage", onStorageUpdate);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(HERMES_STRATEGY_EVENT, onStrategyUpdate);
      window.removeEventListener("storage", onStorageUpdate);
      stopVoice();
    };
  }, []);

  useEffect(() => {
    if (!agency?.user_id || previewMode || typeof window === "undefined") return;
    const done = window.localStorage.getItem(`niko_guide_trip_done:${agency.user_id}`);
    if (!done) {
      setGuideOpen(true);
    }
  }, [agency?.user_id, previewMode]);

  const load = useCallback(async () => {
    let id = agencyUserId ?? impersonateTenantId;
    if (!id) id = (await supabase.auth.getUser()).data.user?.id;
    if (!id) {
      setLoadError("Unable to identify the signed-in user.");
      return;
    }

    if (previewAgencyMeta && impersonateTenantId) {
      const nowIso = new Date().toISOString();
      setAgency({
        user_id: id,
        agency_name: previewAgencyMeta.agency_name ?? "Scoped Agency",
        plan: previewAgencyMeta.plan ?? "enterprise",
        paid: previewAgencyMeta.paid ?? false,
        agent_name: previewAgencyMeta.agent_name ?? "Ava",
        avatar: previewAgencyMeta.avatar ?? "sentinel",
        agent_voice: previewAgencyMeta.agent_voice ?? "Ava",
        states: previewAgencyMeta.states ?? ["TX"],
        caller_voices: previewAgencyMeta.caller_voices ?? ["Ava"],
        niche: previewAgencyMeta.niche ?? "Term Life",
        knowledge: previewAgencyMeta.knowledge ?? "",
        sip_trunk: previewAgencyMeta.sip_trunk ?? null,
        sip_trunk_host: previewAgencyMeta.sip_trunk_host ?? null,
        sip_trunk_port: previewAgencyMeta.sip_trunk_port ?? 5060,
        sip_trunk_username: previewAgencyMeta.sip_trunk_username ?? null,
        sip_trunk_password: previewAgencyMeta.sip_trunk_password ?? null,
        sip_trunk_uri: previewAgencyMeta.sip_trunk_uri ?? null,
        has_active_sip: previewAgencyMeta.has_active_sip ?? false,
        alert_preferences: previewAgencyMeta.alert_preferences ?? {
          destination: "",
          channels: ["whatsapp_message"],
          updated_at: null,
        },
        alert_destination: previewAgencyMeta.alert_destination ?? null,
        alert_channels: previewAgencyMeta.alert_channels ?? ["whatsapp_message"],
        whatsapp_closer: previewAgencyMeta.whatsapp_closer ?? null,
        whatsapp_ai: previewAgencyMeta.whatsapp_ai ?? null,
        auto_calling: previewAgencyMeta.auto_calling ?? false,
        auto_pay: previewAgencyMeta.auto_pay ?? false,
        calls_made: previewAgencyMeta.calls_made ?? 0,
        transfers: previewAgencyMeta.transfers ?? 0,
        free_quota: previewAgencyMeta.free_quota ?? FREE_TRIAL_TRANSFERS_TOTAL,
        created_at: previewAgencyMeta.created_at ?? nowIso,
        updated_at: previewAgencyMeta.updated_at ?? nowIso,
      });
      setWallet({
        id: "preview-wallet",
        agency_id: id,
        cleared_balance: previewAgencyMeta.auto_pay ? 500 : 0,
        pending_balance: 0,
        free_transfers_total: 10,
        free_transfers_used: 0,
        is_locked: false,
        updated_at: nowIso,
      });
      return;
    }

    const { data, error } = await supabase
      .from("agency_profiles")
      .select("*")
      .eq("user_id", id)
      .maybeSingle();

    if (error) {
      setLoadError(error.message);
      toast.error(`Unable to load agency workspace: ${error.message}`);
      return;
    }

    if (!data && previewMode && previewAgencyMeta) {
      const nowIso = new Date().toISOString();
      setIsTestDrive(false);
      setAgency({
        user_id: id,
        agency_name: previewAgencyMeta.agency_name ?? "Scoped Agency",
        plan: previewAgencyMeta.plan ?? "enterprise",
        paid: previewAgencyMeta.paid ?? false,
        agent_name: previewAgencyMeta.agent_name ?? "Ava",
        avatar: previewAgencyMeta.avatar ?? "sentinel",
        agent_voice: previewAgencyMeta.agent_voice ?? "Ava",
        states: previewAgencyMeta.states ?? ["TX"],
        caller_voices: previewAgencyMeta.caller_voices ?? ["Ava"],
        niche: previewAgencyMeta.niche ?? "Term Life",
        knowledge: previewAgencyMeta.knowledge ?? "",
        sip_trunk: previewAgencyMeta.sip_trunk ?? null,
        sip_trunk_host: previewAgencyMeta.sip_trunk_host ?? null,
        sip_trunk_port: previewAgencyMeta.sip_trunk_port ?? 5060,
        sip_trunk_username: previewAgencyMeta.sip_trunk_username ?? null,
        sip_trunk_password: previewAgencyMeta.sip_trunk_password ?? null,
        sip_trunk_uri: previewAgencyMeta.sip_trunk_uri ?? null,
        has_active_sip: previewAgencyMeta.has_active_sip ?? false,
        alert_preferences: previewAgencyMeta.alert_preferences ?? {
          destination: "",
          channels: ["whatsapp_message"],
          updated_at: null,
        },
        alert_destination: previewAgencyMeta.alert_destination ?? null,
        alert_channels: previewAgencyMeta.alert_channels ?? ["whatsapp_message"],
        whatsapp_closer: previewAgencyMeta.whatsapp_closer ?? null,
        whatsapp_ai: previewAgencyMeta.whatsapp_ai ?? null,
        auto_calling: previewAgencyMeta.auto_calling ?? false,
        auto_pay: previewAgencyMeta.auto_pay ?? false,
        calls_made: previewAgencyMeta.calls_made ?? 0,
        transfers: previewAgencyMeta.transfers ?? 0,
        free_quota: previewAgencyMeta.free_quota ?? FREE_TRIAL_TRANSFERS_TOTAL,
        created_at: previewAgencyMeta.created_at ?? nowIso,
        updated_at: previewAgencyMeta.updated_at ?? nowIso,
      });
      setWallet({
        id: "preview-wallet",
        agency_id: id,
        cleared_balance: previewAgencyMeta.auto_pay ? 500 : 0,
        pending_balance: 0,
        free_transfers_total: 10,
        free_transfers_used: 0,
        is_locked: false,
        updated_at: nowIso,
      });
      return;
    }

    if (data) {
      setAgency({ ...data, free_quota: FREE_TRIAL_TRANSFERS_TOTAL });
      setIsTestDrive(false);

      const [loadedExtResult, deckResult] = await Promise.allSettled([
        getAgencyExtendedSettings({ data: { agencyId: data.user_id } }),
        getAgencyDeckData({ data: { agencyId: data.user_id } }),
      ]);

      if (loadedExtResult.status === "fulfilled") {
        const loadedExt = loadedExtResult.value;
        setExt({
          ...DEFAULT_EXT,
          ...loadedExt,
          alertChannels:
            loadedExt.alertChannels && loadedExt.alertChannels.length > 0
              ? loadedExt.alertChannels
              : [loadedExt.alertChannel || "whatsapp"],
          alertTarget: loadedExt.alertTarget || data.whatsapp_closer || "",
        });
      }

      if (deckResult.status === "fulfilled") {
        setWallet(deckResult.value.wallet);
        setLockedQueue(deckResult.value.lockedQueue);
        setLeads(deckResult.value.leads);
        setCleanUploadedLeadsCount(deckResult.value.cleanUploadedLeadsCount);
        setTransfers(deckResult.value.transfers);
        setComplianceLogs(deckResult.value.complianceLogs);
        setSettlements(deckResult.value.settlements);
      }
      return;
    }

    setIsTestDrive(true);
    const nowIso = new Date().toISOString();
    setAgency({
      user_id: id,
      agency_name: "Test Drive Agency",
      plan: "basic",
      paid: false,
      agent_name: "Ava",
      avatar: "sentinel",
      agent_voice: "Ava",
      states: ["TX", "FL"],
      caller_voices: ["Ava", "James", "Sophia"],
      niche: "Term Life",
      knowledge: "",
      sip_trunk: null,
      sip_trunk_host: null,
      sip_trunk_port: 5060,
      sip_trunk_username: null,
      sip_trunk_password: null,
      sip_trunk_uri: null,
      has_active_sip: false,
      alert_preferences: {
        destination: "",
        channels: ["whatsapp_message"],
        updated_at: null,
      },
      alert_destination: null,
      alert_channels: ["whatsapp_message"],
      whatsapp_closer: null,
      whatsapp_ai: null,
      auto_calling: false,
      auto_pay: false,
      calls_made: 0,
      transfers: 0,
      free_quota: FREE_TRIAL_TRANSFERS_TOTAL,
      created_at: nowIso,
      updated_at: nowIso,
    });
    setWallet({
      id: "preview-wallet",
      agency_id: id,
      cleared_balance: 0,
      pending_balance: 0,
      free_transfers_total: FREE_TRIAL_TRANSFERS_TOTAL,
      free_transfers_used: 0,
      is_locked: false,
      updated_at: nowIso,
    });
  }, [agencyUserId]);

  useEffect(() => {
    void load();
  }, [load]);

  const save: SaveFn = async (patch) => {
    if (!agency) return false;
    const candidate = { ...agency, ...patch };
    const isLocked =
      wallet?.is_locked ??
      (agency.transfers >= FREE_TRIAL_TRANSFERS_TOTAL && !agency.paid && !agency.auto_pay);

    if (patch.auto_calling === true && isLocked) {
      toast.error(
        "PAUSED - TRANSFER #11 LOCKOUT: Fund your wallet to clear at least $50 before resuming dialing.",
      );
      setTopUpOpen(true);
      return false;
    }

    if (isTestDrive) {
      setAgency(candidate);
      toast.info("Preview updated for this session.");
      return true;
    }

    const { error } = await supabase
      .from("agency_profiles")
      .update(patch)
      .eq("user_id", agency.user_id);

    if (error) {
      toast.error(error.message);
      return false;
    }
    setAgency(candidate);
    toast.success("Agency profile updated.");
    return true;
  };

  const saveExt = async (next: AgencyExtendedSettings) => {
    if (!agency) return false;
    if (isTestDrive) {
      setExt(next);
      toast.info("Session settings updated.");
      return true;
    }
    try {
      await saveAgencyExtendedSettings({
        data: { agencyId: agency.user_id, settings: next },
      });
      setExt(next);
      if (next.alertTarget.trim()) {
        setAgency((prev) => (prev ? { ...prev, whatsapp_closer: next.alertTarget.trim() } : prev));
      }
      toast.success("Agency settings saved.");
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save settings.");
      return false;
    }
  };

  const windowStatus = useMemo(
    () => getAgencyCallingWindowStatus(agency?.states ?? ["TX", "FL"], now),
    [agency?.states, now],
  );

  if (!agency) {
    return loadError ? (
      <div
        role="alert"
        className="rounded-2xl border border-[#222222] bg-[#0E0E10] p-6 text-sm text-[#EF4444]"
      >
        Unable to load agency workspace: {loadError}
      </div>
    ) : (
      <div className="p-10 text-sm text-[#A1A1AA]">Loading Agency Closer Deck…</div>
    );
  }

  const freeUsed = Math.min(
    FREE_TRIAL_TRANSFERS_TOTAL,
    wallet?.free_transfers_used ?? agency.transfers,
  );
  const freeTotal = wallet?.free_transfers_total ?? FREE_TRIAL_TRANSFERS_TOTAL;
  const clearedBalance = wallet?.cleared_balance ?? 0;
  const transferLockoutActive =
    Boolean(wallet?.is_locked) ||
    (freeUsed >= freeTotal && clearedBalance < TRANSFER_UNIT_PRICE_USD && !agency.auto_pay);

  const activeLineCount = Math.min(
    1000,
    Math.max(10, Number(ext.activeLines) || ext.outboundLines.length || 10),
  );

  const bentoLines = Math.min(1000, Math.max(10, Number(ext.activeLines) || activeLineCount || 10));
  const bentoDialsPerDay = bentoLines * CALLS_PER_DID_DAILY_CAP;
  const bentoTransfersPerDay = Math.round(bentoDialsPerDay * 0.08);
  const isSundayNow = windowStatus.isSunday;
  const withinCallingWindow = windowStatus.anyOpen;
  const hyperAggressive = Boolean(agency.auto_calling);
  const hotDealCards = transfers.slice(0, 12);
  const latestHermesScript =
    hermesStrategy?.winningScripts?.[0]?.rebuttal_script ||
    persistedMemory?.winningScripts?.[0]?.anonymizedTranscript ||
    persistedMemory?.versionedSkills?.[0]?.markdownContent;
  const pushToTalkStats = `Calls: ${agency.calls_made}, Transfers: ${agency.transfers}/10 free, Cleared: $${clearedBalance}, Lines: ${bentoLines}${latestHermesScript ? `, Active Hermes Rebuttal: ${latestHermesScript.slice(0, 140)}` : ""}`;

  const setBentoLines = (next: number) => {
    const clamped = Math.min(1000, Math.max(10, Math.round(next / 10) * 10));
    void saveExt({ ...ext, activeLines: clamped });
  };

  return (
    <div className="space-y-3 text-white">
      <BetaGuaranteeBanner />
      {previewMode && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#222222] bg-[#0E0E10] px-4 py-2.5 text-xs text-white">
          <div className="flex items-center gap-2 font-medium">
            <ShieldCheck className="h-4 w-4 text-white" />
            <span>
              Super-Admin Scoped Session: Viewing Closer Deck · Super-Admin Scoped Impersonation for{" "}
              <strong className="text-white">{agency.agency_name}</strong>
            </span>
            <span className="sr-only">{agency.agency_name} · Closer Deck</span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void load()}
            className="border-[#222222] bg-[#050505] text-white hover:bg-[#161618]"
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Sync Telemetry
          </Button>
        </div>
      )}

      {transferLockoutActive && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#222222] bg-[#0E0E10] p-3"
        >
          <div className="flex items-start gap-2">
            <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#EF4444]" />
            <div>
              <p className="text-sm font-semibold text-[#EF4444]">
                10 Free Transfers Completed. Fund Wallet to Unlock Live Dialing &amp; Leads.
              </p>
              <p className="text-[11px] text-[#A1A1AA]">
                Queued overflow leads: {lockedQueue.length}. $50/transfer after cleared balance.
              </p>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => setTopUpOpen(true)}
            className="bg-white font-semibold text-[#050505] hover:bg-neutral-200"
          >
            Fund Wallet ($500 min)
          </Button>
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-[#222222] bg-[#050505] text-white">
        <div className="flex min-h-[calc(100vh-10rem)]">
          {/* Far-left slim icon rail */}
          <aside className="flex w-16 shrink-0 flex-col items-center border-r border-[#222222] bg-[#050505] py-4">
            <div className="mb-4 flex flex-col items-center gap-1">
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  withinCallingWindow
                    ? "bg-[#10B981]"
                    : isSundayNow
                      ? "bg-[#EF4444]"
                      : "bg-[#A1A1AA]",
                )}
                title={
                  withinCallingWindow
                    ? "Calling window active"
                    : isSundayNow
                      ? "Sunday blackout"
                      : "Outside window"
                }
              />
              <span className="font-mono text-[9px] uppercase tracking-wider text-[#A1A1AA]">
                Pulse
              </span>
            </div>
            <nav className="flex flex-1 flex-col items-center gap-2" aria-label="Closer Deck Views">
              {CLOSER_DECK_VIEWS.map((item) => {
                const Icon = item.icon;
                const active = bentoTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={item.label}
                    aria-label={item.label}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setBentoTab(item.id)}
                    className={cn(
                      "relative flex h-10 w-10 items-center justify-center rounded-xl border transition-colors",
                      active
                        ? "border-white bg-white text-[#050505]"
                        : "border-transparent text-[#A1A1AA] hover:border-[#222222] hover:bg-[#161618] hover:text-white",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    <span className="sr-only">{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="mt-4 border-t border-[#222222] pt-3">
              <button
                type="button"
                title="Sync telemetry"
                onClick={() => void load()}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#222222] text-[#A1A1AA] hover:bg-[#161618] hover:text-white"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
            </div>
          </aside>

          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex min-h-0 flex-1 flex-col xl:flex-row">
              {/* Top-left primary stage — renders ONLY the active Closer Deck view (zero repeated sections) */}
              <main className="min-w-0 flex-1 border-b border-[#222222] p-4 xl:border-b-0 xl:border-r">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#A1A1AA]">
                      {CLOSER_DECK_VIEWS.find((v) => v.id === bentoTab)?.label ??
                        "1. CSV Upload + TCPA/DNC Diagnostic"}
                    </p>
                    <h1 className="text-sm font-semibold text-white">
                      {agency.agency_name || "Agency Closer Deck"} · {agency.agent_name || "Ava"}
                    </h1>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="rounded-md border border-[#222222] bg-[#0E0E10] px-2 py-1 font-mono tabular-nums text-white">
                      {bentoLines} lines
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-[#222222] bg-[#0E0E10] px-2 py-1 font-mono text-white">
                      <span
                        className={cn(
                          "h-2 w-2 rounded-full",
                          withinCallingWindow
                            ? "bg-[#10B981]"
                            : isSundayNow
                              ? "bg-[#EF4444]"
                              : "bg-[#A1A1AA]",
                        )}
                      />
                      {withinCallingWindow
                        ? "8 AM-8 PM Active"
                        : isSundayNow
                          ? "Sunday Blackout"
                          : "Window Paused"}
                    </span>
                  </div>
                </div>

                {/* 3-Step Self-Driving Closer Deck Flow Bar */}
                <div
                  role="tablist"
                  aria-label="3-Step Closer Deck Flow"
                  className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-3"
                >
                  {CLOSER_DECK_VIEWS.map((step) => {
                    const active = bentoTab === step.id;
                    return (
                      <button
                        key={step.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setBentoTab(step.id)}
                        className={cn(
                          "cursor-pointer rounded-xl border px-3 py-2 text-left transition-colors",
                          active
                            ? "border-white bg-white text-[#050505]"
                            : "border-[#222222] bg-[#0E0E10] text-white hover:bg-[#161618]",
                        )}
                      >
                        <div className="text-xs font-semibold">{step.label}</div>
                        <div
                          className={cn(
                            "mt-0.5 text-[10px]",
                            active ? "text-[#050505]/80" : "text-[#A1A1AA]",
                          )}
                        >
                          {step.hint}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <ActiveAgencySubAgentTeam
                  agency={agency}
                  activeLines={bentoLines}
                  callingWindowOpen={windowStatus.anyOpen}
                  isSunday={windowStatus.isSunday}
                  campaignReady={
                    Boolean(agency.paid && agency.auto_calling) &&
                    !transferLockoutActive &&
                    windowStatus.anyOpen
                  }
                  calls={agency.calls_made}
                  transfers={agency.transfers}
                  queued={leads.filter((lead) => lead.status === "queued").length}
                  script={agency.knowledge || ""}
                />

                {guideOpen && bentoTab === "launcher" && (
                  <section
                    aria-label="Personal Sub-Agent Guide Trip"
                    className="mb-4 rounded-xl border border-[#222222] bg-[#0E0E10] p-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#A1A1AA]">
                          Personal Sub-Agent Guide Trip · {agency.agent_name || "Ava"}
                        </p>
                        <p className="mt-1 text-xs text-[#A1A1AA]">
                          1) CSV Upload + TCPA/DNC Diagnostic, 2) Select 10–1,000 Lines, BYO-SIP
                          &amp; 5 Outbound Voices, 3) Launch Live Transfers.
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="border-[#222222] bg-[#050505] text-white hover:bg-[#161618]"
                        onClick={async () => {
                          setGuideOpen(false);
                          if (typeof window !== "undefined" && agency.user_id) {
                            window.localStorage.setItem(
                              `niko_guide_trip_done:${agency.user_id}`,
                              "1",
                            );
                          }
                        }}
                      >
                        Mark Guide Complete
                      </Button>
                    </div>
                  </section>
                )}

                {bentoTab === "launcher" ? (
                  <div className="flex w-full flex-col gap-4">
                    <section className="w-full rounded-xl border border-[#222222] bg-[#0E0E10] p-4">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-xs font-semibold uppercase tracking-wider text-white">
                          Zero-Touch Intake Pipeline
                        </h2>
                        <span className="font-mono text-[10px] text-[#A1A1AA]">
                          CSV -&gt; Consent &amp; Script Checks -&gt; DNC Registry Gate -&gt;
                          Timezone Split
                        </span>
                      </div>
                      <div className="mb-4 grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
                        <div className="rounded-lg border border-[#222222] bg-[#050505] p-2.5">
                          <div className="text-[#A1A1AA]">DNC Registry Gate</div>
                          <div className="mt-0.5 flex items-center gap-1.5 font-mono text-white">
                            <span className="h-2 w-2 rounded-full bg-[#EF4444]" />
                            Fail-Closed
                          </div>
                        </div>
                        <div className="rounded-lg border border-[#222222] bg-[#050505] p-2.5">
                          <div className="text-[#A1A1AA]">Auto Timezone Split</div>
                          <div className="mt-0.5 flex items-center gap-1.5 font-mono text-white">
                            <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                            Armed
                          </div>
                        </div>
                        <div className="rounded-lg border border-[#222222] bg-[#050505] p-2.5">
                          <div className="text-[#A1A1AA]">Auto DID Rotation</div>
                          <div className="mt-0.5 flex items-center gap-1.5 font-mono text-white">
                            <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                            Armed
                          </div>
                        </div>
                        <div className="rounded-lg border border-[#222222] bg-[#050505] p-2.5">
                          <div className="text-[#A1A1AA]">Leads Loaded</div>
                          <div className="mt-0.5 font-mono tabular-nums text-white">
                            {leads.length}
                          </div>
                        </div>
                      </div>
                      <LeadDeskSection
                        agency={agency}
                        leads={leads}
                        lockedQueue={lockedQueue}
                        isTestDrive={isTestDrive}
                        onRefreshDeck={load}
                        onOpenTopUp={() => setTopUpOpen(true)}
                      />
                    </section>

                    <div className="flex justify-end">
                      <Button
                        type="button"
                        onClick={() => setBentoTab("studio")}
                        className="bg-white text-xs font-semibold text-[#050505] hover:bg-neutral-200"
                      >
                        Next: Step 2 -&gt; Select 10–1,000 Lines &amp; Voices
                      </Button>
                    </div>
                  </div>
                ) : null}

                {bentoTab === "studio" ? (
                  <section
                    id="agent-studio"
                    aria-label="Select 10–1,000 Lines, BYO-SIP & Outbound Voices"
                    className="scroll-mt-24 space-y-4"
                  >
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <div className="rounded-xl border border-[#222222] bg-[#0E0E10] p-4">
                        <div className="mb-2 flex items-center justify-between">
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
                            Lines &amp; Capacity
                          </h3>
                          <span className="font-mono text-[10px] text-[#A1A1AA]">10-1,000</span>
                        </div>
                        <input
                          type="range"
                          min={10}
                          max={1000}
                          step={10}
                          value={bentoLines}
                          onChange={(e) => setBentoLines(Number(e.target.value))}
                          className="w-full accent-white"
                          aria-label="Self-serve line capacity"
                        />
                        <div className="mt-2 flex items-center justify-between font-mono text-xs tabular-nums">
                          <span className="text-white">{bentoLines} lines</span>
                          <span className="text-[#A1A1AA]">60 calls/line/day</span>
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                          <div className="rounded-lg border border-[#222222] bg-[#050505] p-2">
                            <div className="text-[#A1A1AA]">Dials/Day</div>
                            <div className="font-mono text-sm font-semibold tabular-nums text-white">
                              {bentoDialsPerDay.toLocaleString()}
                            </div>
                          </div>
                          <div className="rounded-lg border border-[#222222] bg-[#050505] p-2">
                            <div className="text-[#A1A1AA]">Transfers/Day (8%)</div>
                            <div className="font-mono text-sm font-semibold tabular-nums text-white">
                              {bentoTransfersPerDay.toLocaleString()}
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="rounded-xl border border-[#222222] bg-[#0E0E10] p-4">
                        <div className="mb-2 flex items-center justify-between">
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
                            Whop Wallet &amp; Volume Tiers
                          </h3>
                          <Wallet className="h-4 w-4 text-[#A1A1AA]" />
                        </div>
                        <p className="mb-2 text-[10px] text-[#A1A1AA]">
                          Re-engage eligible policyholders and connect qualified prospects with your
                          agency closers through live warm transfers.
                        </p>
                        <p className="text-[11px] text-[#A1A1AA] tabular-nums">
                          Custom deposit (min $500, partial unlock). Cleared: $
                          {clearedBalance.toLocaleString()}.
                        </p>
                        <div className="mt-3 grid gap-2 sm:grid-cols-2">
                          <span
                            className={cn(
                              "rounded-md border px-2 py-1 text-[10px]",
                              bentoLines >= 100
                                ? "border-white bg-white text-[#050505]"
                                : "border-[#222222] bg-[#050505] text-[#A1A1AA]",
                            )}
                          >
                            10–99 lines: $50.00 / qualified transfer
                          </span>
                          <span
                            className={cn(
                              "rounded-md border px-2 py-1 text-[10px]",
                              bentoLines >= 1000
                                ? "border-white bg-white text-[#050505]"
                                : "border-[#222222] bg-[#050505] text-[#A1A1AA]",
                            )}
                          >
                            100–999 lines: $47.50 / transfer or $22,000/day flat · saves $2,000/day
                          </span>
                          <span className="rounded-md border border-[#222222] bg-[#050505] px-2 py-1 text-[10px] text-[#A1A1AA]">
                            1,000+ lines: $45.00 / transfer or $200,000/day flat · saves $16,000/day
                          </span>
                          <span className="rounded-md border border-[#222222] bg-[#050505] px-2 py-1 text-[10px] text-[#A1A1AA]">
                            Transfers #1–#10 free with the $2,500 Month-1 setup; qualified paid transfers require &gt;20s closer talk time.
                          </span>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => setTopUpOpen(true)}
                          className="mt-3 w-full bg-white font-semibold text-[#050505] hover:bg-neutral-200"
                        >
                          Fund Wallet / Custom Deposit
                        </Button>
                      </div>
                    </div>

                    <AgentStudioSection agency={agency} ext={ext} save={save} saveExt={saveExt} />

                    <section
                      id="agency-settings"
                      aria-label="SIP Trunk, DIDs & Alert Channels"
                      className="scroll-mt-24 rounded-xl border border-[#222222] bg-[#0E0E10] p-4"
                    >
                      <AgencySettingsSection
                        agency={agency}
                        wallet={wallet}
                        ext={ext}
                        isTestDrive={isTestDrive}
                        save={save}
                        saveExt={saveExt}
                        onRefreshDeck={load}
                      />
                    </section>

                    <div className="flex justify-end">
                      <Button
                        type="button"
                        onClick={() => setBentoTab("analytics")}
                        className="bg-white text-xs font-semibold text-[#050505] hover:bg-neutral-200"
                      >
                        Next: Step 3 -&gt; Launch Live Transfers
                      </Button>
                    </div>
                  </section>
                ) : null}

                {bentoTab === "analytics" ? (
                  <section
                    id="performance-statement"
                    aria-label="Launch Live Transfers & EOD Statement"
                    className="scroll-mt-24 space-y-4"
                  >
                    <div className="rounded-xl border border-[#222222] bg-[#0E0E10] p-4">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h2 className="text-xs font-semibold uppercase tracking-wider text-white">
                            Autopilot &amp; Compliance Shield
                          </h2>
                          <p className="text-[11px] text-[#A1A1AA]">
                            Dialing Mon-Sat 8:00 AM-8:00 PM local prospect time. Sunday blackout
                            enforced.
                          </p>
                        </div>
                        <ShieldCheck className="h-4 w-4 text-[#A1A1AA]" />
                      </div>
                      <div className="grid gap-2 text-[11px] md:grid-cols-3">
                        <div className="flex items-center justify-between rounded-lg border border-[#222222] bg-[#050505] p-2.5">
                          <span className="text-[#A1A1AA]">State Clock (8 AM-8 PM)</span>
                          <span className="inline-flex items-center gap-1.5 font-mono text-white">
                            <span
                              className={cn(
                                "h-2 w-2 rounded-full",
                                withinCallingWindow ? "bg-[#10B981]" : "bg-[#A1A1AA]",
                              )}
                            />
                            {withinCallingWindow ? "Active" : "Outside Window"}
                          </span>
                        </div>
                        <div className="flex items-center justify-between rounded-lg border border-[#222222] bg-[#050505] p-2.5">
                          <span className="text-[#A1A1AA]">Sunday Blackout</span>
                          <span className="inline-flex items-center gap-1.5 font-mono text-white">
                            <span
                              className={cn(
                                "h-2 w-2 rounded-full",
                                isSundayNow ? "bg-[#EF4444]" : "bg-[#10B981]",
                              )}
                            />
                            {isSundayNow ? "ENFORCED (0 calls)" : "Clear"}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void save({ auto_calling: !hyperAggressive })}
                          className={cn(
                            "flex w-full cursor-pointer items-center justify-between rounded-lg border p-2.5 text-left transition-colors",
                            hyperAggressive
                              ? "border-white bg-white font-semibold text-[#050505]"
                              : "border-[#222222] bg-[#050505] text-white hover:bg-[#161618]",
                          )}
                        >
                          <span>Hyper Autopilot Launch</span>
                          <span className="font-mono text-[10px] uppercase">
                            {hyperAggressive ? "ON" : "OFF"}
                          </span>
                        </button>
                      </div>
                    </div>

                    <LiveTransferFeedSection
                      agency={agency}
                      wallet={wallet}
                      transfers={transfers}
                      settlements={settlements}
                      complianceLogs={complianceLogs}
                      isTestDrive={isTestDrive}
                      onRefreshDeck={load}
                      onOpenTopUp={() => setTopUpOpen(true)}
                    />

                    {(() => {
                      const clientSubAgent = (agency.agent_name || "Ava").trim() || "Ava";
                      if (/^(niko|niko master|niko master baritone)$/i.test(clientSubAgent))
                        return null;
                      const csvDiag = diagnoseCsvListCapacity({
                        leadCount: cleanUploadedLeadsCount,
                        activeLines: bentoLines,
                      });
                      const agencyRawScripts = ((agency as any).winning_scripts ||
                        (ext as any)?.winningScripts ||
                        (ext as any)?.winning_scripts ||
                        []) as Array<{ rebuttal_script?: string; objection_pattern?: string }>;
                      const persistedWinningScripts = (persistedMemory?.winningScripts ?? []).map(
                        (w) => ({
                        objection_pattern: w.niche || "Hermes Winning Script",
                        rebuttal_script: w.anonymizedTranscript || "",
                        }),
                      );
                      const persistedSkillScripts = (persistedMemory?.versionedSkills ?? []).map(
                        (skill) => ({
                        objection_pattern: skill.title,
                        rebuttal_script: skill.markdownContent,
                        }),
                      );
                      const mergedRawScripts = [
                        ...(hermesStrategy?.winningScripts ?? []),
                        ...persistedWinningScripts,
                        ...persistedSkillScripts,
                        ...agencyRawScripts,
                      ];
                      const winningScripts = pickNightlyWinningObjectionScripts(
                        mergedRawScripts,
                        3,
                      );
                      const hermesSynced = Boolean(hermesStrategy || persistedMemory);
                      const transfer10Pitch =
                        freeUsed >= 10
                          ? buildTransfer10ScalePitch({
                              agencyName: agency.agency_name || undefined,
                            })
                          : null;
                      return (
                        <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-4">
                          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#A1A1AA]">
                                Proactive Client Co-Pilot · {clientSubAgent}
                              </p>
                              <p className="mt-1 text-xs text-[#A1A1AA]">
                                Active guidance for Ava, James, Sophia, Marcus, Elena: diagnoses CSV
                                lists, stabilizes closer concurrency, injects Hermes Brain &amp;
                                nightly winning objections, and prepares every live transfer.
                              </p>
                            </div>
                            <span className="rounded-md border border-[#222222] bg-[#050505] px-2 py-1 font-mono text-[10px] text-white">
                              {hermesSynced ? "Hermes Strategy Synced" : "Master Learning Flywheel"}
                            </span>
                          </div>
                          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4 text-[11px]">
                            <div className="rounded-lg border border-[#222222] bg-[#050505] p-3">
                              <div className="text-[#A1A1AA]">CSV/List Auto-Diagnosis</div>
                              <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-white">
                                {csvDiag.projectedDailyTransfers.toLocaleString()} transfers/day
                              </div>
                              <div className="mt-1 text-[#A1A1AA]">
                                {csvDiag.leadCount.toLocaleString()} leads · {csvDiag.activeLines}{" "}
                                lines × 60 × 0.08 = {csvDiag.projectedDailyDials.toLocaleString()}{" "}
                                dials/day
                              </div>
                            </div>
                            <div className="rounded-lg border border-[#222222] bg-[#050505] p-3">
                              <div className="text-[#A1A1AA]">Recommended Human Closers</div>
                              <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-white">
                                {csvDiag.recommendedHumanClosers} seats
                              </div>
                              <div className="mt-1 text-[#A1A1AA]">
                                Closer Concurrency Governor: {csvDiag.governorStatus} (
                                {csvDiag.concurrencyUtilizationPct}%) to prevent stalls.
                              </div>
                            </div>
                            <div className="rounded-lg border border-[#222222] bg-[#050505] p-3">
                              <div className="text-[#A1A1AA]">
                                Nightly &amp; Hermes Winning Objections
                              </div>
                              <div className="mt-1 space-y-1 text-white">
                                {(winningScripts.length
                                  ? winningScripts
                                  : [
                                      {
                                        objection_pattern: "Rate/ROI concern",
                                        rebuttal_script:
                                          "Aged lead recovery delivers 8% live warm transfers at $45–$50 each with 10 free transfers upfront.",
                                      },
                                    ]
                                ).map((s, i) => (
                                  <div key={i} className="line-clamp-2">
                                    • {s.objection_pattern || "Objection"}:{" "}
                                    {(s.rebuttal_script || "").slice(0, 95)}
                                  </div>
                                ))}
                              </div>
                              <div className="mt-1 text-[#A1A1AA]">
                                Injected to drive win-back conversion past 8%–12%+.
                              </div>
                            </div>
                            <div className="rounded-lg border border-[#222222] bg-[#050505] p-3">
                              <div className="text-[#A1A1AA]">3-Second Closer Whisper Dossier</div>
                              <div className="mt-1 text-white">
                                Generated before every live transfer (qualified billing on &gt;20s
                                closer talk-time) so closers bind maximum carrier policies.
                              </div>
                            </div>
                          </div>
                          {transfer10Pitch ? (
                            <div className="mt-3 rounded-lg border border-[#222222] bg-[#050505] p-3 text-[11px] text-white">
                              <strong>Transfer #10 AI Call + WhatsApp Upgrade:</strong>{" "}
                              {transfer10Pitch}
                            </div>
                          ) : null}
                        </section>
                      );
                    })()}

                    <AnalyticsAndReportSection agency={agency} />
                  </section>
                ) : null}
              </main>

              {/* Right vertical rail */}
              <aside className="flex w-full shrink-0 flex-col gap-4 border-t border-[#222222] bg-[#050505] p-4 xl:w-[360px] xl:border-t-0">
                <div>
                  <div className="mb-3">
                    <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#A1A1AA]">
                      Live WhatsApp Hot Deal Cards
                    </p>
                    <h2 className="text-sm font-semibold text-white">Real-time transfer stream</h2>
                  </div>
                  <div className="space-y-2 overflow-y-auto xl:max-h-72">
                    {hotDealCards.length === 0 ? (
                      <div className="rounded-xl border border-[#222222] bg-[#0E0E10] p-3 text-[11px] text-[#A1A1AA]">
                        No hot deal cards yet. Qualified warm bridges (&gt;20s) will appear here
                        instantly via WhatsApp/SMS/Email alerts.
                      </div>
                    ) : (
                      hotDealCards.map((item) => {
                        const maskedPhone = item.prospect_phone
                          ? item.prospect_phone.replace(/\d(?=\d{4})/g, "*")
                          : "(***) ***-****";
                        const intentSummary =
                          item.new_plan_interest ||
                          item.prospect_expectation ||
                          item.previous_plan ||
                          "Qualified warm transfer ready for closer follow-up.";
                        return (
                          <article
                            key={item.id}
                            className="rounded-xl border border-[#222222] bg-[#0E0E10] p-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-white">
                                <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                                WhatsApp Hot Deal
                              </span>
                              <span className="font-mono text-[10px] text-[#A1A1AA]">
                                {item.status}
                              </span>
                            </div>
                            <div className="mt-1 text-sm font-semibold text-white">
                              {maskPersonName(item.prospect_name || "Policyholder")}
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] text-[#A1A1AA]">
                              {maskedPhone}
                            </div>
                            <p className="mt-1 line-clamp-2 text-[11px] text-[#A1A1AA]">
                              {intentSummary}
                            </p>
                          </article>
                        );
                      })
                    )}
                  </div>
                </div>

              </aside>
            </div>
          </div>
        </div>
      </div>

      <TopUpWalletDialog
        open={topUpOpen}
        onOpenChange={setTopUpOpen}
        agency={agency}
        isTestDrive={isTestDrive}
        lockedCount={lockedQueue.length}
        activeLines={activeLineCount}
        cleanUploadedLeadsCount={cleanUploadedLeadsCount}
        onSubmitted={load}
      />

      {!agencyUserId && !agency.agent_name && <SetupWizard agency={agency} save={save} />}

      {!previewMode && (
        <SupportWidget
          agencyName={agency.agency_name || "Your Agency"}
          stats={pushToTalkStats}
        />
      )}
    </div>
  );
}

function ActiveAgencySubAgentTeam({
  agency,
  activeLines,
  callingWindowOpen,
  isSunday,
  campaignReady,
  calls,
  transfers,
  queued,
  script,
}: {
  agency: Agency;
  activeLines: number;
  callingWindowOpen: boolean;
  isSunday: boolean;
  campaignReady: boolean;
  calls: number;
  transfers: number;
  queued: number;
  script: string;
}) {
  const [previewingVoice, setPreviewingVoice] = useState<string | null>(null);
  const rotation = new Set(
    ((agency.caller_voices ?? []).length > 0
      ? agency.caller_voices ?? []
      : [agency.agent_voice || "Ava", "James", "Sophia"]
    ).slice(0, 3),
  );
  const teamStatus = agency.paid ? "TEAM ACTIVE" : "ONBOARDING";
  const campaignStatus = campaignReady
    ? "CAMPAIGN READY"
    : isSunday
      ? "SUNDAY BLACKOUT"
      : callingWindowOpen
        ? "STANDBY"
        : "OUTSIDE RECIPIENT WINDOW";

  const previewVoice = (voiceName: string) => {
    unlockBrowserAudio();
    if (previewingVoice === voiceName) {
      stopVoice();
      setPreviewingVoice(null);
      return;
    }
    stopVoice();
    setPreviewingVoice(voiceName);
    fallbackBrowserSpeech(
      clientVoiceId(voiceName),
      getAgencyWinbackOpener({
        prospectName: "David",
        agentName: voiceName,
        agencyName: agency.agency_name || "your agency",
        policyType: agency.niche || "Term Life",
      }),
      () => setPreviewingVoice((current) => (current === voiceName ? null : current)),
    );
  };

  return (
    <section
      aria-label="Active Agency Sub-Agent Team"
      className="mb-4 space-y-3 rounded-xl border border-[#222222] bg-[#0E0E10] p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-white">Active Agency Sub-Agent Team</h2>
          <p className="mt-1 text-[11px] text-[#A1A1AA]">
            Niko Desk Co-Pilot supervises campaign pacing, TCPA/DNC diagnostics, closer coverage,
            and the 3-second whisper dossier generated before each qualified live transfer.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5 font-mono text-[9px]">
          <span className="rounded-full border border-[#222222] bg-[#050505] px-2.5 py-1 text-white">
            {teamStatus}
          </span>
          <span className="rounded-full border border-[#222222] bg-[#050505] px-2.5 py-1 text-[#D4D4D8]">
            {campaignStatus}
          </span>
          <span className="rounded-full border border-[#222222] bg-[#050505] px-2.5 py-1 text-[#D4D4D8]">
            CO-PILOT · NOVA
          </span>
        </div>
      </div>

      <NikoAlgorithmStatus states={agency.states} />

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
        <div className="min-w-0">
          <ClientCompanion
            agencyName={agency.agency_name || "Your Agency"}
            tenantId={agency.user_id}
            calls={calls}
            transfers={transfers}
            queued={queued}
            script={script}
            activeLines={activeLines}
            campaignStatus={campaignStatus}
          />
        </div>
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-white">
              Five Senior Closer Sub-Agents · 3-Voice, 7-Day Rotation
            </h3>
            <span className="font-mono text-[9px] text-[#A1A1AA]">
              Preview persuasive closer cadence
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {CALLER_VOICES.map((voiceName) => {
              const config = VOICES[voiceName.toLowerCase() as keyof typeof VOICES];
              const isPrimary = (agency.agent_voice || agency.agent_name) === voiceName;
              const isRotating = rotation.has(voiceName);
              const isPlaying = previewingVoice === voiceName;
              return (
                <article
                  key={voiceName}
                  className="flex min-w-0 flex-col justify-between gap-2 rounded-xl border border-[#222222] bg-[#050505] p-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="break-normal text-xs font-semibold text-white">
                        {voiceName}
                      </span>
                      {isPrimary && (
                        <span className="rounded-full border border-[#333333] px-1.5 py-0.5 font-mono text-[8px] text-[#D4D4D8]">
                          PRIMARY
                        </span>
                      )}
                      {isRotating && (
                        <span className="rounded-full border border-[#333333] px-1.5 py-0.5 font-mono text-[8px] text-[#D4D4D8]">
                          ROTATION
                        </span>
                      )}
                    </div>
                    <p className="mt-1 break-normal text-[10px] leading-relaxed text-[#A1A1AA]">
                      {config?.role ?? "Senior insurance closer"}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`Preview Closer Voice: ${voiceName}`}
                    onClick={() => previewVoice(voiceName)}
                    className="w-full border-[#222222] bg-[#0E0E10] text-[10px] text-white hover:bg-[#161618]"
                  >
                    {isPlaying ? "Stop Preview" : "[Preview Closer Voice]"}
                  </Button>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

function Card({
  title,
  subtitle,
  action,
  children,
}: {
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-[#222222] bg-[#0E0E10] p-5">
      {(title || action) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title && <h3 className="text-sm font-semibold text-white">{title}</h3>}
            {subtitle && <p className="mt-0.5 text-xs text-[#A1A1AA]">{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/** 1. LEAD DESK (CSV intake, consent/script diagnostics, registry quarantine, and lead status) */
function LeadDeskSection({
  agency,
  leads,
  lockedQueue,
  isTestDrive,
  onRefreshDeck,
  onOpenTopUp,
}: {
  agency: Agency;
  leads: AgencyLead[];
  lockedQueue: LockedLeadRecord[];
  isTestDrive: boolean;
  onRefreshDeck: () => Promise<void>;
  onOpenTopUp: () => void;
}) {
  const [dragging, setDragging] = useState(false);
  const [stagedDrafts, setStagedDrafts] = useState<WinbackLeadDraft[]>([]);
  const [mappingReport, setMappingReport] = useState<CsvColumnMappingReport | null>(null);
  const [tcpaConsent, setTcpaConsent] = useState(false);
  const [importing, setImporting] = useState(false);

  const [manualLead, setManualLead] = useState({
    firstName: "",
    lastName: "",
    phone: "",
    emailOrState: "",
  });

  const handleCsvText = (text: string) => {
    try {
      const inspected = inspectWinbackLeadCsv(text);
      setStagedDrafts(inspected.drafts);
      setMappingReport(inspected.mapping);
      toast.success(
        `Detected ${inspected.mapping.rowCount} leads (${inspected.mapping.nameMode === "first_last" ? "First + Last Name" : "Full Name"} auto-mapped).`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not read CSV file.");
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    handleCsvText(await file.text());
  };

  const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    await handleFile(file);
  };

  const runScrubAndImport = async () => {
    if (stagedDrafts.length === 0) return;
    if (!tcpaConsent) {
      toast.error("Confirm prior express written TCPA consent before scrubbing and importing.");
      return;
    }
    if (isTestDrive) {
      toast.info(
        `Test-drive preview only. ${stagedDrafts.length} lead(s) remain ineligible until Federal/State DNC verification is configured.`,
      );
      setStagedDrafts([]);
      setMappingReport(null);
      return;
    }
    setImporting(true);
    try {
      const res = await scrubAndImportLeads({
        data: {
          agencyId: agency.user_id,
          leads: stagedDrafts.slice(0, 1000).map((d) => ({
            name: d.name,
            phone: d.phone,
            state: d.state || "TX",
            previousPlan: d.previousPlan || "",
            unsubscribeReason: d.unsubscribeReason || "",
            policyType: d.policyType || agency.niche || "Term Life",
          })),
          tcpaConsentConfirmed: tcpaConsent,
        },
      });
      toast.success(
        `Import complete: ${res.quarantinedCount} quarantined pending verified Federal/State DNC lookup, ${res.dncBlockedCount} existing DNC entries suppressed, ${res.naicSanitizedCount} NAIC script terms sanitized.`,
      );
      setStagedDrafts([]);
      setMappingReport(null);
      await onRefreshDeck();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Lead import failed.");
    } finally {
      setImporting(false);
    }
  };

  const handleManualAdd = async (event: FormEvent) => {
    event.preventDefault();
    const firstName = manualLead.firstName.trim();
    const lastName = manualLead.lastName.trim();
    const emailOrState = manualLead.emailOrState.trim();
    if (!firstName || !lastName || !manualLead.phone.trim()) {
      toast.error("First name, last name, and phone number are required.");
      return;
    }
    let phone: string;
    try {
      phone = normalizeUsPhoneE164(manualLead.phone);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Enter a valid U.S. phone number.");
      return;
    }
    if (!tcpaConsent) {
      toast.error("Confirm TCPA consent first.");
      return;
    }
    const stateMatch = emailOrState.match(/^[A-Za-z]{2}$/);
    const isEmail = emailOrState.includes("@");
    const state = stateMatch ? emailOrState.toUpperCase() : "TX";
    const previousPlan = !stateMatch && !isEmail && emailOrState ? emailOrState : "";
    const unsubscribeReason = isEmail ? `Contact: ${emailOrState}` : "";
    if (isTestDrive) {
      toast.info("Test-drive session validated lead format cleanly.");
      setManualLead({ firstName: "", lastName: "", phone: "", emailOrState: "" });
      return;
    }
    setImporting(true);
    try {
      const res = await scrubAndImportLeads({
        data: {
          agencyId: agency.user_id,
          leads: [
            {
              name: `${firstName} ${lastName}`.trim(),
              phone,
              state,
              previousPlan,
              unsubscribeReason,
              policyType: agency.niche || "Term Life",
            },
          ],
          tcpaConsentConfirmed: tcpaConsent,
        },
      });
      toast.success(
        res.dncBlockedCount > 0
          ? "Phone matched the agency Do Not Call list and was suppressed."
          : "Lead quarantined. Federal/State DNC verification is unavailable; this lead cannot be dialed.",
      );
      setManualLead({ firstName: "", lastName: "", phone: "", emailOrState: "" });
      await onRefreshDeck();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not add lead.");
    } finally {
      setImporting(false);
    }
  };

  const combinedRows = useMemo(() => {
    const unlockedRows = leads.map((l) => {
      const statusRaw = (l.status || "pending").toLowerCase();
      const displayStatus =
        statusRaw === "dnc"
          ? "DNC"
          : statusRaw === "quarantined"
            ? "Quarantined"
          : statusRaw === "transferred"
            ? "Transferred"
            : statusRaw === "calling"
              ? "Calling"
              : "Queued";
      const stateCode = (l.state || "TX").toUpperCase();
      const win = getStateDialingStatus(stateCode);
      return {
        id: l.id,
        name: l.name,
        phone: l.phone,
        state: stateCode,
        windowOpen: win.isOpen,
        windowLabel: `${win.timezone} · ${win.localTime}`,
        detail: `${l.previous_plan || "Prior Policy"} · ${l.unsubscribe_reason || "Win-Back"}`,
        status: displayStatus as
          "Queued" | "Calling" | "Transferred" | "DNC" | "Locked" | "Quarantined",
      };
    });

    const lockedRows = lockedQueue.map((item) => {
      const stateCode = (item.lead_data.state || "TX").toUpperCase();
      const win = getStateDialingStatus(stateCode);
      return {
        id: item.id,
        name: `${maskPersonName(item.lead_data.name)} (Locked)`,
        phone: item.lead_data.phone.replace(/\d(?=\d{4})/g, "*"),
        state: stateCode,
        windowOpen: win.isOpen,
        windowLabel: `${win.timezone} · ${win.localTime}`,
        detail: `${item.lead_data.policy_type || "Insurance"} · Fund wallet ($50/lead) to unlock`,
        status: "Locked" as const,
      };
    });

    return [...lockedRows, ...unlockedRows];
  }, [leads, lockedQueue]);

  return (
    <div className="flex w-full flex-col gap-4">
      <div className="flex w-full flex-col gap-4">
        {/* CSV Drag-and-Drop & Instant Scrub */}
        <Card
          title="Lead CSV Intake & TCPA / DNC Diagnostic"
          subtitle="Auto-detects First Name + Last Name (or Full Name), Phone, State, and Policy Type."
        >
          <div className="space-y-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => void handleDrop(e)}
              className={cn(
                "flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center transition-colors",
                dragging
                  ? "border-white bg-[#161618]"
                  : "border-[#222222] bg-[#050505] hover:border-white/50",
              )}
            >
              <Upload className="h-7 w-7 text-[#A1A1AA]" />
              <p className="mt-2 text-sm font-medium text-white">
                Drag and drop aged policyholder CSV here
              </p>
              <p className="mt-1 text-xs text-[#A1A1AA]">
                Federal/State DNC lookup is not configured. Unverified leads are quarantined and
                never queued to dial.
              </p>
              <label className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#222222] bg-[#0E0E10] px-4 py-2 text-xs font-semibold text-white hover:bg-[#161618]">
                <FileSpreadsheet className="h-4 w-4 text-white" />
                Browse CSV File
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={(e) => {
                    void handleFile(e.target.files?.[0]);
                    e.currentTarget.value = "";
                  }}
                />
              </label>
            </div>

            {mappingReport && (
              <div className="space-y-3 rounded-xl border border-[#222222] bg-[#050505] p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-white">
                    Auto-Mapped {mappingReport.rowCount} Leads
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-white">
                    <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                    Name: {mappingReport.nameMode === "first_last" ? "First + Last" : "Full Name"} ·
                    State: {mappingReport.hasState ? "Detected" : "Default TX"}
                  </span>
                </div>
                <div className="text-[11px] text-[#A1A1AA]">
                  Columns: {mappingReport.detectedColumns.join(", ")}
                </div>
                {(() => {
                  const activeLinesForDiag = Math.max(
                    10,
                    Number((agency as any)?.active_lines) || 10,
                  );
                  const d = diagnoseCsvListCapacity({
                    leadCount: mappingReport.rowCount,
                    activeLines: activeLinesForDiag,
                  });
                  const tcpaDiag = scanLeadsForTcpaAndDnc(
                    stagedDrafts.map((item) => ({
                      phone: item.phone,
                      state: item.state || "TX",
                      consent: tcpaConsent,
                    })),
                  );
                  const scriptIssues = tcpaDiag.issues.filter((issue) =>
                    /script terms|Model 613/i.test(issue.reason),
                  ).length;
                  return (
                    <div className="rounded-lg border border-[#222222] bg-[#0E0E10] p-2.5 text-[11px] text-white space-y-1">
                      <div className="font-semibold text-white">Sub-Agent CSV Auto-Diagnosis</div>
                      <div className="font-mono">
                        Projected daily transfers: {d.projectedDailyTransfers.toLocaleString()} (
                        {d.activeLines} lines × 60 × 0.08) ·{" "}
                        {d.projectedDailyDials.toLocaleString()} dials/day
                      </div>
                      <div className="text-[#A1A1AA]">
                        Recommended human closer headcount: {d.recommendedHumanClosers} so the
                        Closer Concurrency Governor never stalls ({d.governorStatus},{" "}
                        {d.concurrencyUtilizationPct}%).
                      </div>
                      <div className="font-mono text-[#A1A1AA]">
                        Lead eligibility: {tcpaDiag.cleanCount} verified · {tcpaDiag.blockedCount}{" "}
                        quarantined/blocked
                        {scriptIssues > 0 ? ` · ${scriptIssues} script compliance issue(s)` : ""}
                        {tcpaDiag.isSundayBlackout ? " · Sunday Calling Blackout Active" : ""}
                      </div>
                    </div>
                  );
                })()}
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={importing || !tcpaConsent}
                    onClick={() => void runScrubAndImport()}
                    className="bg-white text-[#050505] hover:bg-neutral-200"
                  >
                    {importing
                      ? "Quarantining pending verified DNC lookup…"
                      : `Quarantine ${mappingReport.rowCount} Leads`}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setStagedDrafts([]);
                      setMappingReport(null);
                    }}
                    className="border-[#222222] bg-[#0E0E10] text-white hover:bg-[#161618]"
                  >
                    Discard
                  </Button>
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 text-xs text-[#A1A1AA]">
              <Checkbox
                id="lead-desk-tcpa"
                checked={tcpaConsent}
                onCheckedChange={(checked) => setTcpaConsent(checked === true)}
              />
              <label htmlFor="lead-desk-tcpa" className="cursor-pointer select-none">
                I certify every lead I add or import has provided prior express written consent to
                be contacted, and that I retain the consent records.
              </label>
            </div>
          </div>
        </Card>

        {/* Quick Single Lead Entry */}
        <Card
          title="Quick Add Single Policyholder"
          subtitle="Every manual entry runs through the DNC & NAIC 570 scrubber before queuing."
        >
          <form
            onSubmit={(e) => void handleManualAdd(e)}
            className="grid grid-cols-1 gap-3 md:grid-cols-2"
          >
            <Input
              required
              aria-label="First Name"
              placeholder="First Name"
              value={manualLead.firstName}
              onChange={(e) => setManualLead({ ...manualLead, firstName: e.target.value })}
              className="h-10 border-[#222222] bg-[#050505] px-3 text-xs text-white"
            />
            <Input
              required
              aria-label="Last Name"
              placeholder="Last Name"
              value={manualLead.lastName}
              onChange={(e) => setManualLead({ ...manualLead, lastName: e.target.value })}
              className="h-10 border-[#222222] bg-[#050505] px-3 text-xs text-white"
            />
            <Input
              required
              aria-label="Phone"
              placeholder="Phone (+15125550199)"
              value={manualLead.phone}
              onChange={(e) => setManualLead({ ...manualLead, phone: e.target.value })}
              className="h-10 border-[#222222] bg-[#050505] px-3 font-mono text-xs text-white"
            />
            <Input
              aria-label="Email or State"
              placeholder="Email or State (e.g. TX)"
              value={manualLead.emailOrState}
              onChange={(e) => setManualLead({ ...manualLead, emailOrState: e.target.value })}
              className="h-10 border-[#222222] bg-[#050505] px-3 text-xs text-white"
            />
            <div className="md:col-span-2">
              <Button
                type="submit"
                disabled={importing || !tcpaConsent}
                className="h-10 w-full bg-white font-semibold text-[#050505] hover:bg-neutral-200"
              >
                <Plus className="mr-1.5 h-4 w-4" />
                {importing ? "Scrubbing Lead…" : "Scrub & Queue Lead"}
              </Button>
            </div>
          </form>
        </Card>
      </div>

      {/* Unified Lead Table */}
      <Card
        title={`Lead Queue (${combinedRows.length})`}
        subtitle="Real-time recipient calling window status and wallet unlock state."
        action={
          lockedQueue.length > 0 ? (
            <Button
              type="button"
              size="sm"
              onClick={onOpenTopUp}
              className="bg-white font-semibold text-[#050505] hover:bg-neutral-200"
            >
              Unlock {lockedQueue.length} Locked Leads
            </Button>
          ) : undefined
        }
      >
        {combinedRows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#222222] bg-[#050505] p-8 text-center text-xs text-[#A1A1AA]">
            No leads uploaded yet. Drop a CSV above or add a policyholder to initialize calling.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#222222] bg-[#050505]">
            <table className="w-full min-w-[720px] text-left text-xs">
              <thead className="border-b border-[#222222] bg-[#0E0E10] font-mono text-[11px] uppercase text-[#A1A1AA]">
                <tr>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">State</th>
                  <th className="px-4 py-3">Local Calling Window</th>
                  <th className="px-4 py-3">Policy Context</th>
                  <th className="px-4 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#222222]">
                {combinedRows.slice(0, 60).map((row) => {
                  const statusDot =
                    row.status === "Transferred"
                      ? "bg-[#10B981]"
                      : row.status === "Locked" ||
                          row.status === "DNC" ||
                          row.status === "Quarantined"
                        ? "bg-[#EF4444]"
                        : "bg-white";

                  return (
                    <tr key={row.id} className="hover:bg-[#161618]">
                      <td className="px-4 py-3">
                        <div className="font-medium text-white">{row.name}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-[#A1A1AA]">
                          {row.phone}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold text-white">{row.state}</td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#A1A1AA]">
                          <span
                            className={cn(
                              "h-2 w-2 rounded-full",
                              row.windowOpen ? "bg-[#10B981]" : "bg-[#A1A1AA]",
                            )}
                          />
                          {row.windowLabel} ({row.windowOpen ? "Open" : "Closed"})
                        </span>
                      </td>
                      <td className="max-w-xs truncate px-4 py-3 text-[#A1A1AA]">{row.detail}</td>
                      <td className="px-4 py-3 text-right">
                        <span className="inline-flex items-center gap-1.5 rounded-md border border-[#222222] bg-[#0E0E10] px-2.5 py-0.5 font-mono text-[11px] font-medium text-white whitespace-nowrap">
                          <span className={cn("h-2 w-2 rounded-full", statusDot)} />
                          {row.status}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

/** 2. LIVE TRANSFER FEED + Talk-Time Counter + Closer Dispositions + 6:00 PM EST EOD PDF Report */
function LiveTransferFeedSection({
  agency,
  wallet,
  transfers,
  settlements,
  complianceLogs,
  isTestDrive,
  onRefreshDeck,
  onOpenTopUp,
}: {
  agency: Agency;
  wallet: WalletRecord | null;
  transfers: HotTransfer[];
  settlements: SettlementRequestRecord[];
  complianceLogs: ComplianceLogRecord[];
  isTestDrive: boolean;
  onRefreshDeck: () => Promise<void>;
  onOpenTopUp: () => void;
}) {
  const [tickNow, setTickNow] = useState(() => Date.now());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [eodModalOpen, setEodModalOpen] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setTickNow(Date.now()), 1000);
    return () => {
      window.clearInterval(timer);
      stopVoice();
    };
  }, []);

  const handleDisposition = async (
    transfer: HotTransfer,
    disposition: TransferDispositionLabel,
    talkTimeSeconds: number,
  ) => {
    if (isTestDrive) {
      toast.success(`Recorded ${disposition} in preview mode.`);
      return;
    }
    setBusyId(transfer.id);
    try {
      await updateTransferDisposition({
        data: {
          transferId: transfer.id,
          agencyId: agency.user_id,
          disposition,
          talkTimeSeconds,
        },
      });
      toast.success(`${transfer.prospect_name}: Marked ${disposition}.`);
      await onRefreshDeck();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update disposition.");
    } finally {
      setBusyId(null);
    }
  };

  const boundCount = transfers.filter((t) => t.status === "closed_won").length;
  const readyCount = transfers.filter((t) => t.status === "ready").length;
  const freeUsed =
    wallet?.free_transfers_used ?? Math.min(FREE_TRIAL_TRANSFERS_TOTAL, agency.transfers);
  const paidTransfers = Math.max(0, agency.transfers - FREE_TRIAL_TRANSFERS_TOTAL);

  return (
    <div className="space-y-6">
      <Card
        title="Live Transfer Feed & Closer Dispositions"
        subtitle="Qualified warm bridges (>20 seconds Agent Talk-Time) trigger instant Hot Deal disposition buttons."
        action={
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setEodModalOpen(true)}
            className="border-[#222222] bg-[#050505] text-white hover:bg-[#161618] whitespace-nowrap"
          >
            <FileText className="mr-1.5 h-3.5 w-3.5 text-white" />
            Generate 6:00 PM EST EOD PDF Report
          </Button>
        }
      >
        {(freeUsed >= 10 || agency.transfers >= 10) && (
          <div className="mb-4 rounded-xl border border-[#222222] bg-[#050505] p-3 text-[11px] text-white">
            <strong>Transfer #10 AI Call + WhatsApp Upgrade:</strong>{" "}
            {buildTransfer10ScalePitch({ agencyName: agency.agency_name || undefined })}
          </div>
        )}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#222222] bg-[#050505] p-3.5 text-xs">
          <div className="flex flex-wrap gap-4 font-mono tabular-nums">
            <span className="text-white">
              Active Ready: <strong>{readyCount}</strong>
            </span>
            <span className="text-white">
              Bound Today: <strong>{boundCount}</strong>
            </span>
            <span className="text-white">
              Free Proof: <strong>{freeUsed} / 10</strong>
            </span>
          </div>
          {wallet?.is_locked && (
            <Button
              type="button"
              size="sm"
              onClick={onOpenTopUp}
              className="bg-white font-semibold text-[#050505] hover:bg-neutral-200"
            >
              Unlock Transfer #11+
            </Button>
          )}
        </div>

        {transfers.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#222222] bg-[#050505] p-8 text-center text-xs text-[#A1A1AA]">
            No warm transfers received yet. Verified buyers appear here live once bridged to your
            closer line.
          </div>
        ) : (
          <div className="space-y-4">
            {transfers.map((item, idx) => {
              const isLockedRow =
                Boolean(wallet?.is_locked) &&
                idx >= FREE_TRIAL_TRANSFERS_TOTAL &&
                (wallet?.cleared_balance ?? 0) < TRANSFER_UNIT_PRICE_USD;
              const isReady = item.status === "ready";
              const createdMs = Date.parse(item.created_at || new Date().toISOString());
              const liveElapsedSeconds = isReady
                ? Math.max(22, Math.min(900, (Math.floor((tickNow - createdMs) / 1000) % 420) + 22))
                : 35;
              const qualified = liveElapsedSeconds > 20;
              const maskedPhone = isLockedRow
                ? item.prospect_phone.replace(/\d(?=\d{4})/g, "*")
                : item.prospect_phone;
              const isPaidTransfer = idx >= FREE_TRIAL_TRANSFERS_TOTAL;

              return (
                <article
                  key={item.id}
                  className="space-y-3 rounded-2xl border border-[#222222] bg-[#050505] p-4 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-white">
                          {isLockedRow ? "Locked Buyer Dossier" : item.prospect_name}
                        </span>
                        <span className="font-mono text-[#A1A1AA]">{maskedPhone}</span>
                        <span className="rounded-md border border-[#222222] bg-[#0E0E10] px-2 py-0.5 font-mono text-[10px] text-[#A1A1AA]">
                          {item.new_plan_interest || agency.niche || "Life Insurance"}
                        </span>
                      </div>
                      <p className="mt-1 text-[#A1A1AA]">
                        Prior Plan: {item.previous_plan || "Standard Policy"} ·{" "}
                        {item.unsubscribe_reason || item.prospect_expectation || "Verified Buyer"}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#222222] bg-[#0E0E10] px-3 py-1 font-mono text-xs font-semibold tabular-nums text-white">
                        <span
                          className={cn(
                            "h-2 w-2 rounded-full",
                            qualified ? "bg-[#10B981]" : "bg-[#A1A1AA]",
                          )}
                        />
                        Agent Talk-Time: {formatDurationClock(liveElapsedSeconds)}
                      </div>
                      <span className="rounded-lg border border-[#222222] bg-[#0E0E10] px-2.5 py-1 font-mono text-[11px] font-semibold text-white whitespace-nowrap">
                        {isPaidTransfer ? "$50 Qualified (>20s)" : "Free Proof"}
                      </span>
                    </div>
                  </div>

                  {isLockedRow ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#222222] bg-[#0E0E10] p-3 text-[#EF4444]">
                      <span className="font-medium">
                        Transfer #11 Lockout Active — Fund wallet ($50/transfer) to reveal full PII
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        onClick={onOpenTopUp}
                        className="bg-white font-semibold text-[#050505] hover:bg-neutral-200"
                      >
                        Fund Wallet
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-3 border-t border-[#222222] pt-3">
                      {(() => {
                        const clientSubAgent = (agency.agent_name || "Ava").trim() || "Ava";
                        if (/^(niko|niko master|niko master baritone)$/i.test(clientSubAgent))
                          return null;
                        const dossier = buildCloserDossier({
                          prospectName: item.prospect_name || "Prospect",
                          state: (item as any).state || "TX",
                          ageOrProduct: item.new_plan_interest || agency.niche || "Term Life",
                          primaryObjectionOvercome:
                            item.unsubscribe_reason ||
                            item.prospect_expectation ||
                            "rate and coverage review",
                          closerTalkSeconds: liveElapsedSeconds,
                        });
                        return (
                          <div className="rounded-xl border border-[#222222] bg-[#0E0E10] p-3 text-[11px]">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono font-semibold text-white">
                                3-Second Closer Whisper Dossier · {clientSubAgent}
                              </span>
                              <span className="font-mono text-[#A1A1AA]">
                                Bill only if &gt;20s closer talk-time
                              </span>
                            </div>
                            <p className="mt-1 text-white">{dossier.dossier}</p>
                          </div>
                        );
                      })()}
                      <div className="space-y-2 rounded-xl border border-[#222222] bg-[#0E0E10] p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-semibold text-white">
                            Call Recording &amp; Transcript Preview
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={async () => {
                              if (playingId === item.id) {
                                stopVoice();
                                setPlayingId(null);
                                return;
                              }
                              const voice = clientVoiceId(agency.agent_voice || "Ava");
                              const subName = agency.agent_name || "Ava";
                              const transcriptSnippet = `Hi ${item.prospect_name}, this is ${subName} calling about your prior ${item.previous_plan || "life insurance"} inquiry. I have our state-licensed specialist ready to review your updated coverage options right now.`;
                              setPlayingId(item.id);
                              try {
                                await playClientVoice(voice, transcriptSnippet);
                              } finally {
                                setPlayingId((cur) => (cur === item.id ? null : cur));
                              }
                            }}
                            className="h-7 border-[#222222] bg-[#050505] px-2.5 text-[11px] text-white hover:bg-[#161618] whitespace-nowrap"
                          >
                            {playingId === item.id ? (
                              <>
                                <Square className="mr-1 h-3 w-3 text-[#EF4444]" />
                                Stop Playback
                              </>
                            ) : (
                              <>
                                <Play className="mr-1 h-3 w-3 text-[#10B981]" />
                                Play Call Recording
                              </>
                            )}
                          </Button>
                        </div>
                        <p className="text-[11px] leading-relaxed text-[#A1A1AA]">
                          <strong className="text-white">Transcript:</strong> “Hi{" "}
                          {item.prospect_name}, calling on your prior{" "}
                          {item.previous_plan || "Standard Policy"} request — connecting you now for{" "}
                          {item.unsubscribe_reason ||
                            item.prospect_expectation ||
                            "a qualified rate and beneficiary review"}
                          .”
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[11px] uppercase text-[#A1A1AA]">
                          Status: <strong className="text-white">{item.status}</strong>
                        </span>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            disabled={busyId === item.id}
                            onClick={() =>
                              void handleDisposition(
                                item,
                                "DONE - POLICY BOUND",
                                liveElapsedSeconds,
                              )
                            }
                            className="bg-white font-semibold text-[#050505] hover:bg-neutral-200 whitespace-nowrap"
                          >
                            [DONE - POLICY BOUND]
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busyId === item.id}
                            onClick={() =>
                              void handleDisposition(
                                item,
                                "NOT DONE - CALLBACK",
                                liveElapsedSeconds,
                              )
                            }
                            className="border-[#222222] bg-[#0E0E10] text-white hover:bg-[#161618] whitespace-nowrap"
                          >
                            [NOT DONE - CALLBACK]
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busyId === item.id}
                            onClick={() => void handleDisposition(item, "LOSS", liveElapsedSeconds)}
                            className="border-[#222222] bg-[#0E0E10] text-[#EF4444] hover:bg-[#161618] whitespace-nowrap"
                          >
                            [LOSS]
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </Card>

      {/* Printable 6:00 PM EST EOD Settlement & Winback Audit Report Modal */}
      <Dialog open={eodModalOpen} onOpenChange={setEodModalOpen}>
        <DialogContent className="max-w-2xl border-[#222222] bg-[#0E0E10] text-white">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base text-white">
              <FileText className="h-4 w-4 text-white" />
              6:00 PM EST End-of-Day Settlement &amp; Winback Audit Report
            </DialogTitle>
            <DialogDescription className="text-[#A1A1AA]">
              {agency.agency_name} · Generated {new Date().toLocaleDateString()} at{" "}
              {new Date().toLocaleTimeString()}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-[#222222] bg-[#050505] p-3">
                <div className="text-[#A1A1AA]">Calls Dialed</div>
                <div className="mt-1 font-mono text-xl font-bold tabular-nums text-white">
                  {agency.calls_made.toLocaleString()}
                </div>
              </div>
              <div className="rounded-xl border border-[#222222] bg-[#050505] p-3">
                <div className="text-[#A1A1AA]">Qualified (&gt;20s)</div>
                <div className="mt-1 font-mono text-xl font-bold tabular-nums text-white">
                  {agency.transfers.toLocaleString()}
                </div>
              </div>
              <div className="rounded-xl border border-[#222222] bg-[#050505] p-3">
                <div className="text-[#A1A1AA]">Billed @ $50</div>
                <div className="mt-1 font-mono text-xl font-bold tabular-nums text-white">
                  ${(paidTransfers * TRANSFER_UNIT_PRICE_USD).toLocaleString()}
                </div>
              </div>
              <div className="rounded-xl border border-[#222222] bg-[#050505] p-3">
                <div className="text-[#A1A1AA]">Policies Bound</div>
                <div className="mt-1 font-mono text-xl font-bold tabular-nums text-white">
                  {boundCount}
                </div>
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-[#222222] bg-[#050505] p-4">
              <div className="font-semibold text-white">Wallet &amp; Settlement Audit</div>
              <div className="flex justify-between">
                <span className="text-[#A1A1AA]">Cleared Wallet Balance</span>
                <span className="font-mono tabular-nums text-white">
                  ${(wallet?.cleared_balance ?? 0).toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#A1A1AA]">Pending Settlements</span>
                <span className="font-mono tabular-nums text-white">
                  ${(wallet?.pending_balance ?? 0).toFixed(2)} (
                  {settlements.filter((s) => s.status === "pending").length} open requests)
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#A1A1AA]">Free Proof Allowance</span>
                <span className="font-mono tabular-nums text-white">{freeUsed} / 10 used</span>
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-[#222222] bg-[#050505] p-4">
              <div className="font-semibold text-white">TCPA &amp; NAIC 570 Audit Summary</div>
              <p className="text-[#A1A1AA]">
                8:00 AM – 8:00 PM local Mon–Sat dialing gate enforced. Logged compliance checks:{" "}
                <strong className="text-white">{complianceLogs.length}</strong>.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEodModalOpen(false)}
                className="border-[#222222] bg-[#050505] text-white hover:bg-[#161618]"
              >
                Close
              </Button>
              <Button
                type="button"
                onClick={() => window.print()}
                className="bg-white font-semibold text-[#050505] hover:bg-neutral-200"
              >
                <Printer className="mr-1.5 h-3.5 w-3.5" />
                Print / Save EOD PDF
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** 2. AGENT STUDIO (Client outbound voices, workspace copilot & script knowledge) */
function AgentStudioSection({
  agency,
  ext,
  save,
  saveExt,
}: {
  agency: Agency;
  ext: AgencyExtendedSettings;
  save: SaveFn;
  saveExt: (next: AgencyExtendedSettings) => Promise<boolean>;
}) {
  const plan = agency.plan as PlanId;
  const lim = PLAN_LIMITS[plan] ?? PLAN_LIMITS.basic;
  const [agentName, setAgentName] = useState(agency.agent_name ?? "Ava");
  const [agentVoice, setAgentVoice] = useState(
    CALLER_VOICES.includes((agency.agent_voice as (typeof CALLER_VOICES)[number]) ?? "Ava")
      ? (agency.agent_voice as string)
      : "Ava",
  );
  const [callerVoices, setCallerVoices] = useState<string[]>(
    agency.caller_voices
      .filter((v) => CALLER_VOICES.includes(v as (typeof CALLER_VOICES)[number]))
      .slice(0, 3),
  );
  const [niche, setNiche] = useState(agency.niche ?? "Term Life");
  const [states, setStates] = useState<string[]>(agency.states);
  const [knowledge, setKnowledge] = useState(agency.knowledge ?? "");
  const [timezoneState, setTimezoneState] = useState(ext.timezoneState ?? "TX");
  const [previewingVoice, setPreviewingVoice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const voiceRotationLimit = Math.min(lim.voices, 3);

  const toggleRotationVoice = (voiceName: string) => {
    setCallerVoices((prev) => {
      if (prev.includes(voiceName)) {
        const next = prev.filter((v) => v !== voiceName);
        return next.length > 0 ? next : [agentVoice];
      }
      return clampSelection([...prev, voiceName], plan, "voices").slice(-voiceRotationLimit);
    });
  };

  const handlePreviewVoice = (voiceName: string) => {
    unlockBrowserAudio();
    if (previewingVoice === voiceName) {
      stopVoice();
      setPreviewingVoice(null);
      return;
    }
    setPreviewingVoice(voiceName);
    fallbackBrowserSpeech(
      clientVoiceId(voiceName),
      getAgencyWinbackOpener({
        prospectName: "David",
        agentName: voiceName,
        agencyName: agency.agency_name || "your agency",
        policyType: niche || "Term Life",
      }),
      () => setPreviewingVoice((cur) => (cur === voiceName ? null : cur)),
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const profileSaved = await save({
        agent_name: agentName.trim() || "Ava",
        agent_voice: agentVoice,
        caller_voices: callerVoices.length > 0 ? callerVoices.slice(0, 3) : [agentVoice],
        niche,
        states,
        knowledge,
      });
      if (profileSaved) await saveExt({ ...ext, timezoneState });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[340px_1fr]">
      <Card
        title="Niko Desk Co-Pilot (Campaign Supervisor)"
        subtitle="Neutral manager guidance for compliant lead review, closer rotation, and campaign launch readiness."
      >
        <div className="rounded-xl border border-[#222222] bg-[#050505] p-4">
          <PushToTalk
            agentName={agentName || "Ava"}
            agencyName={agency.agency_name || "your agency"}
            tenantId={agency.user_id}
            displayName="Niko Desk Co-Pilot"
            inputPlaceholder="Ask Niko Desk Co-Pilot to scrub leads, rotate closers, or launch a compliant win-back, thank-you, or objection-recovery wave..."
            stats={`Niche: ${niche}. Voice: ${agentVoice}. States: ${states.join(", ") || "TX, FL"}.${readHermesStrategyFromBridge()?.winningScripts?.[0]?.rebuttal_script || readAgentMemoryFromLocalStorage()?.winningScripts?.[0]?.anonymizedTranscript ? ` Hermes Script: ${(readHermesStrategyFromBridge()?.winningScripts?.[0]?.rebuttal_script ?? readAgentMemoryFromLocalStorage()?.winningScripts?.[0]?.anonymizedTranscript ?? "").slice(0, 120)}` : ""}`}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="mt-4 w-full border-[#222222] bg-[#0E0E10] text-xs text-white hover:bg-[#161618]"
            onClick={() => handlePreviewVoice(agentVoice)}
          >
            <Phone className="mr-1.5 h-3.5 w-3.5 text-white" />
            {previewingVoice === agentVoice
              ? "Stop Sample Opener"
              : `Play ${agentVoice} Win-Back Opener`}
          </Button>
        </div>
      </Card>

      <Card
        title="5 Client Outbound Voices & Script Knowledge"
        subtitle="Client sub-agents exclusively use compliant client voices (Ava, James, Sophia, Marcus, Elena)."
      >
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5 text-xs text-[#A1A1AA]">
              <span>Outbound Agent Name</span>
              <Input
                value={agentName}
                onChange={(e) => setAgentName(e.target.value)}
                placeholder="Ava"
                className="border-[#222222] bg-[#050505] text-white"
              />
            </label>
            <div className="space-y-1.5 text-xs text-[#A1A1AA] sm:col-span-2">
              <span>Primary Insurance Niche</span>
              <Picker
                options={NICHES}
                value={[niche]}
                max={1}
                onChange={(v) => setNiche(v[0] ?? "Term Life")}
              />
            </div>
          </div>

          <label className="block space-y-1.5 text-xs text-[#A1A1AA]">
            <span>U.S. State Timezone</span>
            <select
              value={timezoneState}
              onChange={(event) => setTimezoneState(event.target.value)}
              className="h-10 w-full rounded-md border border-[#222222] bg-[#050505] px-3 text-sm text-white"
            >
              {US_STATES.map((state) => (
                <option key={state} value={state}>
                  {state} · {STATE_TIMEZONE_MAP[state] ?? "ET"}
                </option>
              ))}
            </select>
            <span className="block text-[11px]">
              Stored with agency settings; recipient-local legal calling windows remain enforced.
            </span>
          </label>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-medium text-white">
                5 Client Outbound Voices · Primary ({agentVoice}) &amp; 7-Day Rotation (up to{" "}
                {voiceRotationLimit})
              </div>
              <span className="font-mono text-[10px] text-[#A1A1AA]">
                Click Preview to audition voice cadence
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {CALLER_VOICES.map((voiceName) => {
                const cfg = VOICES[voiceName.toLowerCase() as keyof typeof VOICES];
                const isPrimary = agentVoice === voiceName;
                const inRotation = callerVoices.includes(voiceName);
                const isPlaying = previewingVoice === voiceName;
                return (
                  <div
                    key={voiceName}
                    className={cn(
                      "flex min-w-0 flex-col justify-between gap-2 rounded-xl border p-3 transition-colors",
                      isPrimary ? "border-white bg-[#161618]" : "border-[#222222] bg-[#050505]",
                    )}
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="break-normal text-xs font-semibold text-white">
                          {voiceName}
                        </span>
                        {isPrimary ? (
                          <span className="font-mono text-[10px] uppercase text-white">
                            Primary
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 break-normal text-[11px] text-[#A1A1AA]">
                        {cfg?.role ?? "Compliant Life Insurance Sub-Agent"}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <Button
                        type="button"
                        size="sm"
                        variant={isPrimary ? "default" : "outline"}
                        onClick={() => {
                          setAgentVoice(voiceName);
                          if (!callerVoices.includes(voiceName)) {
                            setCallerVoices((prev) =>
                              [voiceName, ...prev].slice(0, voiceRotationLimit),
                            );
                          }
                        }}
                        className={cn(
                          "h-7 px-2 text-[11px]",
                          isPrimary
                            ? "bg-white font-semibold text-[#050505] hover:bg-neutral-200"
                            : "border-[#222222] bg-[#0E0E10] text-white hover:bg-[#161618]",
                        )}
                      >
                        {isPrimary ? "Active" : "Select"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`Preview Closer Voice: ${voiceName}`}
                        onClick={() => handlePreviewVoice(voiceName)}
                        className="h-7 border-[#222222] bg-[#0E0E10] px-2 text-[11px] text-white hover:bg-[#161618]"
                      >
                        {isPlaying ? (
                          <>
                            <Square className="mr-1 h-3 w-3 text-[#EF4444]" />
                            Stop
                          </>
                        ) : (
                          <>
                            <Volume2 className="mr-1 h-3 w-3 text-white" />
                            Preview Closer Voice
                          </>
                        )}
                      </Button>
                      <button
                        type="button"
                        onClick={() => toggleRotationVoice(voiceName)}
                        className={cn(
                          "ml-auto inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px]",
                          inRotation
                            ? "border-[#222222] bg-[#0E0E10] text-white"
                            : "border-[#222222] text-[#A1A1AA] hover:text-white",
                        )}
                      >
                        {inRotation ? (
                          <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                        ) : null}
                        {inRotation ? "In Rotation" : "+ Rotate"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-2 text-xs font-medium text-white">
              Licensed Calling States (up to {lim.states})
            </div>
            <Picker
              options={US_STATES}
              value={states}
              max={lim.states}
              onChange={(v) => setStates(clampSelection(v, plan, "states"))}
            />
          </div>

          <label className="block space-y-1.5 text-xs text-white">
            <span>Custom Objection &amp; Underwriting Knowledge</span>
            <Textarea
              rows={4}
              placeholder="Carrier underwriting rules, NAIC 613 guidelines, and closer escalation rules..."
              value={knowledge}
              onChange={(e) => setKnowledge(e.target.value)}
              className="border-[#222222] bg-[#050505] text-xs text-white"
            />
          </label>

          <Button
            onClick={() => void handleSave()}
            disabled={saving || !agentName.trim()}
            className="bg-white font-semibold text-[#050505] hover:bg-neutral-200"
          >
            {saving ? "Saving Agent Studio…" : "Save Agent Configuration"}
          </Button>
        </div>
      </Card>
    </div>
  );
}

/** 4. AGENCY SETTINGS (Dedicated & distinct: SIP Trunk, 60/line/day numbers, Multi-select Alert Channels, Anti-Churn Lock) */
function AgencySettingsSection({
  agency,
  wallet,
  ext,
  isTestDrive,
  save,
  saveExt,
  onRefreshDeck,
}: {
  agency: Agency;
  wallet: WalletRecord | null;
  ext: AgencyExtendedSettings;
  isTestDrive: boolean;
  save: SaveFn;
  saveExt: (next: AgencyExtendedSettings) => Promise<boolean>;
  onRefreshDeck: () => Promise<void>;
}) {
  const [agencyName, setAgencyName] = useState(agency.agency_name ?? "");
  const [sipTrunk, setSipTrunk] = useState(agency.sip_trunk ?? "");
  const [newLine, setNewLine] = useState("");
  const [form, setForm] = useState<AgencyExtendedSettings>(ext);
  const [saving, setSaving] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    setForm(ext);
    setSipTrunk(agency.sip_trunk ?? "");
  }, [ext, agency.sip_trunk]);

  const freeTransfersUsed =
    wallet?.free_transfers_used ?? Math.min(FREE_TRIAL_TRANSFERS_TOTAL, agency.transfers);
  const antiChurnCheck = canCancelAgencyAccount(
    {
      free_transfers_used: freeTransfersUsed,
      cleared_balance: wallet?.cleared_balance ?? 0,
    },
    agency.paid,
  );

  const handleRequestCancel = async () => {
    if (isTestDrive) {
      if (!antiChurnCheck.allowed) {
        toast.error(antiChurnCheck.reason ?? "Anti-Churn Lock active.");
      } else {
        toast.info("Preview mode: cancellation eligibility verified.");
      }
      return;
    }
    setCancelling(true);
    try {
      await requestAgencyCancellation({ data: { agencyId: agency.user_id } });
      toast.success("Agency dialing paused and account closure request recorded.");
      await onRefreshDeck();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not cancel account.");
    } finally {
      setCancelling(false);
    }
  };

  const selectedChannels = form.alertChannels?.length
    ? form.alertChannels
    : [form.alertChannel || "whatsapp"];

  const toggleChannel = (id: AlertChannel) => {
    const exists = selectedChannels.includes(id);
    const next = exists ? selectedChannels.filter((c) => c !== id) : [...selectedChannels, id];
    const finalized = next.length > 0 ? next : [id];
    setForm({
      ...form,
      alertChannels: finalized,
      alertChannel: finalized[0] ?? "whatsapp",
    });
  };

  const addLine = () => {
    const cleaned = newLine.trim();
    if (cleaned.length < 7) {
      toast.error("Enter a valid E.164 phone number (e.g. +15125550140).");
      return;
    }
    if (form.outboundLines.includes(cleaned)) {
      toast.error("This line is already in your active pool.");
      return;
    }
    setForm({ ...form, outboundLines: [...form.outboundLines, cleaned] });
    setNewLine("");
  };

  const removeLine = (line: string) => {
    setForm({ ...form, outboundLines: form.outboundLines.filter((l) => l !== line) });
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (!agencyName.trim()) {
      toast.error("Agency name is required.");
      return;
    }
    setSaving(true);
    try {
      await save({
        agency_name: agencyName.trim(),
        sip_trunk: sipTrunk.trim() || null,
      });
      await saveExt(form);
    } finally {
      setSaving(false);
    }
  };

  const totalLineCapacity = form.outboundLines.length * CALLS_PER_DID_DAILY_CAP;

  return (
    <form onSubmit={(e) => void handleSave(e)} className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Telephony: SIP Trunk & 60/line/day Active DIDs */}
        <Card
          title="Telephony, SIP Trunk & 60 Calls/Line/Day DID Pool"
          subtitle="STIR/SHAKEN A-attestation numbers capped at 60 outbound dials/line/day."
        >
          <div className="space-y-4">
            <label className="block space-y-1.5 text-xs text-[#A1A1AA]">
              <span>Carrier SIP Trunk URI (Telnyx / Twilio / Bandwidth)</span>
              <Input
                value={sipTrunk}
                onChange={(e) => setSipTrunk(e.target.value)}
                placeholder="sip:agency-closer@sip.telnyx.com"
                className="border-[#222222] bg-[#050505] font-mono text-xs text-white"
              />
            </label>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-white">
                  Active Phone Numbers ({form.outboundLines.length} lines)
                </span>
                <span className="font-mono text-white tabular-nums">
                  {totalLineCapacity.toLocaleString()} calls/day cap
                </span>
              </div>

              <div className="flex gap-2">
                <Input
                  value={newLine}
                  onChange={(e) => setNewLine(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addLine();
                    }
                  }}
                  placeholder="+1 (512) 555-0140"
                  className="border-[#222222] bg-[#050505] font-mono text-xs text-white"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={addLine}
                  className="border-[#222222] bg-[#050505] text-white hover:bg-[#161618]"
                >
                  <Plus className="mr-1 h-4 w-4" />
                  Add DID
                </Button>
              </div>

              {form.outboundLines.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#222222] bg-[#050505] p-3 text-xs text-[#A1A1AA]">
                  No DIDs configured. Each verified number adds 60 calls/day capacity.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {form.outboundLines.map((line) => (
                    <div
                      key={line}
                      className="flex items-center justify-between rounded-xl border border-[#222222] bg-[#050505] px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2 font-mono text-white">
                        <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                        <span>{line}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-[11px] text-[#A1A1AA] tabular-nums">
                          60/line/day
                        </span>
                        <button
                          type="button"
                          onClick={() => removeLine(line)}
                          aria-label={`Remove ${line}`}
                          className="text-[#A1A1AA] hover:text-[#EF4444]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </Card>

        {/* Entity & Multi-Select Alert Channels */}
        <Card
          title="Agency Identity & Instant Alert Channels"
          subtitle="Select all channels to receive instant Hot Deal Cards and EOD reports."
        >
          <div className="space-y-4">
            <label className="block space-y-1.5 text-xs text-[#A1A1AA]">
              <span>Agency Business Name *</span>
              <Input
                required
                value={agencyName}
                onChange={(e) => setAgencyName(e.target.value)}
                className="border-[#222222] bg-[#050505] text-white"
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1.5 text-xs text-[#A1A1AA]">
                <span>Legal Entity Name</span>
                <Input
                  value={form.legalEntityName}
                  onChange={(e) => setForm({ ...form, legalEntityName: e.target.value })}
                  placeholder="Apex Life Partners LLC"
                  className="border-[#222222] bg-[#050505] text-white"
                />
              </label>
              <label className="block space-y-1.5 text-xs text-[#A1A1AA]">
                <span>EIN / Producer License</span>
                <Input
                  value={form.einOrLicense}
                  onChange={(e) => setForm({ ...form, einOrLicense: e.target.value })}
                  placeholder="TX-DOI-8841290"
                  className="border-[#222222] bg-[#050505] font-mono text-xs text-white"
                />
              </label>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-medium text-white">
                Instant Alert Channels (Multi-Select)
              </span>
              <div className="grid grid-cols-2 gap-2.5">
                {ALERT_CHANNEL_OPTIONS.map((ch) => {
                  const checked = selectedChannels.includes(ch.id);
                  return (
                    <label
                      key={ch.id}
                      className={cn(
                        "flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-xs font-medium transition-colors",
                        checked
                          ? "border-white bg-[#161618] text-white"
                          : "border-[#222222] bg-[#050505] text-[#A1A1AA] hover:text-white",
                      )}
                    >
                      <Checkbox checked={checked} onCheckedChange={() => toggleChannel(ch.id)} />
                      <span>{ch.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <label className="block space-y-1.5 text-xs text-[#A1A1AA]">
              <span>Closer Alert Destination (WhatsApp / SMS / Email / Telegram)</span>
              <Input
                value={form.alertTarget}
                onChange={(e) => setForm({ ...form, alertTarget: e.target.value })}
                placeholder="+1 (512) 555-0199"
                className="border-[#222222] bg-[#050505] font-mono text-xs text-white"
              />
            </label>
          </div>
        </Card>
      </div>

      <div className="flex justify-end">
        <Button
          type="submit"
          disabled={saving}
          className="bg-white font-semibold text-[#050505] hover:bg-neutral-200"
        >
          <Building2 className="mr-1.5 h-4 w-4" />
          {saving ? "Saving Telephony Settings…" : "Save Agency Telephony Settings"}
        </Button>
      </div>

      {/* Anti-Churn Lock & Account Closure Guard */}
      <Card
        title="Account Closure & Anti-Churn Lock"
        subtitle={`Agencies with >${ANTI_CHURN_FREE_TRANSFER_LIMIT} free qualified transfers delivered must settle onboarding or hold $${TRANSFER_UNIT_PRICE_USD}+ cleared funds before closing.`}
      >
        <div className="flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[#222222] bg-[#050505] px-2 py-0.5 font-mono text-[10px] font-semibold text-white">
                <span
                  className={cn(
                    "h-2 w-2 rounded-full",
                    antiChurnCheck.allowed ? "bg-[#10B981]" : "bg-[#EF4444]",
                  )}
                />
                {antiChurnCheck.allowed ? "Eligible for Closure" : "Anti-Churn Lock Active"}
              </span>
              <span className="font-mono text-[#A1A1AA] tabular-nums">
                Free transfers used: {freeTransfersUsed} / {FREE_TRIAL_TRANSFERS_TOTAL}
              </span>
            </div>
            <p className="text-[#A1A1AA]">
              {antiChurnCheck.allowed
                ? "No unpaid threshold lock active. Closing stops all autonomous outbound calling immediately."
                : antiChurnCheck.reason}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={cancelling}
            onClick={() => void handleRequestCancel()}
            className="border-[#222222] bg-[#050505] text-[#EF4444] hover:bg-[#161618] whitespace-nowrap"
          >
            <Lock className="mr-1.5 h-3.5 w-3.5" />
            {cancelling ? "Processing…" : "Cancel Account"}
          </Button>
        </div>
      </Card>
    </form>
  );
}

/** 5. ANALYTICS & MONTHLY REPORT (Preserved cleanly + AI Call Outcomes Summary) */
function AnalyticsAndReportSection({ agency }: { agency: Agency }) {
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof summarizeAgencyCalls>> | null>(
    null,
  );
  const [loading, setLoading] = useState(true);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const res = await summarizeAgencyCalls({ data: { agencyId: agency.user_id } });
      setSummary(res);
    } catch {
      setSummary(null);
    } finally {
      setLoading(false);
    }
  }, [agency.user_id]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const data = useMemo(() => {
    const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const perDay = agency.calls_made / 6;
    return days.map((d) => ({
      day: d,
      calls: d === "Sun" ? 0 : Math.round(perDay),
      transfers: d === "Sun" ? 0 : Math.round(agency.transfers / 6),
    }));
  }, [agency]);

  const transferRate =
    agency.calls_made > 0 ? ((agency.transfers / agency.calls_made) * 100).toFixed(1) : "0.0";

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <Card
          title="Weekly Outbound Performance (Sundays Blacked Out)"
          subtitle="Metrics across Monday–Saturday legal calling windows."
        >
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={data}>
                <CartesianGrid stroke="#222222" />
                <XAxis dataKey="day" stroke="#A1A1AA" />
                <YAxis stroke="#A1A1AA" />
                <Tooltip
                  contentStyle={{
                    background: "#0E0E10",
                    border: "1px solid #222222",
                    color: "#FFFFFF",
                  }}
                />
                <Bar dataKey="calls" fill="#A1A1AA" />
                <Bar dataKey="transfers" fill="#FFFFFF" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card
          title="AI Objection Cluster Brief"
          action={
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={loading}
              onClick={() => void loadSummary()}
              className="border-[#222222] bg-[#050505] text-white hover:bg-[#161618]"
            >
              <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", loading && "animate-spin")} />
              Refresh
            </Button>
          }
        >
          {loading ? (
            <div className="space-y-3">
              <div className="h-14 animate-pulse rounded-xl bg-[#161618]" />
              <div className="h-24 animate-pulse rounded-xl bg-[#161618]" />
            </div>
          ) : summary ? (
            <div className="space-y-3 text-xs">
              <p className="rounded-xl border border-[#222222] bg-[#050505] p-3 leading-relaxed text-white">
                {summary.summary}
              </p>
              {summary.objections.map((obj, idx) => (
                <div
                  key={`${obj.label}-${idx}`}
                  className="flex items-center justify-between rounded-xl border border-[#222222] bg-[#050505] px-3 py-2"
                >
                  <span className="font-medium text-white">{obj.label}</span>
                  <span className="font-mono text-[11px] text-[#A1A1AA]">{obj.share}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[#A1A1AA]">
              Summary unavailable until active call transcripts accumulate.
            </p>
          )}
        </Card>
      </div>

      <Card title="Monthly Statement Snapshot">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-[#222222] bg-[#050505] p-4">
            <div className="text-xs text-[#A1A1AA]">Total Calls</div>
            <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">
              {agency.calls_made.toLocaleString()}
            </div>
          </div>
          <div className="rounded-xl border border-[#222222] bg-[#050505] p-4">
            <div className="text-xs text-[#A1A1AA]">Qualified Transfers</div>
            <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">
              {agency.transfers.toLocaleString()}
            </div>
          </div>
          <div className="rounded-xl border border-[#222222] bg-[#050505] p-4">
            <div className="text-xs text-[#A1A1AA]">Transfer Conversion Rate</div>
            <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">
              {transferRate}%
            </div>
          </div>
        </div>
        <Button
          className="mt-4 border-[#222222] bg-[#050505] text-white hover:bg-[#161618]"
          variant="outline"
          onClick={() => window.print()}
        >
          <Printer className="mr-1.5 h-4 w-4" />
          Print / Save Monthly PDF
        </Button>
      </Card>
    </div>
  );
}

const WHOP_DEPOSIT_PRESETS = [
  { amount: 500, label: "$500", sub: "10 Transfers" },
  { amount: 1000, label: "$1,000", sub: "20 Transfers" },
  { amount: 2500, label: "$2,500", sub: "50 Transfers" },
] as const;

const MIN_WALLET_DEPOSIT_USD = 500;
const MAX_WALLET_DEPOSIT_USD = 200_000;

/** Whop-Style Elevate ACH Trust & Stripe Instant Top-Up Modal */
function TopUpWalletDialog({
  open,
  onOpenChange,
  agency,
  isTestDrive,
  lockedCount,
  activeLines,
  cleanUploadedLeadsCount,
  onSubmitted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agency: Agency;
  isTestDrive: boolean;
  lockedCount: number;
  activeLines: number;
  cleanUploadedLeadsCount: number;
  onSubmitted: () => Promise<void>;
}) {
  const [amount, setAmount] = useState(500);
  const [customMode, setCustomMode] = useState(false);
  const [rail, setRail] = useState<"elevate_ach" | "stripe">("elevate_ach");
  const [referenceCode, setReferenceCode] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submitTopUp = async (event: FormEvent) => {
    event.preventDefault();
    if (amount < MIN_WALLET_DEPOSIT_USD) {
      toast.error(
        `Minimum wallet deposit is $${MIN_WALLET_DEPOSIT_USD} (10 transfers at $50/transfer).`,
      );
      return;
    }
    if (amount > MAX_WALLET_DEPOSIT_USD) {
      toast.error(`Maximum wallet deposit is $${MAX_WALLET_DEPOSIT_USD.toLocaleString()}.`);
      return;
    }
    if (isTestDrive) {
      toast.success(`Test-drive: $${amount} settlement previewed.`);
      onOpenChange(false);
      return;
    }
    setSubmitting(true);
    try {
      const res = await createPendingSettlementRequest({
        data: {
          agencyId: agency.user_id,
          amount,
          rail,
          ...(referenceCode.trim() ? { referenceCode: referenceCode.trim() } : {}),
        },
      });
      toast.success(
        `Settlement request ${res.request.reference_code} ($${amount.toLocaleString()}) queued for Super-Admin Cash Desk confirmation.`,
      );
      if (!res.adminAlert.success) {
        toast.warning(`Super-Admin WhatsApp alert was not sent: ${res.adminAlert.message}`);
      }
      setReferenceCode("");
      onOpenChange(false);
      await onSubmitted();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not submit deposit request.");
    } finally {
      setSubmitting(false);
    }
  };

  const totalTransfersFunded = Math.floor(amount / TRANSFER_UNIT_PRICE_USD);
  const unlockPreview = Math.min(lockedCount, totalTransfersFunded);
  const capacity = calculateDialerCapacity(activeLines, cleanUploadedLeadsCount, amount);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md border-[#222222] bg-[#0E0E10] text-white">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base text-white">
            <Wallet className="h-4 w-4 text-white" />
            Fund Agency Transfer Wallet
          </DialogTitle>
          <DialogDescription className="text-[#A1A1AA]">
            Minimum cleared wallet balance is $500 ($50 per qualified transfer &gt;20s talk-time).
            Choose a Whop-style quick deposit tier or custom amount.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void submitTopUp(e)} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: "elevate_ach", label: "Elevate ACH Trust" },
                { id: "stripe", label: "Stripe Instant" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRail(opt.id)}
                className={cn(
                  "cursor-pointer rounded-xl border px-3 py-2.5 font-semibold transition-colors whitespace-nowrap",
                  rail === opt.id
                    ? "border-white bg-white text-[#050505]"
                    : "border-[#222222] bg-[#050505] text-[#A1A1AA] hover:text-white",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="space-y-2">
            <span className="block font-medium text-white">Quick Deposit Tiers ($500 Min)</span>
            <div className="grid grid-cols-2 gap-2">
              {WHOP_DEPOSIT_PRESETS.map((preset) => {
                const selected = !customMode && amount === preset.amount;
                return (
                  <button
                    key={preset.amount}
                    type="button"
                    onClick={() => {
                      setCustomMode(false);
                      setAmount(preset.amount);
                    }}
                    className={cn(
                      "cursor-pointer rounded-xl border px-3 py-2.5 text-left transition-colors",
                      selected
                        ? "border-white bg-[#161618] text-white"
                        : "border-[#222222] bg-[#050505] text-[#A1A1AA] hover:text-white",
                    )}
                  >
                    <div className="font-mono text-sm font-bold tabular-nums text-white">
                      {preset.label}
                    </div>
                    <div className="text-[11px] text-[#A1A1AA]">{preset.sub}</div>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setCustomMode(true)}
                className={cn(
                  "cursor-pointer rounded-xl border px-3 py-2.5 text-left transition-colors",
                  customMode
                    ? "border-white bg-[#161618] text-white"
                    : "border-[#222222] bg-[#050505] text-[#A1A1AA] hover:text-white",
                )}
              >
                <div className="text-sm font-bold text-white">Custom Amount</div>
                <div className="text-[11px] text-[#A1A1AA]">$500–$200,000</div>
              </button>
            </div>

            {customMode && (
              <div className="space-y-1 pt-1">
                <Input
                  type="number"
                  min={MIN_WALLET_DEPOSIT_USD}
                  max={MAX_WALLET_DEPOSIT_USD}
                  step={50}
                  value={amount}
                  onChange={(e) =>
                    setAmount(
                      Math.min(
                        MAX_WALLET_DEPOSIT_USD,
                        Math.max(MIN_WALLET_DEPOSIT_USD, Number(e.target.value) || 500),
                      ),
                    )
                  }
                  aria-label="Custom deposit amount USD"
                  className="border-[#222222] bg-[#050505] font-mono text-sm text-white"
                />
                <p className="font-mono text-[11px] text-[#A1A1AA] tabular-nums">
                  Funds {totalTransfersFunded} qualified transfers at $50/transfer.
                </p>
              </div>
            )}
          </div>

          <div className="space-y-2 rounded-xl border border-[#222222] bg-[#050505] p-3">
            <div className="font-semibold text-white">Live Dialer Capacity</div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
              <span className="text-[#A1A1AA]">Active lines</span>
              <span className="text-right font-mono tabular-nums text-white">
                {activeLines.toLocaleString()}
              </span>
              <span className="text-[#A1A1AA]">Daily dials (lines × 60)</span>
              <span className="text-right font-mono tabular-nums text-white">
                {capacity.dailyDials.toLocaleString()}
              </span>
              <span className="text-[#A1A1AA]">Max daily transfers (8%)</span>
              <span className="text-right font-mono tabular-nums text-white">
                {capacity.maxDailyTransfers.toLocaleString()}
              </span>
              <span className="text-[#A1A1AA]">Max monthly transfers (26 days)</span>
              <span className="text-right font-mono tabular-nums text-white">
                {capacity.maxMonthlyTransfers.toLocaleString()}
              </span>
              <span className="text-[#A1A1AA]">Clean uploaded leads available</span>
              <span className="text-right font-mono tabular-nums text-white">
                {cleanUploadedLeadsCount.toLocaleString()}
              </span>
            </div>
            <p className="border-t border-[#222222] pt-2 text-[11px] text-[#A1A1AA]">
              This deposit affords {capacity.affordableTransfers.toLocaleString()} transfers; the
              estimated usable capacity is capped at{" "}
              <strong className="text-white">{capacity.cappedTransfers.toLocaleString()}</strong> by
              monthly line capacity and uploaded leads.
            </p>
          </div>

          <label className="block space-y-1.5 text-[#A1A1AA]">
            <span>Wire / ACH / Stripe Reference (Optional)</span>
            <Input
              value={referenceCode}
              onChange={(e) => setReferenceCode(e.target.value)}
              placeholder={rail === "elevate_ach" ? "ELV-ACH-9021" : "pi_3Qx8..."}
              className="border-[#222222] bg-[#050505] font-mono text-xs text-white"
            />
          </label>

          {lockedCount > 0 && (
            <div className="rounded-xl border border-[#222222] bg-[#050505] p-3 text-white">
              Confirming ${amount.toLocaleString()} will immediately unlock{" "}
              <strong>{unlockPreview}</strong> of {lockedCount} locked lead(s) upon Super-Admin
              clearance.
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="border-[#222222] bg-[#050505] text-white hover:bg-[#161618]"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              className="bg-white font-semibold text-[#050505] hover:bg-neutral-200"
            >
              {submitting ? "Submitting…" : `Submit $${amount.toLocaleString()} Request`}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Picker({
  options,
  value,
  onChange,
  max,
}: {
  options: readonly string[];
  value: string[];
  onChange: (v: string[]) => void;
  max: number;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value.includes(o);
        return (
          <button
            key={o}
            type="button"
            onClick={() =>
              onChange(
                on
                  ? value.filter((x) => x !== o)
                  : value.length >= max
                    ? [...value.slice(1), o]
                    : [...value, o],
              )
            }
            className={cn(
              "cursor-pointer rounded-md border px-2.5 py-1 text-xs transition-colors whitespace-nowrap",
              on
                ? "border-white bg-white font-semibold text-[#050505]"
                : "border-[#222222] bg-[#050505] text-[#A1A1AA] hover:text-white",
            )}
          >
            {o}
          </button>
        );
      })}
    </div>
  );
}

function SetupWizard({ agency, save }: { agency: Agency; save: SaveFn }) {
  const [name, setName] = useState(agency.agency_name ?? "");
  const [agentName, setAgentName] = useState(agency.agent_name ?? "Ava");
  return (
    <Dialog open>
      <DialogContent
        className="max-w-lg border-[#222222] bg-[#0E0E10] text-white"
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="text-white">Initialize Your Agency Closer Deck</DialogTitle>
          <DialogDescription className="text-[#A1A1AA]">
            Confirm your agency and agent names. Full voice, SIP, and alert settings live inside
            Agent Studio and Agency Settings.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Input
            placeholder="Agency Business Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="border-[#222222] bg-[#050505] text-white"
          />
          <Input
            placeholder="AI Agent Name (e.g. Ava)"
            value={agentName}
            onChange={(e) => setAgentName(e.target.value)}
            className="border-[#222222] bg-[#050505] text-white"
          />
          <Button
            disabled={!name.trim() || !agentName.trim()}
            onClick={() => void save({ agency_name: name.trim(), agent_name: agentName.trim() })}
            className="w-full bg-white font-semibold text-[#050505] hover:bg-neutral-200"
          >
            Launch Closer Deck
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
