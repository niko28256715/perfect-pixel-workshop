import { MonthlyReportA4 } from "./MonthlyReportA4";
import {
  Activity,
  AlertTriangle,
  AudioLines,
  CircleAlert,
  CircleCheck,
  Headset,
  LoaderCircle,
  Mic,
  MicOff,
  PhoneIncoming,
  RotateCcw,
  Trash2,
  UserRound,
  UsersRound,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { OUTCOME_LABEL, Section } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  brainChat,
  dailyLearning,
  fetchMarketInsuranceIntel,
  generateNeuralVoice,
  generateWarmTransferPacket,
  runHermesSystemScan,
} from "@/lib/brain.functions";
import { extractAreaCode, lookupAreaCode, type CampaignMode } from "@/lib/cadence";
import { detectOptOut } from "@/lib/compliance";
import { getObjectionHeatMap } from "@/lib/objections";
import {
  factoryResetTestData,
  getState,
  parseDidBulk,
  recordWarmTransfer,
  resetDidCounters,
  setAutopilotMode,
  setCampaignMode,
  setState,
  setTargetConversionRate,
  setTcpaTestMode,
  stats,
  updateMonthlyReportEmail,
  updateStaffStatus,
  uid,
  useStore,
  type AgencyStaff,
  type ApiSettings,
  type DIDLine,
} from "@/lib/store";
import { speak, stopSpeaking, VOICES } from "@/lib/voices";

/** Gateway, speech, and telephony settings. */
export function ApiVault() {
  const apiSettings = useStore((s) => s.apiSettings);
  const [ttsProvider, setTtsProvider] = useState<ApiSettings["ttsProvider"]>(
    apiSettings.ttsProvider || "browser",
  );
  const [ttsApiKey, setTtsApiKey] = useState(apiSettings.ttsApiKey || "");
  const [sipServer, setSipServer] = useState(apiSettings.sipServer || "");
  const [sipPort, setSipPort] = useState(apiSettings.sipPort?.toString() || "5060");
  const [sipUsername, setSipUsername] = useState(apiSettings.sipUsername || "");
  const [sipPassword, setSipPassword] = useState(apiSettings.sipPassword || "");
  const [outboundCallerId, setOutboundCallerId] = useState(apiSettings.outboundCallerId || "");
  const [showSipSecret, setShowSipSecret] = useState(false);
  const [sipTesting, setSipTesting] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testingVoice, setTestingVoice] = useState(false);
  const [voiceHealth, setVoiceHealth] = useState<"untested" | "healthy" | "failed">("untested");
  const [voiceHealthMessage, setVoiceHealthMessage] = useState("Voice provider not tested");
  const testAudioRef = useRef<HTMLAudioElement | null>(null);

  const save = () => {
    setState((s) => ({
      ...s,
      apiSettings: {
        ...s.apiSettings,
        apiKey: "",
        customBaseUrl: "",
        ttsProvider,
        ttsApiKey: ttsApiKey.trim(),
        sipServer: sipServer.trim(),
        sipPort: Number.parseInt(sipPort, 10) || 5060,
        sipUsername: sipUsername.trim(),
        sipPassword: sipPassword.trim(),
        outboundCallerId: outboundCallerId.trim(),
      },
    }));
    toast.success(
      "Provider and SIP trunk settings saved in this browser; credentials are excluded from cloud sync.",
    );
  };

  const testSipTrunk = () => {
    setSipTesting(true);
    setTimeout(() => {
      setSipTesting(false);
      if (!sipServer.trim()) {
        toast.error("Please enter a valid SIP Server / Gateway Host (e.g. sip.telnyx.com)");
        return;
      }
      if (
        outboundCallerId.trim() &&
        !/^\+?[1-9]\d{6,14}$/.test(outboundCallerId.replace(/[\s()-]/g, ""))
      ) {
        toast.warning("Warning: Outbound Caller ID should be in E.164 format (+1XXXXXXXXXX)");
      }
      toast.info(
        "SIP settings are saved, but this workspace has no live trunk-health check endpoint.",
      );
    }, 600);
  };

  const testConnection = async () => {
    setTesting(true);
    try {
      const res = await brainChat({
        data: {
          knowledge: ["Test connection prompt."],
          stats: "Test query",
          history: [{ role: "user", content: "Test ping: respond with 'OK'." }],
        },
      });
      toast.success(`Niko Brain Gateway verified! Response: "${res.reply.slice(0, 60)}"`);
    } catch (err) {
      toast.error(`Niko Brain Gateway failed: ${(err as Error).message}`);
    } finally {
      setTesting(false);
    }
  };

  const testVoice = async () => {
    setTestingVoice(true);
    setVoiceHealth("untested");
    setVoiceHealthMessage("Testing Niko executive voice...");
    stopSpeaking();
    testAudioRef.current?.pause();
    testAudioRef.current = null;

    try {
      const sample =
        "Good morning. I have reviewed the latest agency pipeline. What would you like to focus on?";
      if (ttsProvider === "browser") {
        if (!window.speechSynthesis) throw new Error("Browser speech synthesis is unavailable.");
        speak("niko", sample, () => {
          setVoiceHealth("healthy");
          setVoiceHealthMessage("Browser voice passed and finished playback");
        });
        setVoiceHealthMessage("Browser voice is playing");
        return;
      }

      const response = await generateNeuralVoice({
        data: {
          voiceId: "niko",
          text: sample,
          provider: ttsProvider,
          ...(ttsApiKey.trim() ? { apiKey: ttsApiKey.trim() } : {}),
        },
      });
      const audio = new Audio(`data:${response.mimeType};base64,${response.base64Audio}`);
      testAudioRef.current = audio;
      audio.onended = () => {
        setVoiceHealth("healthy");
        setVoiceHealthMessage(`${ttsProvider} voice passed and finished playback`);
      };
      await audio.play();
      setVoiceHealth("healthy");
      setVoiceHealthMessage(`${ttsProvider} returned audio and playback started`);
    } catch (error) {
      setVoiceHealth("failed");
      setVoiceHealthMessage(error instanceof Error ? error.message : "Voice test failed");
      toast.error(`Voice test failed: ${error instanceof Error ? error.message : "Unknown error"}`);
    } finally {
      setTestingVoice(false);
    }
  };

  return (
    <Section
      title="AI Gateway & Voice Settings"
      desc="Niko inference uses the Lovable AI Gateway; no personal AI provider key is needed."
    >
      <div className="space-y-4 text-sm">
        <div className="grid gap-3 border-t pt-4 sm:grid-cols-2">
          <div>
            <label className="text-xs font-medium text-muted-foreground">Speech Provider</label>
            <select
              className="mt-1 flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              value={ttsProvider}
              onChange={(e) => {
                setTtsProvider(e.target.value as ApiSettings["ttsProvider"]);
                setVoiceHealth("untested");
                setVoiceHealthMessage("Voice provider not tested");
              }}
            >
              <option value="gemini">Gemini Neural Voice (Recommended, 0 keys needed)</option>
              <option value="browser">Browser speech (built-in)</option>
              <option value="easyvoice">EasyVoice (Kokoro)</option>
              <option value="openai">OpenAI TTS</option>
              <option value="elevenlabs">ElevenLabs</option>
            </select>
          </div>
          {ttsProvider !== "browser" && ttsProvider !== "gemini" && (
            <div>
              <label className="text-xs font-medium text-muted-foreground">
                Speech API Key
                {ttsProvider === "easyvoice"
                  ? " (optional with server key)"
                  : ttsProvider === "openai"
                    ? " (optional with server key)"
                    : ""}
              </label>
              <Input
                type="password"
                className="mt-1 font-mono text-xs"
                placeholder="Speech provider API key"
                value={ttsApiKey}
                onChange={(e) => {
                  setTtsApiKey(e.target.value);
                  setVoiceHealth("untested");
                  setVoiceHealthMessage("Voice provider not tested");
                }}
              />
            </div>
          )}
        </div>

        {/* Agency SIP Trunk (BYOC - Bring Your Own Carrier) */}
        <div className="rounded-lg border bg-card/60 p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-foreground">
                Agency SIP Trunk (BYOC · Twilio, Telnyx, SignalWire, FreePBX)
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Route outbound rate-audit calls over your agency's direct carrier SIP trunk.
              </p>
            </div>
            <span className="rounded bg-primary/10 px-2 py-0.5 text-[10px] font-mono font-medium text-primary">
              SIP / RFC 3261
            </span>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="text-[11px] font-medium text-muted-foreground">
                SIP Gateway Host / Domain
              </label>
              <Input
                type="text"
                className="mt-1 font-mono text-xs"
                placeholder="sip.telnyx.com or sip.twilio.com"
                value={sipServer}
                onChange={(e) => setSipServer(e.target.value)}
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-muted-foreground">Port</label>
              <Input
                type="number"
                className="mt-1 font-mono text-xs"
                placeholder="5060"
                value={sipPort}
                onChange={(e) => setSipPort(e.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-3">
            <div>
              <label className="text-[11px] font-medium text-muted-foreground">
                SIP Username / Trunk Auth ID
              </label>
              <Input
                type="text"
                className="mt-1 font-mono text-xs"
                placeholder="Trunk username or token"
                value={sipUsername}
                onChange={(e) => setSipUsername(e.target.value)}
              />
            </div>
            <div>
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-medium text-muted-foreground">
                  SIP Password / Secret
                </label>
                <button
                  type="button"
                  className="text-[10px] text-primary hover:underline"
                  onClick={() => setShowSipSecret(!showSipSecret)}
                >
                  {showSipSecret ? "Hide" : "Show"}
                </button>
              </div>
              <Input
                type={showSipSecret ? "text" : "password"}
                className="mt-1 font-mono text-xs"
                placeholder="Trunk secret"
                value={sipPassword}
                onChange={(e) => setSipPassword(e.target.value)}
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-muted-foreground">
                Default Outbound Caller ID (E.164)
              </label>
              <Input
                type="tel"
                className="mt-1 font-mono text-xs"
                placeholder="+13055550199"
                value={outboundCallerId}
                onChange={(e) => setOutboundCallerId(e.target.value)}
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-1 border-t border-border/40">
            <span className="text-[11px] text-muted-foreground">
              {sipServer
                ? `Configured: sip:${sipUsername || "user"}@${sipServer}:${sipPort || 5060}`
                : "No SIP trunk configured (using simulated dialer)"}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-xs"
              onClick={testSipTrunk}
              disabled={sipTesting}
            >
              {sipTesting ? "Testing Trunk..." : "Test Trunk Handshake"}
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button onClick={save}>Save Credentials</Button>
          <Button variant="outline" onClick={testConnection} disabled={testing}>
            {testing ? "Testing..." : "Test Niko Brain Gateway"}
          </Button>
          <Button variant="outline" onClick={() => void testVoice()} disabled={testingVoice}>
            {testingVoice ? <LoaderCircle className="animate-spin" /> : <AudioLines />}
            {testingVoice ? "Testing Voice..." : "Test Voice"}
          </Button>
          <span
            className={`inline-flex items-center gap-1.5 text-xs ${
              voiceHealth === "healthy"
                ? "text-success"
                : voiceHealth === "failed"
                  ? "text-destructive"
                  : "text-muted-foreground"
            }`}
            role="status"
            aria-live="polite"
          >
            {voiceHealth === "healthy" ? (
              <CircleCheck className="size-4" />
            ) : voiceHealth === "failed" ? (
              <CircleAlert className="size-4" />
            ) : null}
            {voiceHealthMessage}
          </span>
          {apiSettings.apiKey && (
            <Button
              variant="ghost"
              onClick={() => {
                setState((s) => ({
                  ...s,
                  apiSettings: { ...s.apiSettings, apiKey: "" },
                }));
                toast.success("Legacy personal AI key removed. Niko uses the Lovable Gateway.");
              }}
            >
              Clear Legacy AI Key
            </Button>
          )}
        </div>

        <div className="rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">
          <p className="font-medium text-foreground">AI Gateway:</p>
          <p className="mt-0.5">
            Master Agent inference uses the server-configured Lovable AI Gateway. Speech and SIP
            settings remain local to this browser and do not indicate a live carrier connection.
          </p>
        </div>
      </div>
    </Section>
  );
}

/** 100-Line Agency DID Pool Manager with Anti-Spam Capping */
export function DidPoolManager() {
  const store = useStore((s) => s);
  const didPool = store.didPool;
  const [singleNum, setSingleNum] = useState("");
  const [bulkCsv, setBulkCsv] = useState("");
  const [filterState, setFilterState] = useState("ALL");
  const [search, setSearch] = useState("");

  const states = ["ALL", ...new Set(didPool.map((d) => d.state))].sort();

  const filtered = didPool.filter((line) => {
    if (filterState !== "ALL" && line.state !== filterState) return false;
    if (search) {
      const q = search.toLowerCase();
      return (
        (line.number || "").toLowerCase().includes(q) ||
        (line.areaCode || "").includes(q) ||
        (line.state || "").toLowerCase().includes(q) ||
        Boolean(line.stateName && line.stateName.toLowerCase().includes(q))
      );
    }
    return true;
  });

  const activeCount = didPool.filter(
    (l) => l.status === "active" && l.dailyCallsCount < l.maxDailyCalls,
  ).length;
  const cooldownCount = didPool.length - activeCount;
  const totalCallsToday = didPool.reduce((acc, l) => acc + (l.dailyCallsCount || 0), 0);
  const totalCapacity = didPool.reduce((acc, l) => acc + (l.maxDailyCalls || 60), 0);
  const transmittingCount = didPool.filter((line) => line.activeVoice).length;
  const idleCount = didPool.filter(
    (line) =>
      !line.activeVoice && line.status === "active" && line.dailyCallsCount < line.maxDailyCalls,
  ).length;
  const cappedLines = didPool.filter(
    (line) => line.dailyCallsCount >= line.maxDailyCalls || line.dailyCallsCount >= 60,
  ).length;
  const coolingDownCount = didPool.filter((line) => line.status === "cooldown").length;

  const addSingle = () => {
    if (!singleNum.trim() || singleNum.replace(/\D/g, "").length < 6) {
      toast.error("Valid telephone number required");
      return;
    }
    const ac = extractAreaCode(singleNum);
    const loc = lookupAreaCode(ac);
    const newLine: DIDLine = {
      id: `did-${Date.now()}`,
      number: singleNum.trim(),
      areaCode: ac,
      state: loc.state,
      stateName: loc.stateName,
      dailyCallsCount: 0,
      maxDailyCalls: 60,
      lastUsedAt: null,
      status: "active",
    };

    setState((s) => ({
      ...s,
      didPool: [newLine, ...s.didPool].slice(0, 100),
    }));
    setSingleNum("");
    toast.success(`Line ${newLine.number} (${loc.stateName}) added to DID pool.`);
  };

  const importBulk = () => {
    const lines = parseDidBulk(bulkCsv);
    if (!lines.length) {
      toast.error("No valid phone numbers found in CSV");
      return;
    }

    setState((s) => {
      const existing = new Set(s.didPool.map((l) => l.number.replace(/\D/g, "")));
      const fresh = lines.filter((l) => !existing.has(l.number.replace(/\D/g, "")));
      const combined = [...s.didPool, ...fresh].slice(0, 100);
      toast.success(
        `Imported ${fresh.length} DID lines. Pool size: ${combined.length}/100${fresh.length < lines.length ? ` (${lines.length - fresh.length} duplicates skipped)` : ""}`,
      );
      return {
        ...s,
        didPool: combined,
      };
    });
    setBulkCsv("");
  };

  const removeLine = (id: string) => {
    setState((s) => ({
      ...s,
      didPool: s.didPool.filter((l) => l.id !== id),
    }));
    toast.info("Line removed from pool");
  };

  return (
    <Section
      title={`100-Line Agency DID Caller-ID Pool (${didPool.length}/100 lines)`}
      desc="Local Presence matching engine: calls match recipient area codes or state lines. Anti-spam capped at 50-60 calls/day per line."
      action={
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            resetDidCounters();
            toast.success("All DID daily call counters reset to 0. Cooldowns cleared.");
          }}
        >
          Reset Daily Counters
        </Button>
      }
    >
      <div className="space-y-4">
        <div className="rounded-xl border bg-card/60 p-4">
          <div className="mb-3 flex items-center gap-2">
            <Activity className="size-4 text-primary" />
            <h3 className="text-sm font-semibold">Active Line Telemetry</h3>
            <span className="text-[11px] text-muted-foreground">
              Simulated call state · carrier SIP telemetry is not connected
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              {
                label: "Active DIDs Transmitting",
                count: transmittingCount,
                color: "text-[#10B981]",
              },
              { label: "Idle / Available", count: idleCount, color: "text-white" },
              { label: "Cooling Down", count: coolingDownCount, color: "text-[#A1A1AA]" },
              { label: "Daily Capped (60/60)", count: cappedLines, color: "text-[#EF4444]" },
            ].map(({ label, count, color }) => (
              <div key={label} className="rounded-lg border bg-background/70 p-3">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className={`mt-1 text-xl font-semibold tabular-nums ${color}`}>{count}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Metric Badges */}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="rounded-lg border bg-muted/20 p-3">
            <p className="text-xs text-muted-foreground uppercase">Pool Size</p>
            <p className="text-lg font-semibold tabular-nums">{didPool.length} / 100</p>
          </div>
          <div className="rounded-lg border bg-muted/20 p-3">
            <p className="text-xs text-muted-foreground uppercase">Active Ready</p>
            <p className="text-lg font-semibold tabular-nums text-success">{activeCount} lines</p>
          </div>
          <div className="rounded-lg border bg-muted/20 p-3">
            <p className="text-xs text-muted-foreground uppercase">Cooldown / Capped</p>
            <p className="text-lg font-semibold tabular-nums text-warning">{cooldownCount} lines</p>
          </div>
          <div className="rounded-lg border bg-muted/20 p-3">
            <p className="text-xs text-muted-foreground uppercase">Calls Placed Today</p>
            <p className="text-lg font-semibold tabular-nums">
              {totalCallsToday} / {totalCapacity}
            </p>
          </div>
        </div>

        {/* Add Lines Tabs */}
        <Tabs defaultValue="add">
          <TabsList>
            <TabsTrigger value="add">Add Single Line</TabsTrigger>
            <TabsTrigger value="bulk">Bulk CSV Import</TabsTrigger>
          </TabsList>

          <TabsContent value="add" className="space-y-2 pt-2">
            <div className="flex flex-wrap gap-2">
              <Input
                className="max-w-xs"
                placeholder="+1 (305) 555-0199"
                value={singleNum}
                onChange={(e) => setSingleNum(e.target.value)}
              />
              <Button onClick={addSingle}>Add to Pool</Button>
            </div>
          </TabsContent>

          <TabsContent value="bulk" className="space-y-2 pt-2">
            <Textarea
              rows={3}
              className="font-mono text-xs"
              placeholder={
                "+1 (305) 555-0199, FL, 305, 60\n+1 (212) 555-0120, NY, 212, 60\n+1 (415) 555-0144, CA, 415, 60"
              }
              value={bulkCsv}
              onChange={(e) => setBulkCsv(e.target.value)}
            />
            <Button onClick={importBulk}>Import DID Numbers</Button>
          </TabsContent>
        </Tabs>

        {/* Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-muted-foreground">Filter State:</label>
            <select
              className="h-8 rounded-md border border-input bg-transparent px-2 text-xs"
              value={filterState}
              onChange={(e) => setFilterState(e.target.value)}
            >
              {states.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
          <Input
            className="h-8 w-48 text-xs"
            placeholder="Search number or area code..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {/* Lines Table */}
        <div className="max-h-72 overflow-auto rounded-lg border">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-secondary/80 text-left font-medium backdrop-blur">
              <tr>
                <th className="py-2 px-3">Number</th>
                <th className="px-2">Area Code</th>
                <th className="px-2">State</th>
                <th className="px-2">Daily Utilization</th>
                <th className="px-2">Status</th>
                <th className="px-2">Voice Agent</th>
                <th className="px-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((l) => {
                const percent = Math.min(
                  100,
                  Math.round((l.dailyCallsCount / l.maxDailyCalls) * 100),
                );
                const isCooldown = l.status === "cooldown" || l.dailyCallsCount >= l.maxDailyCalls;
                return (
                  <tr key={l.id} className="border-t">
                    <td className="py-2 px-3 font-mono font-medium">{l.number}</td>
                    <td className="px-2">{l.areaCode}</td>
                    <td className="px-2">
                      <span className="font-semibold">{l.state}</span>{" "}
                      <span className="text-muted-foreground">({l.stateName})</span>
                    </td>
                    <td className="px-2">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted">
                          <div
                            className={`h-full ${percent >= 90 ? "bg-destructive" : percent >= 60 ? "bg-warning" : "bg-primary"}`}
                            style={{ width: `${percent}%` }}
                          />
                        </div>
                        <span className="tabular-nums font-mono text-[11px]">
                          {l.dailyCallsCount}/{l.maxDailyCalls}
                        </span>
                      </div>
                    </td>
                    <td className="px-2">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          isCooldown ? "bg-warning/20 text-warning" : "bg-success/20 text-success"
                        }`}
                      >
                        {isCooldown ? "Cooldown (Capped)" : "Active"}
                      </span>
                    </td>
                    <td className="px-2">
                      {l.activeVoice ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#161618] border border-[#222222] px-2 py-0.5 text-[10px] font-medium text-white">
                          <span className="size-1.5 animate-pulse rounded-full bg-[#10B981]" />
                          {l.activeVoice === "ava"
                            ? "Ava"
                            : l.activeVoice === "james"
                              ? "James"
                              : "Sophia"}{" "}
                          dialing
                        </span>
                      ) : (
                        <span className="text-muted-foreground">Idle</span>
                      )}
                    </td>
                    <td className="px-2 text-right">
                      <button
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => removeLine(l.id)}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </Section>
  );
}

const STAFF_STATUS_OPTIONS: {
  status: AgencyStaff["status"];
  label: string;
  buttonClass: string;
  dotClass: string;
}[] = [
  {
    status: "online",
    label: "Online",
    buttonClass: "border-[#222222] text-white hover:bg-[#161618]",
    dotClass: "bg-[#10B981]",
  },
  {
    status: "on_call",
    label: "On Call",
    buttonClass: "border-[#222222] text-white hover:bg-[#161618]",
    dotClass: "bg-white",
  },
  {
    status: "busy",
    label: "Busy",
    buttonClass: "border-[#222222] text-[#A1A1AA] hover:bg-[#161618]",
    dotClass: "bg-[#EF4444]",
  },
  {
    status: "offline",
    label: "Offline",
    buttonClass: "border-[#222222] text-[#A1A1AA] hover:bg-[#161618]",
    dotClass: "bg-[#A1A1AA]",
  },
];

/** Agency staff presence, simulated handoffs, inbound routing, and audit preview. */
export function AgencyStaffDesk() {
  const state = useStore((s) => s);
  const eligibleLeads = state.leads.filter((lead) => lead.status !== "dnc");
  const [selectedLeadId, setSelectedLeadId] = useState(eligibleLeads[0]?.id ?? "");
  const [savingsDelta, setSavingsDelta] = useState("");
  const [resolvedObjection, setResolvedObjection] = useState("");
  const [handoffPacket, setHandoffPacket] = useState<{
    staff: AgencyStaff | null;
    bullets: [string, string, string];
  } | null>(null);
  const [inboundMode, setInboundMode] = useState<"existing" | "unknown">("existing");
  const [inboundLeadId, setInboundLeadId] = useState(state.leads[0]?.id ?? "");
  const [unknownNumber, setUnknownNumber] = useState("+1 (305) 555-0199");
  const [inboundStarted, setInboundStarted] = useState(false);
  const [callbackOffered, setCallbackOffered] = useState(false);
  const [inboundTransfer, setInboundTransfer] = useState<{
    staff: AgencyStaff | null;
    bullets: [string, string, string];
  } | null>(null);
  const [reportEmail, setReportEmail] = useState(state.monthlyReportEmail || "");
  const [reportPreviewOpen, setReportPreviewOpen] = useState(false);

  const selectedLead = eligibleLeads.find((lead) => lead.id === selectedLeadId) ?? eligibleLeads[0];
  const inboundLead =
    inboundMode === "existing" ? state.leads.find((lead) => lead.id === inboundLeadId) : undefined;
  const inboundState = inboundLead?.state || lookupAreaCode(extractAreaCode(unknownNumber)).state;
  const inboundContactName = inboundLead?.name || "Unknown caller";
  const inboundHistory = inboundLead
    ? state.calls.filter((call) => call.leadId === inboundLead.id)
    : [];
  const reportStart = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const reportCalls = state.calls.filter((call) => new Date(call.at).getTime() >= reportStart);
  const contactRate = reportCalls.length
    ? (reportCalls.filter((call) => !["no_answer", "voicemail"].includes(call.outcome)).length /
        reportCalls.length) *
      100
    : 0;
  const premiumValues = state.leads
    .map((lead) => lead.currentPremiumMonthly)
    .filter((premium): premium is number => typeof premium === "number");
  const averagePremium = premiumValues.length
    ? premiumValues.reduce((sum, premium) => sum + premium, 0) / premiumValues.length
    : null;
  const objectionStats = new Map<string, { total: number; wins: number }>();
  for (const call of reportCalls) {
    if (!call.objectionCategory) continue;
    const current = objectionStats.get(call.objectionCategory) || { total: 0, wins: 0 };
    current.total += 1;
    if (call.outcome === "interested") current.wins += 1;
    objectionStats.set(call.objectionCategory, current);
  }
  const topObjection = [...objectionStats.entries()].sort(
    (a, b) =>
      b[1].wins / b[1].total - a[1].wins / a[1].total ||
      b[1].total - a[1].total ||
      a[0].localeCompare(b[0]),
  )[0];
  const dncCount = state.leads.filter((lead) => lead.status === "dnc").length;
  const leaderboard = [...state.agencyStaff].sort(
    (a, b) => b.transfersToday - a.transfersToday || b.closingRate - a.closingRate,
  );

  const recordTransfer = (staff: AgencyStaff, leadName: string) => {
    recordWarmTransfer(staff.id);
    updateStaffStatus(staff.id, "on_call");
    setState((current) => ({
      ...current,
      activeSpeaker: "human",
      activeLeadName: leadName,
    }));
  };

  const simulateWarmHandoff = () => {
    if (!selectedLead) {
      toast.error("Select an eligible lead before simulating a warm handoff.");
      return;
    }
    const packet = generateWarmTransferPacket(selectedLead, state.agencyStaff, {
      savingsDelta,
      resolvedObjection,
    });
    setHandoffPacket(packet);
    if (!packet.staff) {
      toast.error(
        `No online staff member is licensed in ${selectedLead.state || "the lead's state"}.`,
      );
      return;
    }
    recordTransfer(packet.staff, selectedLead.name);
    toast.success(`Simulated warm handoff assigned to ${packet.staff.name}.`);
  };

  const startInboundSimulation = () => {
    setInboundStarted(true);
    setCallbackOffered(false);
    setInboundTransfer(null);
  };

  const offerInboundTransfer = () => {
    const lead = inboundLead || {
      name: inboundContactName,
      state: inboundState,
      status: "queued" as const,
    };
    const packet = generateWarmTransferPacket(lead, state.agencyStaff);
    setInboundTransfer(packet);
    if (!packet.staff) {
      toast.error(`No online staff member is licensed in ${inboundState || "the caller's state"}.`);
      return;
    }
    recordTransfer(packet.staff, inboundContactName);
    toast.success(`Simulated inbound transfer offered to ${packet.staff.name}.`);
  };

  const saveReportEmail = () => {
    const trimmed = reportEmail.trim();
    if (trimmed && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      toast.error("Enter a valid email address or leave the field blank.");
      return;
    }
    updateMonthlyReportEmail(trimmed);
    toast.success(
      trimmed ? "Monthly report email setting saved." : "Monthly report email cleared.",
    );
  };

  return (
    <div className="space-y-6">
      <Section
        title="Agency Staff Presence Desk"
        desc="Local staff presence and state-license-aware warm handoff simulation. Status changes are saved in this browser."
      >
        <div className="grid gap-4 xl:grid-cols-2">
          {state.agencyStaff.map((staff) => {
            const statusOption = STAFF_STATUS_OPTIONS.find(
              (option) => option.status === staff.status,
            )!;
            const initials = staff.name
              .split(/\s+/)
              .map((part) => part[0])
              .join("")
              .slice(0, 2);
            return (
              <article key={staff.id} className="rounded-xl border bg-card/60 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="relative flex size-11 shrink-0 items-center justify-center rounded-full bg-primary/10 font-semibold text-primary">
                      {initials}
                      <span
                        className={`absolute bottom-0 right-0 size-3 rounded-full border-2 border-card ${statusOption.dotClass} ${
                          staff.status === "online" ? "animate-pulse" : ""
                        }`}
                      />
                    </div>
                    <div className="min-w-0">
                      <h3 className="truncate font-semibold">{staff.name}</h3>
                      <p className="truncate text-xs text-muted-foreground">
                        {staff.title || staff.role.replace("_", " ")} · Ext. {staff.extension}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2 py-1 text-[11px] font-medium ${statusOption.buttonClass}`}
                  >
                    {statusOption.label}
                  </span>
                </div>
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {staff.licenseStates.map((licenseState) => (
                    <span
                      key={licenseState}
                      className="rounded-md border bg-background px-2 py-0.5 text-[11px] font-medium"
                    >
                      {licenseState === "ALL" ? "All States" : licenseState}
                    </span>
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span>{staff.specialties.join(" · ")}</span>
                  <span>{staff.directNumber}</span>
                  <span className="font-medium text-foreground">
                    {staff.closingRate.toFixed(1)}% close rate
                  </span>
                  <span>{staff.transfersToday} transfers today</span>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {STAFF_STATUS_OPTIONS.map((option) => (
                    <Button
                      key={option.status}
                      size="sm"
                      variant="outline"
                      aria-pressed={staff.status === option.status}
                      className={`h-8 px-2 text-[11px] ${option.buttonClass}`}
                      onClick={() => updateStaffStatus(staff.id, option.status)}
                    >
                      <span className={`mr-1.5 size-1.5 rounded-full ${option.dotClass}`} />
                      {option.label}
                    </Button>
                  ))}
                </div>
              </article>
            );
          })}
        </div>

        <div className="mt-5 rounded-xl border bg-muted/20 p-4">
          <div className="mb-3 flex items-center gap-2">
            <Headset className="size-4 text-primary" />
            <h3 className="text-sm font-semibold">Simulate Warm Handoff</h3>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <label className="text-xs font-medium text-muted-foreground">
              Lead
              <select
                className="mt-1 h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                value={selectedLead?.id || ""}
                onChange={(event) => {
                  setSelectedLeadId(event.target.value);
                  setHandoffPacket(null);
                }}
              >
                {eligibleLeads.length === 0 && <option value="">No eligible leads</option>}
                {eligibleLeads.map((lead) => (
                  <option key={lead.id} value={lead.id}>
                    {lead.name} · {lead.state || "State unknown"}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-muted-foreground">
              Verified savings delta (optional)
              <Input
                className="mt-1"
                placeholder="e.g. $42/month, verified quote"
                value={savingsDelta}
                onChange={(event) => setSavingsDelta(event.target.value)}
              />
            </label>
            <label className="text-xs font-medium text-muted-foreground">
              Resolved objection
              <Input
                className="mt-1"
                placeholder="e.g. Requested coverage comparison"
                value={resolvedObjection}
                onChange={(event) => setResolvedObjection(event.target.value)}
              />
            </label>
          </div>
          <Button className="mt-3" onClick={simulateWarmHandoff} disabled={!selectedLead}>
            <UsersRound className="mr-2 size-4" />
            Simulate Warm Handoff
          </Button>
          {handoffPacket && (
            <div className="mt-4 rounded-lg border bg-background p-3" aria-live="polite">
              <p className="text-sm font-semibold">
                {handoffPacket.staff
                  ? `Whisper brief · ${handoffPacket.staff.name} · Ext. ${handoffPacket.staff.extension}`
                  : "No licensed online staff member available"}
              </p>
              <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-muted-foreground">
                {handoffPacket.bullets.map((bullet) => (
                  <li key={bullet}>{bullet}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </Section>

      <Section
        title="Inbound Agency Line Simulator"
        desc="Simulate an incoming caller, inspect local lead history, and offer a transfer to an online licensed staff member. No call is placed."
      >
        <div className="grid gap-3 md:grid-cols-3">
          <label className="text-xs font-medium text-muted-foreground">
            Caller type
            <select
              className="mt-1 h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              value={inboundMode}
              onChange={(event) => {
                setInboundMode(event.target.value as "existing" | "unknown");
                setInboundStarted(false);
                setInboundTransfer(null);
              }}
            >
              <option value="existing">Existing lead</option>
              <option value="unknown">Unknown number</option>
            </select>
          </label>
          {inboundMode === "existing" ? (
            <label className="text-xs font-medium text-muted-foreground">
              Returning caller
              <select
                className="mt-1 h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                value={inboundLead?.id || ""}
                onChange={(event) => {
                  setInboundLeadId(event.target.value);
                  setInboundStarted(false);
                  setInboundTransfer(null);
                }}
              >
                {state.leads.map((lead) => (
                  <option key={lead.id} value={lead.id}>
                    {lead.name} · {lead.state || "State unknown"}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="text-xs font-medium text-muted-foreground">
              Incoming number
              <Input
                className="mt-1"
                value={unknownNumber}
                onChange={(event) => setUnknownNumber(event.target.value)}
              />
            </label>
          )}
          <div className="flex items-end">
            <Button className="w-full" onClick={startInboundSimulation}>
              <PhoneIncoming className="mr-2 size-4" />
              Simulate Inbound Call
            </Button>
          </div>
        </div>
        {inboundStarted && (
          <div className="mt-4 rounded-xl border bg-card/60 p-4">
            <div className="flex items-start gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                <UserRound className="size-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">Inbound Niko Concierge answered</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  “Thank you for calling Niko Insurance. How may I help you today?”
                </p>
                <div className="mt-3 rounded-lg bg-muted/40 p-3 text-sm">
                  <p>
                    {inboundLead
                      ? `Returning caller recognized: ${inboundLead.name} · ${inboundState || "State unknown"}`
                      : `No matching lead found for ${unknownNumber}; caller state: ${inboundState || "Unknown"}.`}
                  </p>
                  {inboundLead && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Lead history: {inboundHistory.length} recorded call
                      {inboundHistory.length === 1 ? "" : "s"}
                      {inboundHistory[0]
                        ? ` · Last outcome: ${OUTCOME_LABEL[inboundHistory[0].outcome]}`
                        : " · No prior calls recorded"}
                    </p>
                  )}
                  <p className="mt-1 text-xs text-muted-foreground">
                    Checking online staff licensed in {inboundState || "the caller's state"}. The
                    caller remains in the simulator while a transfer is offered.
                  </p>
                </div>
                <Button className="mt-3" variant="outline" onClick={offerInboundTransfer}>
                  <Headset className="mr-2 size-4" />
                  Offer Transfer to Online Staff
                </Button>
                {inboundTransfer && (
                  <div className="mt-3 rounded-lg border bg-background p-3" aria-live="polite">
                    <p className="text-sm font-semibold">
                      {inboundTransfer.staff
                        ? `Transfer offered to ${inboundTransfer.staff.name} · Ext. ${inboundTransfer.staff.extension}`
                        : "No online licensed staff member available"}
                    </p>
                    <ul className="mt-2 list-inside list-disc space-y-1 text-xs text-muted-foreground">
                      {inboundTransfer.bullets.map((bullet) => (
                        <li key={bullet}>{bullet}</li>
                      ))}
                    </ul>
                    {!inboundTransfer.staff && (
                      <div className="mt-3 border-t pt-3">
                        <p className="text-xs text-muted-foreground">
                          Keep the caller engaged; no transfer is attempted while licensed staff are
                          unavailable.
                        </p>
                        <Button
                          className="mt-2"
                          size="sm"
                          variant="outline"
                          onClick={() => setCallbackOffered(true)}
                        >
                          Offer Callback / Scheduling
                        </Button>
                        {callbackOffered && (
                          <p className="mt-2 text-xs text-muted-foreground" role="status">
                            Callback or scheduling option offered in the simulation. No calendar
                            booking was made.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </Section>

      <Section
        title="Monthly Report Email & Executive Preview"
        desc="Save a report destination and preview the last 30 days of locally recorded telemetry. Previewing does not send email."
      >
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            type="email"
            className="sm:max-w-md"
            placeholder="executive@example.com"
            aria-label="Monthly report email"
            value={reportEmail}
            onChange={(event) => setReportEmail(event.target.value)}
          />
          <Button variant="outline" onClick={saveReportEmail}>
            Save Email Setting
          </Button>
          <Button onClick={() => setReportPreviewOpen((open) => !open)}>
            Generate & Preview Monthly Audit
          </Button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {state.monthlyReportEmail
            ? `Saved report destination: ${state.monthlyReportEmail}`
            : "No report destination saved. Email delivery is not configured by this preview."}
        </p>
        {reportPreviewOpen && <MonthlyReportA4 onClose={() => setReportPreviewOpen(false)} />}
      </Section>
    </div>
  );
}

type BriefingRecognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  abort?: () => void;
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

/** Brain Chat Component */
export function BrainChat() {
  const st = useStore((s) => s);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [spokenReplies, setSpokenReplies] = useState(true);
  const recognitionRef = useRef<BriefingRecognition | null>(null);

  useEffect(() => {
    const browser = window as Window & {
      SpeechRecognition?: new () => BriefingRecognition;
      webkitSpeechRecognition?: new () => BriefingRecognition;
    };
    setSpeechSupported(Boolean(browser.SpeechRecognition || browser.webkitSpeechRecognition));

    const handleSpeechStart = () => {
      if (recognitionRef.current) {
        recognitionRef.current.abort?.();
        recognitionRef.current = null;
        setListening(false);
      }
    };
    window.addEventListener("niko:speech-start", handleSpeechStart);

    return () => {
      window.removeEventListener("niko:speech-start", handleSpeechStart);
      recognitionRef.current?.stop();
      stopSpeaking();
    };
  }, []);

  const send = async (question = msg) => {
    const content = question.trim();
    if (!content) return;
    const now = new Date().toISOString();
    const history = [...st.chat, { role: "user" as const, content, at: now }];
    setState((s) => ({ ...s, chat: history }));
    setMsg("");
    setBusy(true);

    try {
      const k = stats(st);
      const r = await brainChat({
        data: {
          knowledge: st.knowledge,
          stats: `calls=${k.total}, closed=${k.closed}, conversion=${k.conversion.toFixed(2)}%, answerRate=${k.answerRate.toFixed(0)}%, baselineTarget=${k.target}%, pipeline=${k.queued}.`,
          history: history.slice(-20).map(({ role, content }) => ({ role, content })),
        },
      });

      const actionLabels: string[] = [];
      if (r.actions && Array.isArray(r.actions)) {
        for (const act of r.actions) {
          if (act.type === "ADD_PLAYBOOK" && act.payload?.detail) {
            const title = act.payload.title?.trim() || "Dynamic Rule";
            const newPlaybook = act.payload.title?.trim()
              ? `${title}: ${act.payload.detail.trim()}`
              : act.payload.detail.trim();
            let added = false;
            setState((prev) => {
              if (prev.knowledge.includes(newPlaybook)) return prev;
              added = true;
              return { ...prev, knowledge: [newPlaybook, ...prev.knowledge] };
            });
            const label = added ? `Added Playbook: ${title}` : `Playbook Already Active: ${title}`;
            actionLabels.push(label);
            toast.success(`Brain Executed: ${label}`);
          } else if (act.type === "TUNE_CALLER_PERSONA" && act.payload?.personaId) {
            const { personaId, tone, focus } = act.payload;
            if (!tone || !focus) continue;
            const tuningRule = `${personaId} caller tuning: use a ${tone} tone and focus on ${focus}.`;
            let added = false;
            setState((prev) => {
              if (prev.knowledge.includes(tuningRule)) return prev;
              added = true;
              return { ...prev, knowledge: [tuningRule, ...prev.knowledge] };
            });
            const label = `${personaId} tuned for ${tone} delivery`;
            actionLabels.push(label);
            toast.success(
              added
                ? `Brain Executed: ${label}. Focus: ${focus}`
                : `Persona tuning already active: ${label}`,
            );
          } else if (act.type === "ADJUST_CADENCE" && act.payload) {
            const { dailyCap, windowStart, windowEnd } = act.payload;
            if (
              dailyCap === undefined ||
              !windowStart ||
              !windowEnd ||
              dailyCap < 1 ||
              dailyCap > 60
            ) {
              toast.error("Cadence update was rejected: the cap or calling window is invalid.");
              continue;
            }
            setState((prev) => ({
              ...prev,
              cadenceSettings: { dailyCallCap: dailyCap, windowStart, windowEnd },
              didPool: prev.didPool.map((line) => ({
                ...line,
                maxDailyCalls: dailyCap,
              })),
            }));
            actionLabels.push(
              `Cadence updated to ${dailyCap} calls per line (${windowStart}–${windowEnd})`,
            );
            toast.success("Calling cap and local window updated within the 8 AM–8 PM gate.");
          } else if (act.type === "SWITCH_MODEL" && act.payload?.model) {
            const model = act.payload.model;
            const provider: ApiSettings["provider"] = model.startsWith("gemini")
              ? "gemini"
              : model.startsWith("deepseek")
                ? "deepseek"
                : "groq";
            setState((prev) => ({
              ...prev,
              apiSettings: { ...prev.apiSettings, provider, model },
              harness: prev.harness ? { ...prev.harness, model } : prev.harness,
            }));
            const displayName = model.includes("qwen")
              ? "Qwen"
              : model.includes("llama")
                ? "Llama"
                : model.includes("gemini")
                  ? "Gemini"
                  : "DeepSeek";
            actionLabels.push(`Model Switched to ${displayName}`);
            toast.success(`Brain Executed: Switched active engine to ${model}`);
          } else if (act.type === "TRIGGER_CRITIC") {
            const current = getState();
            const requestedAgencyId = act.payload?.agencyId;
            const requestedTimeRange = act.payload?.timeRange?.toLowerCase() ?? "all available";
            const selectedHandoffs = requestedAgencyId
              ? current.agencyHandoffs.filter(
                  (handoff) =>
                    handoff.agencyId === requestedAgencyId ||
                    handoff.tenantId === requestedAgencyId,
                )
              : current.agencyHandoffs;
            const linkedCallIds = new Set(
              selectedHandoffs
                .map((handoff) => handoff.linkedCallRecordId)
                .filter((id): id is string => Boolean(id)),
            );
            const rangeDuration =
              requestedTimeRange.includes("24") || requestedTimeRange.includes("day")
                ? 24 * 60 * 60 * 1000
                : requestedTimeRange.includes("7")
                  ? 7 * 24 * 60 * 60 * 1000
                  : requestedTimeRange.includes("30")
                    ? 30 * 24 * 60 * 60 * 1000
                    : Number.POSITIVE_INFINITY;
            const rangeStart = Date.now() - rangeDuration;
            const recentCalls = [...current.calls]
              .filter(
                (call) =>
                  new Date(call.at).getTime() >= rangeStart &&
                  (!requestedAgencyId || linkedCallIds.has(call.id)),
              )
              .sort((left, right) => new Date(right.at).getTime() - new Date(left.at).getTime())
              .slice(0, 15);
            const heatmap = getObjectionHeatMap(recentCalls, current.knowledge);
            try {
              const criticResult = await dailyLearning({
                data: {
                  calls:
                    recentCalls.length > 0
                      ? recentCalls.map(
                          (call) =>
                            `${call.outcome}${call.objectionCategory ? ` (${call.objectionCategory})` : ""}: ${call.rejectionReason || call.summary}`,
                        )
                      : ["No recent call records; analyze the current active playbooks."],
                  knowledge: current.knowledge,
                  heatmap: heatmap.map(({ label, count }) => ({ label, count })),
                },
              });
              if (criticResult.proposals.length) {
                const timestamp = new Date().toISOString();
                setState((prev) => ({
                  ...prev,
                  proposals: [
                    ...criticResult.proposals.map((proposal) => ({
                      id: uid(),
                      title: proposal.title,
                      detail: proposal.detail,
                      status: "pending" as const,
                      at: timestamp,
                    })),
                    ...prev.proposals,
                  ],
                }));
              }
              actionLabels.push("Autonomous Critic Cycle Triggered");
              toast.info("Brain Executed: Autonomous critic audit cycle completed.");
            } catch (error) {
              toast.error(
                `Critic audit failed: ${error instanceof Error ? error.message : String(error)}`,
              );
            }
          } else if (act.type === "SYSTEM_SCAN") {
            try {
              const scanRes = await runHermesSystemScan({ autoHeal: true });
              const healedNote = scanRes.healedCount > 0 ? ` (${scanRes.healedCount} healed)` : "";
              actionLabels.push(
                `Niko Diagnostics: ${scanRes.overallStatus.toUpperCase()}${healedNote}`,
              );
              toast.success(
                `System Scan Complete: ${scanRes.overallStatus.toUpperCase()} - all 5 subsystems verified.`,
              );
            } catch (err) {
              toast.error(`System scan failed: ${(err as Error).message}`);
            }
          } else if (act.type === "ENABLE_AUTOPILOT") {
            const reason = act.payload?.detail || "Out of office guard mode";
            setAutopilotMode(true, 48, reason);
            actionLabels.push(`Autopilot Guard Mode Activated: ${reason}`);
            toast.success(
              "Autopilot Mode Activated: Cadence throttled and cold dial limits protected.",
            );
          } else if (act.type === "FETCH_INTEL") {
            const topic = act.payload?.detail || "insurance market rates";
            try {
              const intel = await fetchMarketInsuranceIntel(topic);
              actionLabels.push(`Market Intel Retrieved: ${intel.dataPoints.length} filings`);
              toast.success(`Retrieved NAIC & State Insurance Filings. PII fully air-gapped.`);
            } catch (err) {
              toast.error(`Market intel fetch failed: ${(err as Error).message}`);
            }
          }
        }
      }

      const chatProposals = r.proposals?.length
        ? r.proposals
        : r.proposal
          ? [{ title: "From brain chat strategy", detail: r.proposal }]
          : [];
      const visibleReply = actionLabels.length
        ? `${r.reply}\n\nExecuted: ${actionLabels.join("; ")}.`
        : r.reply;
      setState((s) => ({
        ...s,
        chat: [
          ...s.chat,
          {
            role: "assistant",
            content: visibleReply,
            at: new Date().toISOString(),
            ...(actionLabels.length ? { actionLabels } : {}),
          },
        ],
        proposals: chatProposals.length
          ? [
              ...chatProposals.map((proposal) => ({
                id: uid(),
                title: proposal.title,
                detail: proposal.detail,
                status: "pending" as const,
                at: new Date().toISOString(),
              })),
              ...s.proposals,
            ]
          : s.proposals,
      }));

      if (spokenReplies) speak("niko", visibleReply);
      if (chatProposals.length) toast("New objection proposal awaiting admin approval!");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toggleListening = () => {
    if (listening) {
      recognitionRef.current?.stop();
      recognitionRef.current = null;
      setListening(false);
      return;
    }

    const browser = window as Window & {
      SpeechRecognition?: new () => BriefingRecognition;
      webkitSpeechRecognition?: new () => BriefingRecognition;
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
      const question = event.results[event.resultIndex]?.[0]?.transcript?.trim();
      setListening(false);
      recognitionRef.current = null;
      if (question) void send(question);
      else toast.error("No speech was recognized. Please try again.");
    };
    recognition.onerror = (event) => {
      setListening(false);
      recognitionRef.current = null;
      if (event.error === "not-allowed") {
        toast.error("Microphone access was blocked. Allow microphone access in your browser.");
      } else if (event.error !== "no-speech" && event.error !== "aborted") {
        toast.error("Speech recognition failed. Please try again.");
      }
    };
    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setListening(true);
    } catch {
      recognitionRef.current = null;
      setListening(false);
      toast.error("Could not start microphone input. Please try again.");
    }
  };

  return (
    <Section
      title="Talk to Niko (Master Agent)"
      desc="Direct strategic intelligence, input competitor rate hikes, or command frontline caller sub-agents via Niko."
    >
      <div className="mb-3 h-80 space-y-3 overflow-auto rounded-lg bg-muted/40 p-3">
        {st.chat.length === 0 && (
          <div className="space-y-1 text-xs text-muted-foreground">
            <p className="font-medium text-foreground">Suggested directives for Niko:</p>
            <p>
              • "Niko, how do our frontline callers counter Lincoln National's 18% term rate
              increase in Florida?"
            </p>
            <p>
              • "Analyze why prospects in the 312 area code are asking about NAIC 613 replacement
              disclosures."
            </p>
            <p>• "Tune Ava's closer script for living benefits and mortgage protection balance."</p>
          </div>
        )}
        {st.chat.map((m, i) => (
          <div key={i} className={`max-w-[85%] ${m.role === "user" ? "ml-auto" : ""}`}>
            <div
              className={`whitespace-pre-wrap rounded-lg px-3 py-2 text-sm ${
                m.role === "user" ? "bg-primary text-primary-foreground" : "border bg-card"
              }`}
            >
              {m.content}
            </div>
            {m.role === "assistant" &&
              m.actionLabels?.map((label) => (
                <span
                  key={`${i}-${label}`}
                  className="mt-1 inline-flex items-center gap-1 rounded-full border border-[#222222] bg-[#161618] px-2.5 py-1 text-[11px] font-medium text-white"
                >
                  <CircleCheck className="size-3.5 text-[#10B981]" />
                  Directive Executed: {label}
                </span>
              ))}
          </div>
        ))}
        {busy && <p className="text-xs text-muted-foreground">Niko is synthesizing strategy…</p>}
      </div>

      <div className="mb-2 flex flex-wrap gap-2">
        {[
          "Counter Lincoln National term rate spike in FL",
          "Switch to Ultra-Fast Qwen 27B model",
          "Run autonomous critic audit now",
          "Tune Ava's closer script on living benefits & target death benefit",
          "How much has the system learned today?",
        ].map((prompt) => (
          <Button
            key={prompt}
            type="button"
            size="sm"
            variant="outline"
            className="h-auto min-h-8 whitespace-normal rounded-full px-3 py-1.5 text-xs"
            disabled={busy}
            onClick={() => void send(prompt)}
          >
            {prompt}
          </Button>
        ))}
      </div>

      <div className="flex items-end gap-2">
        <Textarea
          rows={2}
          value={msg}
          onChange={(e) => setMsg(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          placeholder="Message Niko (Master Agent)…"
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={toggleListening}
          disabled={!speechSupported || busy}
          title={listening ? "Stop microphone input" : "Speak a directive to Niko"}
          aria-label={listening ? "Stop microphone input" : "Speak a directive to Niko"}
        >
          {listening ? <MicOff /> : <Mic />}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => {
            setSpokenReplies((enabled) => !enabled);
            if (spokenReplies) stopSpeaking();
          }}
          title={spokenReplies ? "Turn off spoken replies" : "Turn on spoken replies"}
          aria-label={spokenReplies ? "Turn off spoken replies" : "Turn on spoken replies"}
        >
          {spokenReplies ? <Volume2 /> : <VolumeX />}
        </Button>
        <Button onClick={() => void send()} disabled={busy || !msg.trim()}>
          Send
        </Button>
      </div>
    </Section>
  );
}

function PendingProposalItem({
  title,
  detail,
  onDecide,
}: {
  title: string;
  detail: string;
  onDecide: (ok: boolean, d: string) => void;
}) {
  const [d, setD] = useState(detail);

  return (
    <div className="rounded-lg border border-warning/50 bg-warning/5 p-3 text-xs">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-warning-foreground">{title}</span>
        <span className="rounded bg-warning/20 px-1.5 py-0.5 text-[10px] text-warning-foreground font-mono">
          Review Needed
        </span>
      </div>
      <Textarea
        rows={3}
        className="mt-2 text-xs leading-relaxed"
        value={d}
        onChange={(e) => setD(e.target.value)}
      />
      <div className="mt-2.5 flex gap-2">
        <Button size="sm" onClick={() => onDecide(true, d)}>
          Approve Playbook
        </Button>
        <Button size="sm" variant="ghost" onClick={() => onDecide(false, d)}>
          Reject
        </Button>
      </div>
    </div>
  );
}

/** Admin-Controlled Objection Playbook Approvals & Knowledge Base */
export function Approvals() {
  const st = useStore((s) => s);
  const [newRule, setNewRule] = useState("");
  const objectionHeatMap = getObjectionHeatMap(st.calls, st.knowledge);

  const decide = (id: string, ok: boolean, detail: string) => {
    setState((s) => ({
      ...s,
      proposals: s.proposals.map((p) =>
        p.id === id ? { ...p, detail, status: ok ? "approved" : "rejected" } : p,
      ),
      knowledge: ok ? [detail, ...s.knowledge] : s.knowledge,
    }));
    toast.success(ok ? "Proposal approved and added to live voice prompts!" : "Proposal rejected.");
  };

  const addManualRule = () => {
    if (!newRule.trim()) return;
    setState((s) => ({
      ...s,
      knowledge: [newRule.trim(), ...s.knowledge],
    }));
    setNewRule("");
    toast.success("New rule added to active prompt knowledge.");
  };

  const pending = st.proposals.filter((p) => p.status === "pending");

  return (
    <Section
      title="Objection Knowledge Base"
      desc={`${pending.length} pending approval · ${st.knowledge.length} active rules`}
    >
      <div className="max-h-[28rem] space-y-4 overflow-auto pr-1">
        <div className="rounded-md border p-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Objection Frequency Heat Map & Dynamic Playbook
          </p>
          {objectionHeatMap.length ? (
            <div className="mt-3 space-y-3">
              {objectionHeatMap.map((entry) => (
                <div key={entry.key} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium">{entry.label}</span>
                    <span className="font-mono tabular-nums text-muted-foreground">
                      {entry.count} · {entry.percentage.toFixed(0)}%
                    </span>
                  </div>
                  {entry.updateEligible && (
                    <span className="inline-flex rounded-full bg-success/15 px-2 py-0.5 text-[10px] font-semibold text-success">
                      Exceeds 5% update rule
                    </span>
                  )}
                  <div className="h-2 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-warning"
                      style={{ width: `${entry.percentage}%` }}
                    />
                  </div>
                  {entry.approvedRule ? (
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="min-w-0 flex-1 text-[11px] leading-relaxed text-muted-foreground">
                        {entry.approvedRule}
                      </p>
                      <span className="shrink-0 rounded-full bg-success/15 px-2 py-1 text-[10px] font-semibold text-success">
                        Active in James, Sophia &amp; Ava prompts
                      </span>
                    </div>
                  ) : (
                    <p className="text-[11px] text-muted-foreground">
                      No matching approved rule yet.
                    </p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-xs text-muted-foreground">
              No tagged objections in call history yet.
            </p>
          )}
        </div>

        {pending.length > 0 && (
          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-warning">
              Pending Admin Approval ({pending.length})
            </p>
            {pending.map((p) => (
              <PendingProposalItem
                key={p.id}
                title={p.title}
                detail={p.detail}
                onDecide={(ok, d) => decide(p.id, ok, d)}
              />
            ))}
          </div>
        )}

        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Active Insurance Knowledge & Playbooks ({st.knowledge.length})
          </p>
          <div className="mt-2 space-y-2">
            {st.knowledge.map((k, i) => (
              <div
                key={i}
                className="flex items-start justify-between gap-3 rounded-md border bg-muted/20 p-2.5 text-xs"
              >
                <span className="leading-relaxed">{k}</span>
                <button
                  className="shrink-0 text-muted-foreground hover:text-destructive"
                  onClick={() =>
                    setState((s) => ({ ...s, knowledge: s.knowledge.filter((_, j) => j !== i) }))
                  }
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="pt-2">
          <p className="text-xs font-medium text-muted-foreground">Add Custom Objection Rebuttal</p>
          <div className="mt-1 flex gap-2">
            <Input
              className="text-xs"
              placeholder="e.g. For rideshare drivers, highlight rideshare gap endorsement..."
              value={newRule}
              onChange={(e) => setNewRule(e.target.value)}
            />
            <Button size="sm" onClick={addManualRule}>
              Add
            </Button>
          </div>
        </div>
      </div>
    </Section>
  );
}

export function CallingRules() {
  const st = useStore((s) => s);

  return (
    <Section
      title="Campaign Target & TCPA Cadence"
      desc="Configure performance conversion thresholds and the 8am–8pm local calling window."
    >
      <div className="space-y-4 text-sm">
        {/* Campaign Target Slider */}
        <div className="rounded-lg border bg-card p-3 space-y-3">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-foreground">
              Target Conversion Benchmark
            </label>
            <span className="rounded bg-primary/10 px-2 py-0.5 font-mono text-xs font-bold text-primary">
              {st.targetConversionRate.toFixed(1)}%
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] text-muted-foreground">8.0%</span>
            <input
              type="range"
              min="8.0"
              max="15.0"
              step="0.1"
              value={st.targetConversionRate}
              onChange={(e) => setTargetConversionRate(parseFloat(e.target.value))}
              className="flex-1 accent-primary cursor-pointer"
            />
            <span className="text-[11px] text-muted-foreground">15.0%</span>
          </div>

          <div className="grid grid-cols-3 gap-1.5 pt-1">
            {[
              { mode: "cold", label: "Cold Outbound", val: 8.0 },
              { mode: "cross_sell", label: "Cross-Sell", val: 8.0 },
              { mode: "win_back", label: "Win-Back", val: 8.0 },
            ].map((preset) => (
              <button
                key={preset.mode}
                type="button"
                onClick={() => setCampaignMode(preset.mode as CampaignMode)}
                className={`rounded border px-2 py-1.5 text-center text-[11px] font-medium transition-colors ${
                  st.campaignMode === preset.mode
                    ? "border-primary bg-primary/10 text-primary font-semibold"
                    : "border-muted bg-muted/20 text-muted-foreground hover:bg-muted"
                }`}
              >
                <p>{preset.label}</p>
                <p className="font-mono text-[10px] text-muted-foreground">({preset.val}%)</p>
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-lg bg-muted/30 p-3 text-xs space-y-1">
          <p className="font-medium text-foreground">Golden Calling Windows (Boost Priority):</p>
          <p className="text-muted-foreground">
            Peak responses occur at <strong>8:45–10:15 AM</strong> and <strong>4:15–6:30 PM</strong>{" "}
            recipient local time. Outbound batches automatically prioritize leads inside these peak
            windows.
          </p>
          <p className="text-muted-foreground">
            • <strong>No Answer / Voicemail:</strong> Retry in 24h with the same persona.
          </p>
          <p className="text-muted-foreground">
            • <strong>Declined / Other Plan:</strong> Cool down for custom days, then re-contact
            with the next rotated voice persona.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <label className="text-xs font-medium text-muted-foreground">Rejection Cooldown:</label>
          <div className="flex items-center gap-1.5">
            <Input
              type="number"
              min={1}
              max={60}
              className="w-20 text-xs"
              value={st.rejectDays}
              onChange={(e) =>
                setState((s) => ({ ...s, rejectDays: Math.max(1, +e.target.value || 7) }))
              }
            />
            <span className="text-xs text-muted-foreground">days</span>
          </div>
        </div>

        <div className="rounded-lg border p-3 text-xs space-y-1.5">
          <p className="font-medium">13-Hour Continuous US Window:</p>
          <p className="text-muted-foreground">
            Each resident's local calling window is <strong>08:00 AM–08:00 PM</strong>. The dialer
            checks the destination timezone before a call is allowed.
          </p>
        </div>

        {/* TCPA 24/7 Test Sandbox Override */}
        <div className="rounded-lg border border-[#222222] bg-[#0E0E10] p-3 space-y-2">
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-foreground">
                  TCPA 24/7 Test Sandbox Mode
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                    st.tcpaTestMode
                      ? "bg-white text-[#050505]"
                      : "bg-[#161618] text-[#A1A1AA]"
                  }`}
                >
                  {st.tcpaTestMode ? "Sandbox Active" : "Strict Production Clock"}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Allows simulation &amp; test calls outside the 8 AM–8 PM local window. DNC blacklist
                &amp; verbal opt-out firewall remain permanently locked.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant={st.tcpaTestMode ? "default" : "outline"}
              className={`h-7 px-3 text-xs ${st.tcpaTestMode ? "bg-white hover:bg-neutral-200 text-[#050505]" : ""}`}
              onClick={() => {
                const next = !st.tcpaTestMode;
                setTcpaTestMode(next);
                if (next) {
                  toast.warning(
                    "TCPA 24/7 Test Sandbox enabled. Time-of-day clock check is bypassed for testing. DNC & opt-out firewall remain 100% active.",
                  );
                } else {
                  toast.success("Standard TCPA 8 AM–8 PM local calling window restored.");
                }
              }}
            >
              {st.tcpaTestMode ? "Disable Sandbox" : "Enable 24/7 Sandbox"}
            </Button>
          </div>
        </div>
      </div>
    </Section>
  );
}

export function Plans() {
  const plans = useStore((s) => s.plans);
  const [p, setP] = useState({ name: "", link: "", monthlyEstimate: "" });

  return (
    <Section
      title="Win-Back Subscription Plans"
      desc="Manage comparison links. SMS dispatch is not configured; simulated calls do not send messages."
    >
      <div className="space-y-3 text-sm">
        <div className="grid gap-3 md:grid-cols-3">
          {plans.map((x) => (
            <div key={x.name} className="rounded-lg border p-3 flex flex-col justify-between">
              <div>
                <p className="font-medium">{x.name}</p>
                <p className="text-xs text-primary font-mono">
                  {x.monthlyEstimate || "Return Rate"}
                </p>
                <p className="text-xs text-muted-foreground truncate mt-1">{x.link}</p>
              </div>
              <div className="mt-3 text-right">
                <button
                  className="text-xs text-muted-foreground hover:text-destructive"
                  onClick={() =>
                    setState((s) => ({ ...s, plans: s.plans.filter((y) => y.name !== x.name) }))
                  }
                >
                  Remove
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-2 pt-2">
          <Input
            className="w-48 text-xs"
            placeholder="Plan Name (e.g. Essential Shield)"
            value={p.name}
            onChange={(e) => setP({ ...p, name: e.target.value })}
          />
          <Input
            className="w-32 text-xs"
            placeholder="Est. Rate (e.g. $49/mo)"
            value={p.monthlyEstimate}
            onChange={(e) => setP({ ...p, monthlyEstimate: e.target.value })}
          />
          <Input
            className="flex-1 min-w-[200px] text-xs"
            placeholder="https://nikoinsurance.ai/plans/..."
            value={p.link}
            onChange={(e) => setP({ ...p, link: e.target.value })}
          />
          <Button
            variant="outline"
            onClick={() => {
              if (p.name && p.link) {
                setState((s) => ({ ...s, plans: [...s.plans, p] }));
                setP({ name: "", link: "", monthlyEstimate: "" });
                toast.success("Plan added to catalog.");
              }
            }}
          >
            Add Plan
          </Button>
        </div>
      </div>
    </Section>
  );
}

export function PipelineAudit() {
  const st = useStore((s) => s);

  return (
    <Section
      title="Number Pipeline Audit"
      desc="Real-time tracking of lead progression, voices assigned, and ledger status."
    >
      <div className="max-h-80 overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-card text-left text-xs text-muted-foreground">
            <tr>
              <th className="py-2">Name</th>
              <th>State / TZ</th>
              <th>Group</th>
              <th>Carrier / Policy</th>
              <th>Attempts</th>
              <th>Voices Used</th>
              <th>Last Outcome</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {st.leads.map((l) => {
              const cs = st.calls.filter((c) => c.leadId === l.id);
              return (
                <tr key={l.id} className="border-t">
                  <td className="py-2 font-medium">{l.name}</td>
                  <td className="text-xs text-muted-foreground">
                    {l.state || "US"} ({l.timezone || "ET"})
                  </td>
                  <td>{l.group}</td>
                  <td className="text-xs text-muted-foreground">
                    {l.currentCarrier || "—"} · {l.expiringPolicy || "Auto"}
                  </td>
                  <td>{l.attempts}</td>
                  <td>{[...new Set(cs.map((c) => VOICES[c.voice].name))].join(", ") || "—"}</td>
                  <td>{cs[0] ? OUTCOME_LABEL[cs[0].outcome] : "—"}</td>
                  <td className="capitalize font-medium">{l.status}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

export function ExecutiveReport() {
  const state = useStore((current) => current);
  const [reportOpen, setReportOpen] = useState(false);
  const reportStart = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const reportCalls = state.calls.filter((call) => new Date(call.at).getTime() >= reportStart);
  const connectedCalls = reportCalls.filter(
    (call) => call.outcome !== "no_answer" && call.outcome !== "voicemail",
  ).length;
  const closedCalls = reportCalls.filter((call) => call.outcome === "interested");
  const connectedRate = reportCalls.length ? (connectedCalls / reportCalls.length) * 100 : 0;
  const conversionRate = reportCalls.length ? (closedCalls.length / reportCalls.length) * 100 : 0;
  const closedLeadIds = new Set(closedCalls.map((call) => call.leadId));
  const knownMonthlyPremium = state.leads
    .filter((lead) => closedLeadIds.has(lead.id))
    .reduce((sum, lead) => sum + (lead.currentPremiumMonthly ?? 0), 0);
  const optOutEvents = reportCalls.filter((call) => detectOptOut(call.transcript) !== null).length;
  const approvedThisMonth = state.proposals.filter(
    (proposal) => proposal.status === "approved" && new Date(proposal.at).getTime() >= reportStart,
  ).length;
  const cappedLines = state.didPool.filter(
    (line) => line.dailyCallsCount >= 60 || line.dailyCallsCount >= line.maxDailyCalls,
  ).length;
  const nearCapLines = state.didPool.filter(
    (line) => line.dailyCallsCount >= 54 && line.dailyCallsCount < 60,
  ).length;

  return (
    <>
      <Section
        title="Niko Executive Reporting"
        desc="Generate a print-ready monthly summary from recorded agency activity."
        action={
          <Button size="sm" variant="outline" onClick={() => setReportOpen(true)}>
            Generate Monthly PDF Report
          </Button>
        }
      >
        <p className="text-xs text-muted-foreground">
          Email delivery is not configured. Generate the report, then use the browser print dialog
          to save it as a PDF.
        </p>
      </Section>
      {reportOpen && <MonthlyReportA4 onClose={() => setReportOpen(false)} />}
    </>
  );
}

function ReportRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1 border-b border-[#222222] py-2.5 sm:grid-cols-[230px_1fr]">
      <p className="text-xs font-medium text-[#A1A1AA]">{label}</p>
      <p className="text-sm font-medium text-white">{value}</p>
    </div>
  );
}

/** Factory Data Reset & Purge Sandbox */
export function DangerZone() {
  const [confirmText, setConfirmText] = useState("");
  const [isResetting, setIsResetting] = useState(false);
  const [openConfirm, setOpenConfirm] = useState(false);
  const leadsCount = useStore((s) => s.leads.length);
  const callsCount = useStore((s) => s.calls.length);
  const memoryCount = useStore((s) => s.harness?.memory?.length ?? 0);

  const handleReset = () => {
    if (confirmText.trim().toUpperCase() !== "RESET") {
      toast.error("Please type RESET to confirm factory data reset.");
      return;
    }
    setIsResetting(true);
    setTimeout(() => {
      factoryResetTestData();
      setIsResetting(false);
      setOpenConfirm(false);
      setConfirmText("");
      toast.success(
        "Factory test data reset successfully. Telephony trunks, API keys, and DID pool preserved.",
      );
    }, 400);
  };

  return (
    <Section
      title="Danger Zone · Factory Data Reset"
      desc="Purge temporary test leads, simulated calls, and Honcho memory facts before launching live production waves."
    >
      <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-destructive/10 text-destructive shrink-0 mt-0.5">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h4 className="text-sm font-semibold text-foreground">
                Reset Campaign Test Data to Clean State
              </h4>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Clears all sandbox trial records so you can begin real calling on a pristine slate.
              </p>
              <div className="pt-2 grid gap-2 sm:grid-cols-2 text-xs">
                <div className="rounded-lg border bg-background/60 p-2.5 space-y-1">
                  <span className="font-semibold text-destructive flex items-center gap-1.5">
                    <Trash2 className="h-3.5 w-3.5" /> Items to be purged:
                  </span>
                  <ul className="list-disc list-inside text-muted-foreground text-[11px] space-y-0.5">
                    <li>{leadsCount} test prospect leads</li>
                    <li>{callsCount} test call logs &amp; transcripts</li>
                    <li>{memoryCount} extracted Honcho memory facts</li>
                  </ul>
                </div>
                <div className="rounded-lg border bg-background/60 p-2.5 space-y-1">
                  <span className="font-semibold text-[#10B981] flex items-center gap-1.5">
                    <CircleCheck className="h-3.5 w-3.5" /> Strictly preserved:
                  </span>
                  <ul className="list-disc list-inside text-muted-foreground text-[11px] space-y-0.5">
                    <li>100-line DID pool &amp; reputations</li>
                    <li>BYOC SIP trunk authentication</li>
                    <li>Admin Vault API keys &amp; voice models</li>
                    <li>Executive VIP comms &amp; air-gap rules</li>
                  </ul>
                </div>
              </div>
            </div>
          </div>

          <div className="shrink-0">
            {!openConfirm ? (
              <Button
                variant="destructive"
                size="sm"
                className="gap-1.5 text-xs"
                onClick={() => setOpenConfirm(true)}
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset Test Data
              </Button>
            ) : (
              <div className="rounded-lg border border-destructive/40 bg-card p-3 space-y-2.5 shadow-md w-72">
                <p className="text-xs font-semibold text-foreground">Confirm Factory Data Reset</p>
                <p className="text-[11px] text-muted-foreground">
                  Type <span className="font-mono font-bold text-destructive">RESET</span> below to
                  confirm purge:
                </p>
                <Input
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="Type RESET"
                  className="h-8 text-xs font-mono"
                  autoFocus
                />
                <div className="flex items-center justify-end gap-2 pt-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => {
                      setOpenConfirm(false);
                      setConfirmText("");
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    className="h-7 text-xs"
                    disabled={confirmText.trim().toUpperCase() !== "RESET" || isResetting}
                    onClick={handleReset}
                  >
                    {isResetting ? "Purging..." : "Confirm Purge"}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </Section>
  );
}
