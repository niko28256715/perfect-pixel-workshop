import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Headphones,
  Loader2,
  MessageCircle,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  RotateCcw,
  Send,
  Volume2,
  VolumeX,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  BROWSER_CONSULTATIVE_WINDOW,
  COMMISSION_RECOVERY_ASSUMPTIONS,
  estimateCommissionRecovery,
} from "@/lib/beta-plan";
import { demoHotDeal, saveDemoCall } from "@/lib/learning.functions";
import {
  buildHermesSubAgentPromptBlock,
  HERMES_STRATEGY_EVENT,
} from "@/lib/hermes/strategy-engine";
import { invokeNikoBrain, speakNikoVoice } from "@/lib/niko-brain-client";
import { ByoSipTrunkGate } from "@/components/common/ByoSipTrunkGate";
import { cn } from "@/lib/utils";
import { stopSpeaking, unlockBrowserAudio } from "@/lib/voices";

const DEFAULT_DEMO_NICHE = "Term Life";

type CallStage = "intake" | "active" | "summary";

interface RoleplayTurn {
  role: "user" | "assistant";
  content: string;
}

interface HotDealDossier {
  interest: string;
  previousPlan: string;
  statedVolume?: string;
  estimatedMonthlyRevenue?: string;
  objection: string;
  resolution: string;
  nextStep: string;
  whisper: string;
}

interface BrowserSpeechResultEvent {
  results: ArrayLike<{
    isFinal?: boolean;
    0?: { transcript?: string };
  }>;
}

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: BrowserSpeechResultEvent) => void) | null;
  onerror: ((event?: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

const QUICK_OBJECTIONS = [
  "Is it robotic?",
  "What about TCPA?",
  "How many transfers do 100 lines produce?",
  "Our aged lead data is 2+ years old",
  "Too expensive right now",
  "Activate $2,500 Enterprise Launch now",
];

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function formatTimer(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

async function blobToCompactDataUrl(chunks: Blob[], mimeType: string): Promise<string | undefined> {
  if (!chunks.length) return undefined;
  const blob = new Blob(chunks, { type: mimeType || "audio/webm" });
  if (blob.size === 0 || blob.size > 240_000) return undefined;
  return await new Promise<string | undefined>((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : undefined;
      resolve(result && result.length <= 340_000 ? result : undefined);
    };
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(blob);
  });
}

export function DemoCallCard() {
  const [stage, setStage] = useState<CallStage>("intake");
  const [visitor, setVisitor] = useState("");
  const [agency, setAgency] = useState("");
  const [niche, setNiche] = useState(DEFAULT_DEMO_NICHE);
  const [statedVolume, setStatedVolume] = useState("1,000+ aged leads/mo");
  const [activeLines, setActiveLines] = useState("10");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [visitorEmail, setVisitorEmail] = useState("");
  const parsedActiveLines = Number(activeLines);
  const validLines =
    Number.isInteger(parsedActiveLines) && parsedActiveLines > 0
      ? Math.min(1000, Math.max(1, parsedActiveLines))
      : null;
  const dailyDialsEstimate = validLines ? validLines * 60 : null;
  const dailyTransfersEstimate = dailyDialsEstimate ? Math.round(dailyDialsEstimate * 0.08) : null;
  const commissionEstimate =
    validLines !== null ? estimateCommissionRecovery(validLines, statedVolume) : null;
  const [hermesStrategyBlock, setHermesStrategyBlock] = useState<string>(() =>
    buildHermesSubAgentPromptBlock(),
  );

  useEffect(() => {
    const syncHermes = () => {
      setHermesStrategyBlock(buildHermesSubAgentPromptBlock());
    };
    window.addEventListener(HERMES_STRATEGY_EVENT, syncHermes);
    window.addEventListener("storage", syncHermes);
    return () => {
      window.removeEventListener(HERMES_STRATEGY_EVENT, syncHermes);
      window.removeEventListener("storage", syncHermes);
    };
  }, []);

  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [extendedSession, setExtendedSession] = useState(false);
  const [checkoutModalOpen, setCheckoutModalOpen] = useState(false);
  const [history, setHistory] = useState<RoleplayTurn[]>([]);
  const [replyInput, setReplyInput] = useState("");
  const [busyTurn, setBusyTurn] = useState(false);
  const [advisorSpeaking, setAdvisorSpeaking] = useState(false);
  const [listening, setListening] = useState(false);
  const [micPermission, setMicPermission] = useState<"unknown" | "granted" | "denied">("unknown");
  const [muted, setMuted] = useState(false);

  const [dossierLoading, setDossierLoading] = useState(false);
  const [hotDeal, setHotDeal] = useState<HotDealDossier | null>(null);
  const [dossierError, setDossierError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [completedDuration, setCompletedDuration] = useState(0);

  const historyRef = useRef<RoleplayTurn[]>([]);
  const stageRef = useRef<CallStage>("intake");
  const elapsedRef = useRef(0);
  const busyTurnRef = useRef(false);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recorderMimeRef = useRef("audio/webm");
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const silenceSubmitTimerRef = useRef<number | null>(null);
  const micFlushedRef = useRef(false);
  const mutedRef = useRef(false);
  const endingRef = useRef(false);

  historyRef.current = history;
  stageRef.current = stage;
  elapsedRef.current = elapsedSeconds;
  busyTurnRef.current = busyTurn;
  mutedRef.current = muted;

  const stopAudioPlayback = useCallback(() => {
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current = null;
    }
    stopSpeaking();
    setAdvisorSpeaking(false);
  }, []);

  const stopRecorderAndGetAudio = useCallback(async (): Promise<string | undefined> => {
    const recorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (!recorder || recorder.state === "inactive") {
      return await blobToCompactDataUrl(recordedChunksRef.current, recorderMimeRef.current);
    }
    await new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
      try {
        recorder.stop();
      } catch {
        resolve();
      }
    });
    return await blobToCompactDataUrl(recordedChunksRef.current, recorderMimeRef.current);
  }, []);

  const clearSilenceTimer = useCallback(() => {
    if (silenceSubmitTimerRef.current !== null) {
      window.clearTimeout(silenceSubmitTimerRef.current);
      silenceSubmitTimerRef.current = null;
    }
  }, []);

  const cleanupCallMedia = useCallback(() => {
    clearSilenceTimer();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        /* ignore */
      }
      recognitionRef.current = null;
    }
    setListening(false);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        /* ignore */
      }
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    stopAudioPlayback();
  }, [clearSilenceTimer, stopAudioPlayback]);

  useEffect(() => {
    return () => {
      cleanupCallMedia();
    };
  }, [cleanupCallMedia]);

  const speakAdvisorLine = useCallback(
    async (text: string) => {
      if (!text.trim() || mutedRef.current || stageRef.current !== "active") return;
      stopAudioPlayback();
      setAdvisorSpeaking(true);
      try {
        if (stageRef.current === "active" && !mutedRef.current) {
          await new Promise<void>((resolve) => {
            try {
              speakNikoVoice(text, "demo_roleplay", resolve);
            } catch {
              resolve();
            }
          });
        }
      } finally {
        setAdvisorSpeaking(false);
      }
    },
    [stopAudioPlayback],
  );

  const finalizeCall = useCallback(async () => {
    if (endingRef.current || stageRef.current !== "active") return;
    endingRef.current = true;
    const duration = Math.max(1, elapsedRef.current);
    setCompletedDuration(duration);
    setCheckoutModalOpen(false);
    const audioDataUrl = await stopRecorderAndGetAudio();
    cleanupCallMedia();
    setStage("summary");
    setDossierLoading(true);
    setDossierError(null);
    setSavedNotice(null);

    const safeVisitor = visitor.trim() || "Agency Principal";
    const safeAgency = agency.trim() || "Premier Insurance Group";
    const safeNiche = niche.trim() || DEFAULT_DEMO_NICHE;
    const safeVolume = statedVolume.trim() || "1,000+ aged leads/mo";
    let compiledDeal: HotDealDossier | null = null;

    try {
      compiledDeal = await demoHotDeal({
        data: {
          visitor: safeVisitor,
          agency: safeAgency,
          niche: safeNiche,
          statedVolume: safeVolume,
          history: historyRef.current,
        },
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not generate hot deal dossier.";
      setDossierError(message);
      toast.error(message);
    }

    setHotDeal(compiledDeal);

    try {
      const saved = await saveDemoCall({
        data: {
          visitor: safeVisitor,
          agency: safeAgency,
          niche: safeNiche,
          statedVolume: safeVolume,
          ...(visitorEmail.trim() ? { email: visitorEmail.trim() } : {}),
          ...(phoneNumber.trim() ? { phoneNumber: phoneNumber.trim() } : {}),
          durationSeconds: duration,
          history: historyRef.current,
          ...(compiledDeal ? { hotDeal: compiledDeal } : {}),
          ...(audioDataUrl ? { audioDataUrl } : {}),
        },
      });
      setSavedNotice(
        `Transcript logged (${saved.callId}) to prospects, demo_calls & founder_waitlist`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the demo transcript.");
    } finally {
      setDossierLoading(false);
      endingRef.current = false;
    }
  }, [
    agency,
    cleanupCallMedia,
    niche,
    phoneNumber,
    statedVolume,
    stopRecorderAndGetAudio,
    visitor,
    visitorEmail,
  ]);

  const sendProspectTurn = useCallback(
    async (rawText: string) => {
      const cleaned = rawText.trim();
      if (!cleaned || busyTurn || stageRef.current !== "active") return;
      unlockBrowserAudio();

      const userTurn: RoleplayTurn = { role: "user", content: cleaned };
      const nextHistory = [...historyRef.current, userTurn];
      historyRef.current = nextHistory;
      setHistory(nextHistory);
      setReplyInput("");
      setBusyTurn(true);

      const explicitCheckoutAsk =
        /\b(?:activate|checkout|sign me up|buy now|start now|lock in)\b/i.test(cleaned);

      try {
        const hermesRules = hermesStrategyBlock || buildHermesSubAgentPromptBlock();
        const { reply, action, trigger_checkout } = await invokeNikoBrain({
          persona: "demo",
          mode: "demo_roleplay",
          context: `Visitor: ${visitor.trim()}. Agency: ${agency.trim()}. Industry: ${niche}. Stated lead volume: ${statedVolume.trim() || "not provided"}. Active lines: ${activeLines} (${dailyDialsEstimate ?? 600} dials/day, ~${dailyTransfersEstimate ?? 48} transfers/day @ 8%). Modeled monthly commission recovery: ${commissionEstimate?.projectedMonthlyCommissionUsd ?? "not available"} USD using a ${COMMISSION_RECOVERY_ASSUMPTIONS.closerBindRate * 100}% modeled bind rate and $${COMMISSION_RECOVERY_ASSUMPTIONS.averageCommissionPerBoundPolicyUsd} average commission per bound policy. 3-to-5 minute consultative AI closer call; explain the model and guide to /plans.${hermesRules ? `\n\n${hermesRules}` : ""}`,
          messages: nextHistory,
        });
        if (stageRef.current !== "active") return;
        const assistantTurn: RoleplayTurn = { role: "assistant", content: reply };
        const updatedHistory = [...historyRef.current, assistantTurn];
        historyRef.current = updatedHistory;
        setHistory(updatedHistory);
        void speakAdvisorLine(reply);
        if (action === "OPEN_CHECKOUT" || trigger_checkout || explicitCheckoutAsk) {
          setCheckoutModalOpen(true);
        }
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Niko could not respond right now.");
      } finally {
        setBusyTurn(false);
      }
    },
    [
      activeLines,
      agency,
      busyTurn,
      commissionEstimate,
      dailyDialsEstimate,
      dailyTransfersEstimate,
      hermesStrategyBlock,
      niche,
      speakAdvisorLine,
      statedVolume,
      visitor,
    ],
  );

  // Consultative 3–5 min duration clock (continues cleanly if extended)
  useEffect(() => {
    if (stage !== "active") return;
    const interval = window.setInterval(() => {
      const nextElapsed = elapsedRef.current + 1;
      elapsedRef.current = nextElapsed;
      setElapsedSeconds(nextElapsed);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [stage]);

  const [liveMicTranscript, setLiveMicTranscript] = useState("");
  const micCommittedRef = useRef("");
  const micSegmentRef = useRef("");
  const manualMicStopRef = useRef(false);

  const flushCapturedSpeech = useCallback(() => {
    clearSilenceTimer();
    if (micFlushedRef.current) return;
    const finalTranscript = [micCommittedRef.current, micSegmentRef.current]
      .filter(Boolean)
      .join(" ")
      .trim();
    micCommittedRef.current = "";
    micSegmentRef.current = "";
    setLiveMicTranscript("");
    if (finalTranscript && stageRef.current === "active") {
      micFlushedRef.current = true;
      void sendProspectTurn(finalTranscript);
    }
  }, [clearSilenceTimer, sendProspectTurn]);

  const startMicRecognition = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      toast.error(
        "Live speech recognition is unavailable in this browser. Use quick objections or type below.",
      );
      return;
    }
    if (recognitionRef.current) {
      clearSilenceTimer();
      manualMicStopRef.current = true;
      try {
        recognitionRef.current.stop();
      } catch {
        recognitionRef.current = null;
        setListening(false);
        flushCapturedSpeech();
      }
      return;
    }

    stopAudioPlayback();
    clearSilenceTimer();
    manualMicStopRef.current = false;
    micFlushedRef.current = false;
    micCommittedRef.current = "";
    micSegmentRef.current = "";
    setLiveMicTranscript("");

    const bindAndStart = (rec: BrowserSpeechRecognition) => {
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = "en-US";
      micSegmentRef.current = "";
      rec.onresult = (event: BrowserSpeechResultEvent) => {
        const seg = Array.from(event.results)
          .map((r) => r[0]?.transcript ?? "")
          .join(" ")
          .trim();
        micSegmentRef.current = seg;
        const combined = [micCommittedRef.current, seg].filter(Boolean).join(" ").trim();
        setLiveMicTranscript(combined);

        clearSilenceTimer();
        if (combined && !manualMicStopRef.current && stageRef.current === "active") {
          silenceSubmitTimerRef.current = window.setTimeout(() => {
            if (
              recognitionRef.current !== rec ||
              stageRef.current !== "active" ||
              busyTurnRef.current
            ) {
              return;
            }
            manualMicStopRef.current = true;
            try {
              rec.stop();
            } catch {
              recognitionRef.current = null;
              setListening(false);
              flushCapturedSpeech();
            }
          }, 1500);
        }
      };
      rec.onerror = (event?: { error?: string }) => {
        const code = event?.error;
        if (code !== "aborted" && code !== "no-speech") {
          clearSilenceTimer();
          manualMicStopRef.current = true;
          setListening(false);
          if (code === "not-allowed") {
            setMicPermission("denied");
            toast.error("Microphone permission denied — allow mic access or type below.");
          }
        }
      };
      rec.onend = () => {
        if (micSegmentRef.current.trim()) {
          micCommittedRef.current = [micCommittedRef.current, micSegmentRef.current]
            .filter(Boolean)
            .join(" ")
            .trim();
          micSegmentRef.current = "";
        }
        if (!manualMicStopRef.current && stageRef.current === "active") {
          const nextRec = new Ctor();
          recognitionRef.current = nextRec;
          bindAndStart(nextRec);
          try {
            nextRec.start();
            return;
          } catch {
            // fall through if restart fails
          }
        }
        clearSilenceTimer();
        recognitionRef.current = null;
        setListening(false);
        flushCapturedSpeech();
      };
      rec.start();
    };

    const recognition = new Ctor();
    recognitionRef.current = recognition;
    setListening(true);
    try {
      bindAndStart(recognition);
    } catch {
      recognitionRef.current = null;
      setListening(false);
      toast.error(
        "Could not start microphone capture right now. Type or use quick objections below.",
      );
    }
  }, [clearSilenceTimer, flushCapturedSpeech, stopAudioPlayback]);

  const launchDemoSession = async (rawVisitor: string, rawAgency: string) => {
    unlockBrowserAudio();
    const trimmedVisitor = rawVisitor.trim();
    const trimmedAgency = rawAgency.trim();

    endingRef.current = false;
    recordedChunksRef.current = [];
    setHotDeal(null);
    setDossierError(null);
    setSavedNotice(null);
    setCheckoutModalOpen(false);
    setExtendedSession(false);
    setHistory([]);
    historyRef.current = [];
    setElapsedSeconds(0);
    elapsedRef.current = 0;

    if (typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        if (typeof MediaRecorder !== "undefined") {
          try {
            const recorder = new MediaRecorder(stream);
            recorderMimeRef.current = recorder.mimeType || "audio/webm";
            recorder.ondataavailable = (ev) => {
              if (ev.data && ev.data.size > 0 && recordedChunksRef.current.length < 18) {
                recordedChunksRef.current.push(ev.data);
              }
            };
            recorder.start(1000);
            mediaRecorderRef.current = recorder;
          } catch {
            // Optional audio capture unsupported
          }
        }
        setMicPermission("granted");
      } catch {
        setMicPermission("denied");
      }
    } else {
      setMicPermission("denied");
    }

    setStage("active");
    stageRef.current = "active";
    setBusyTurn(true);

    const safeGreetingName =
      trimmedVisitor && !/^agency principal$/i.test(trimmedVisitor) ? trimmedVisitor : "there";
    const fallbackGreeting = `Hey ${safeGreetingName}, I'm Niko—how many aged insurance leads are sitting untouched in your CRM right now?`;

    try {
      const hermesRules = hermesStrategyBlock || buildHermesSubAgentPromptBlock();
      const { reply } = await invokeNikoBrain({
        persona: "demo",
        mode: "demo_roleplay",
        context: `Visitor: ${trimmedVisitor}. Agency: ${trimmedAgency}. Industry: ${niche}. Stated lead volume: ${statedVolume.trim() || "not provided"}. Active lines: ${activeLines} (${dailyDialsEstimate ?? 600} dials/day, ~${dailyTransfersEstimate ?? 48} transfers/day @ 8%). Modeled monthly commission recovery: ${commissionEstimate?.projectedMonthlyCommissionUsd ?? "not available"} USD using a ${COMMISSION_RECOVERY_ASSUMPTIONS.closerBindRate * 100}% modeled bind rate and $${COMMISSION_RECOVERY_ASSUMPTIONS.averageCommissionPerBoundPolicyUsd} average commission per bound policy. Full 3-to-5 minute consultative closing call.${hermesRules ? `\n\n${hermesRules}` : ""}`,
        messages: [
          {
            role: "user",
            content: "__DEMO_OPENING_GREETING__",
          },
        ],
      });
      if (stageRef.current !== "active") return;
      const openingReply = reply?.trim() || fallbackGreeting;
      const openingTurn: RoleplayTurn = { role: "assistant", content: openingReply };
      historyRef.current = [openingTurn];
      setHistory([openingTurn]);
      void speakAdvisorLine(openingReply);
    } catch {
      if (stageRef.current !== "active") return;
      const openingTurn: RoleplayTurn = { role: "assistant", content: fallbackGreeting };
      historyRef.current = [openingTurn];
      setHistory([openingTurn]);
      void speakAdvisorLine(fallbackGreeting);
    } finally {
      setBusyTurn(false);
    }
  };

  const startCall = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedVisitor = visitor.trim();
    const trimmedAgency = agency.trim();
    if (trimmedVisitor.length < 2) {
      toast.error("Enter your name to start the live browser call with Niko.");
      return;
    }
    if (trimmedAgency.length < 2) {
      toast.error("Enter your insurance agency name.");
      return;
    }
    await launchDemoSession(trimmedVisitor, trimmedAgency);
  };

  const startInstantDemo = async () => {
    const safeVisitor = visitor.trim().length >= 2 ? visitor.trim() : "Agency Principal";
    const safeAgency = agency.trim().length >= 2 ? agency.trim() : "Premier Insurance Group";
    setVisitor(safeVisitor);
    setAgency(safeAgency);
    await launchDemoSession(safeVisitor, safeAgency);
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    mutedRef.current = next;
    if (next) stopAudioPlayback();
  };

  const resetDemo = () => {
    cleanupCallMedia();
    recordedChunksRef.current = [];
    setStage("intake");
    setElapsedSeconds(0);
    setExtendedSession(false);
    setCheckoutModalOpen(false);
    setCompletedDuration(0);
    setHistory([]);
    setHotDeal(null);
    setDossierError(null);
    setSavedNotice(null);
    setMicPermission("unknown");
  };

  const interestLower = (hotDeal?.interest ?? "Warm").toLowerCase();
  const statusDotColor =
    interestLower === "hot"
      ? "bg-[#10B981]"
      : interestLower === "cold"
        ? "bg-[#EF4444]"
        : "bg-white";

  const activeCallStatus = advisorSpeaking || busyTurn ? "Niko Speaking..." : "Listening to you...";
  return (
    <section
      id="demo-call"
      aria-labelledby="executive-demo-title"
      className="mx-auto max-w-2xl rounded-2xl border border-[#222222] bg-[#0E0E10] p-6 sm:p-8"
    >
      <div className="space-y-6">
        <div className="space-y-2 text-center">
          <div className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-white">
            <Headphones className="h-4 w-4 text-[#A1A1AA]" />
            <span>
              Niko Enterprise — Invite-Only Partner Sandbox (Partner Code: NIKO2026) ·{" "}
              {BROWSER_CONSULTATIVE_WINDOW.label}
            </span>
          </div>
          <h2 id="executive-demo-title" className="text-2xl font-bold text-white sm:text-3xl">
            Speak Live With Niko Enterprise Closer
          </h2>
          <p className="text-sm leading-relaxed text-[#A1A1AA]">
            Untimed live consultative discovery: hear an objection roleplay, model commission
            recovery from your line count and lead volume, and activate the $2,500 Month-1
            Enterprise Launch with 10 Free Qualified Warm Transfers (&gt;20s closer talk time) and
            Full Beta Performance &amp; Refund Guarantee.
          </p>
        </div>

        {stage === "intake" && (
          <form onSubmit={startCall} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="demo-visitor-name"
                  className="mb-1.5 block text-xs font-medium text-[#A1A1AA]"
                >
                  Your Name *
                </label>
                <Input
                  id="demo-visitor-name"
                  required
                  placeholder="e.g. David Vance"
                  value={visitor}
                  onChange={(e) => setVisitor(e.target.value)}
                  maxLength={80}
                  className="border-[#222222] bg-[#050505] text-white"
                />
              </div>
              <div>
                <label
                  htmlFor="demo-agency-name"
                  className="mb-1.5 block text-xs font-medium text-[#A1A1AA]"
                >
                  Agency Name *
                </label>
                <Input
                  id="demo-agency-name"
                  required
                  placeholder="e.g. Apex Life Partners"
                  value={agency}
                  onChange={(e) => setAgency(e.target.value)}
                  maxLength={120}
                  className="border-[#222222] bg-[#050505] text-white"
                />
              </div>
              <div>
                <label
                  htmlFor="demo-niche"
                  className="mb-1.5 block text-xs font-medium text-[#A1A1AA]"
                >
                  Insurance Niche
                </label>
                <select
                  id="demo-niche"
                  value={niche}
                  onChange={(e) => setNiche(e.target.value)}
                  className="h-9 w-full rounded-md border border-[#222222] bg-[#050505] px-3 text-sm text-white"
                >
                  <option value="Term Life">Term Life</option>
                  <option value="Final Expense">Final Expense</option>
                  <option value="Mortgage Protection">Mortgage Protection</option>
                  <option value="IUL">IUL</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="demo-lead-volume"
                  className="mb-1.5 block text-xs font-medium text-[#A1A1AA]"
                >
                  Monthly Aged Lead Volume
                </label>
                <Input
                  id="demo-lead-volume"
                  placeholder="e.g. 2,500 aged leads/mo"
                  value={statedVolume}
                  onChange={(e) => setStatedVolume(e.target.value)}
                  maxLength={80}
                  className="border-[#222222] bg-[#050505] text-white"
                />
              </div>
              <div>
                <label
                  htmlFor="demo-active-lines"
                  className="mb-1.5 block text-xs font-medium text-[#A1A1AA]"
                >
                  Active Dialing Lines
                </label>
                <Input
                  id="demo-active-lines"
                  type="number"
                  min={1}
                  max={1000}
                  value={activeLines}
                  onChange={(e) => setActiveLines(e.target.value)}
                  className="border-[#222222] bg-[#050505] text-white"
                />
              </div>
              <div>
                <label
                  htmlFor="demo-visitor-email"
                  className="mb-1.5 block text-xs font-medium text-[#A1A1AA]"
                >
                  Work Email (Optional)
                </label>
                <Input
                  id="demo-visitor-email"
                  type="email"
                  placeholder="david@apexlifepartners.com"
                  value={visitorEmail}
                  onChange={(e) => setVisitorEmail(e.target.value)}
                  maxLength={160}
                  className="border-[#222222] bg-[#050505] text-white"
                />
              </div>
              <div>
                <label
                  htmlFor="demo-agency-phone"
                  className="mb-1.5 block text-xs font-medium text-[#A1A1AA]"
                >
                  WhatsApp / Phone (Optional)
                </label>
                <Input
                  id="demo-agency-phone"
                  placeholder="+1 (214) 555-0199"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  maxLength={40}
                  className="border-[#222222] bg-[#050505] font-mono text-white"
                />
              </div>
            </div>

            <div aria-live="polite" className="rounded-xl border border-[#222222] bg-[#050505] p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-[#A1A1AA]">
                Modeled Daily Capacity &amp; Monthly Commission Recovery
              </p>
              <p className="mt-1 text-2xl font-semibold text-white">
                {commissionEstimate
                  ? `${new Intl.NumberFormat("en-US", {
                      style: "currency",
                      currency: "USD",
                      maximumFractionDigits: 0,
                    }).format(commissionEstimate.projectedMonthlyCommissionUsd)} / month`
                  : "Enter valid lead volume and active lines"}
              </p>
              {dailyDialsEstimate !== null && dailyTransfersEstimate !== null ? (
                <div className="mt-2 flex flex-wrap gap-3 font-mono text-xs text-white">
                  <span>{dailyDialsEstimate.toLocaleString()} dials/day (60/line)</span>
                  <span className="text-[#A1A1AA]">·</span>
                  <span>~{dailyTransfersEstimate.toLocaleString()} transfers/day (8%)</span>
                </div>
              ) : null}
              <p className="mt-1.5 text-xs text-[#A1A1AA]">
                {commissionEstimate
                  ? `${commissionEstimate.projectedMonthlyTransfers.toLocaleString()} projected transfers/mo · ${commissionEstimate.projectedBoundPolicies.toLocaleString()} modeled bound policies. Assumes ${COMMISSION_RECOVERY_ASSUMPTIONS.closerBindRate * 100}% bind rate and $${COMMISSION_RECOVERY_ASSUMPTIONS.averageCommissionPerBoundPolicyUsd.toLocaleString()} average commission per policy; estimate only, not a guarantee.`
                  : "Projection is unavailable until both inputs are valid; estimate only, not a guarantee."}
              </p>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row">
              <Button
                type="submit"
                aria-label="Start 3–5 Min Closer Call with Niko · Start Live Voice Consultation"
                className="flex-1 gap-2 bg-white py-3 text-sm font-semibold text-[#050505] hover:bg-neutral-200 whitespace-nowrap"
              >
                <PhoneCall className="h-4 w-4" />
                Start Live Voice Consultation with Niko
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => void startInstantDemo()}
                className="border-[#222222] bg-[#050505] py-3 text-sm font-semibold text-white hover:bg-[#161618] whitespace-nowrap"
              >
                1-Click Instant Start
              </Button>
            </div>
          </form>
        )}

        {stage === "active" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#222222] bg-[#050505] p-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <span>Niko Closer · {agency}</span>
                  <span className="inline-flex items-center gap-1.5 rounded border border-[#222222] bg-[#0E0E10] px-2 py-0.5 font-mono text-[11px] text-white whitespace-nowrap">
                    <span
                      className={cn(
                        "h-2 w-2 rounded-full",
                        advisorSpeaking || busyTurn ? "bg-[#10B981]" : "bg-white",
                      )}
                    />
                    {activeCallStatus}
                  </span>
                </div>
                <p className="text-xs text-[#A1A1AA]">
                  {niche} Untimed Consultative Closer ·{" "}
                  {micPermission === "granted"
                    ? "Microphone Active"
                    : "Mic blocked — quick objections & text enabled"}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div
                  aria-label="Elapsed demo call duration"
                  className="rounded-lg border border-[#222222] bg-[#0E0E10] px-3 py-1.5 font-mono text-base font-bold tabular-nums text-white"
                >
                  {formatTimer(elapsedSeconds)}
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setCheckoutModalOpen(true)}
                  className="bg-white text-[#050505] hover:bg-neutral-200 font-semibold whitespace-nowrap"
                >
                  <CreditCard className="mr-1.5 h-3.5 w-3.5" />
                  $2,500 Instant Checkout
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  onClick={toggleMute}
                  aria-label={muted ? "Unmute Niko" : "Mute Niko"}
                  className="border-[#222222] bg-[#0E0E10] text-white hover:bg-[#161618]"
                >
                  {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={() => void finalizeCall()}
                  className="gap-1.5 whitespace-nowrap"
                >
                  <PhoneOff className="h-4 w-4" />
                  End Call &amp; View Deal Card
                </Button>
              </div>
            </div>

            {elapsedSeconds >= BROWSER_CONSULTATIVE_WINDOW.targetMaxSeconds && !extendedSession && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#222222] bg-[#050505] px-4 py-2.5 text-xs">
                <span className="text-[#A1A1AA]">
                  Reached 5:00 consultative closing window. Continue talking with Niko or open
                  checkout.
                </span>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 border-[#222222] bg-[#0E0E10] text-white hover:bg-[#161618]"
                    onClick={() => setExtendedSession(true)}
                  >
                    Continue Session
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="h-7 bg-white text-[#050505] hover:bg-neutral-200 font-semibold"
                    onClick={() => setCheckoutModalOpen(true)}
                  >
                    Open $2,500 Checkout
                  </Button>
                </div>
              </div>
            )}

            {/* Live Transcript */}
            <div className="max-h-60 space-y-2.5 overflow-y-auto rounded-xl border border-[#222222] bg-[#050505] p-4">
              {history.length === 0 && (
                <div className="flex items-center gap-2 text-xs text-[#A1A1AA]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
                  <span>Connecting Niko AI on {niche} briefing…</span>
                </div>
              )}
              {history.map((turn, idx) => (
                <div
                  key={idx}
                  className={cn("flex", turn.role === "user" ? "justify-end" : "justify-start")}
                >
                  <div
                    className={cn(
                      "max-w-[85%] rounded-xl border px-3.5 py-2 text-xs leading-relaxed",
                      turn.role === "user"
                        ? "border-white/30 bg-[#161618] text-white"
                        : "border-[#222222] bg-[#0E0E10] text-white",
                    )}
                  >
                    <span className="mb-0.5 block font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]">
                      {turn.role === "user" ? visitor : "Niko Closer"}
                    </span>
                    {turn.content}
                  </div>
                </div>
              ))}
              {listening && (
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-xl border border-[#222222] bg-[#161618] px-3.5 py-2 text-xs italic leading-relaxed text-[#A1A1AA]">
                    <span className="mb-0.5 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider not-italic text-white">
                      <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                      Listening (live transcript)
                    </span>
                    {liveMicTranscript ||
                      "Listening — speak naturally, pause briefly to auto-send or click Stop & Send…"}
                  </div>
                </div>
              )}
              {busyTurn && history.length > 0 && (
                <div className="text-xs text-[#A1A1AA]">Niko is replying…</div>
              )}
            </div>

            {/* Voice + Text + Objection Chips */}
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant={listening ? "default" : "outline"}
                  size="sm"
                  onClick={startMicRecognition}
                  disabled={busyTurn}
                  className={cn(
                    "gap-1.5 border-[#222222]",
                    listening
                      ? "bg-white text-[#050505] font-semibold"
                      : "bg-[#050505] text-white hover:bg-[#161618]",
                  )}
                >
                  {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                  {listening ? "Stop & Send to Niko" : "Start Speaking"}
                </Button>
                {advisorSpeaking && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => stopAudioPlayback()}
                    className="gap-1.5 border-[#222222] bg-[#050505] text-white hover:bg-[#161618]"
                  >
                    <VolumeX className="h-3.5 w-3.5" />
                    Mute / Stop Audio
                  </Button>
                )}
                {QUICK_OBJECTIONS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    disabled={busyTurn}
                    onClick={() => void sendProspectTurn(chip)}
                    className="cursor-pointer rounded-lg border border-[#222222] bg-[#050505] px-2.5 py-1.5 text-[11px] font-medium text-[#A1A1AA] transition-colors hover:border-white/40 hover:text-white disabled:opacity-50"
                  >
                    {chip}
                  </button>
                ))}
              </div>

              <div className="flex gap-2">
                <Input
                  value={replyInput}
                  onChange={(e) => setReplyInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void sendProspectTurn(replyInput);
                    }
                  }}
                  placeholder="Share lead volume, raise an objection, or ask to checkout…"
                  disabled={busyTurn}
                  aria-label="Type prospect response"
                  className="border-[#222222] bg-[#050505] text-white"
                />
                <Button
                  type="button"
                  size="icon"
                  disabled={busyTurn || !replyInput.trim()}
                  onClick={() => void sendProspectTurn(replyInput)}
                  aria-label="Send response"
                  className="bg-white text-[#050505] hover:bg-neutral-200"
                >
                  <Send className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        )}

        {stage === "summary" && (
          <div className="space-y-5">
            <div className="space-y-4 rounded-xl border border-[#222222] bg-[#050505] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MessageCircle className="h-4 w-4 text-white" />
                  <h3 className="text-sm font-semibold text-white">
                    WhatsApp Hot Deal Card · {agency} ({formatTimer(completedDuration)})
                  </h3>
                </div>
                {!dossierLoading && hotDeal && (
                  <span className="inline-flex items-center gap-1.5 rounded border border-[#222222] bg-[#0E0E10] px-2.5 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-white whitespace-nowrap">
                    <span className={cn("h-2 w-2 rounded-full", statusDotColor)} />
                    Lead Status: {hotDeal.interest}
                  </span>
                )}
              </div>

              {dossierLoading ? (
                <div className="flex items-center gap-2 py-6 text-xs text-[#A1A1AA]">
                  <Loader2 className="h-4 w-4 animate-spin text-white" />
                  <span>
                    Logging to prospects, demo_calls &amp; founder_waitlist and building Hot Deal
                    Card…
                  </span>
                </div>
              ) : hotDeal ? (
                <div className="grid gap-3 rounded-xl border border-[#222222] bg-[#0E0E10] p-4 text-xs">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]">
                        Principal &amp; Agency
                      </div>
                      <div className="mt-1 font-semibold text-white">
                        {visitor} ({agency})
                      </div>
                    </div>
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]">
                        Stated Volume
                      </div>
                      <div className="mt-1 font-medium text-white">
                        {hotDeal.statedVolume || statedVolume}
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-3 border-t border-[#222222] pt-3 sm:grid-cols-2">
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]">
                        Estimated Additional Monthly Revenue
                      </div>
                      <div className="mt-1 font-mono text-sm font-bold text-white tabular-nums">
                        {hotDeal.estimatedMonthlyRevenue || "$16,800/mo (~80 warm transfers)"}
                      </div>
                    </div>
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]">
                        Objection Handled
                      </div>
                      <div className="mt-1 font-medium text-white">{hotDeal.objection}</div>
                      <div className="mt-0.5 text-[#A1A1AA]">{hotDeal.resolution}</div>
                    </div>
                  </div>

                  <div className="border-t border-[#222222] pt-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]">
                      Admin Desk Whisper
                    </div>
                    <div className="mt-1 font-medium text-white">{hotDeal.whisper}</div>
                  </div>

                  {savedNotice && (
                    <div className="border-t border-[#222222] pt-2 font-mono text-[11px] text-[#A1A1AA]">
                      {savedNotice}
                    </div>
                  )}
                </div>
              ) : (
                <p className="rounded-xl border border-[#222222] bg-[#0E0E10] p-4 text-xs text-[#A1A1AA]">
                  {dossierError || "No hot deal card was generated for this call."}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-3 sm:flex-row">
              <Link
                to="/plans"
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-white px-5 py-3 text-center text-sm font-semibold text-[#050505] transition-colors hover:bg-neutral-200"
              >
                Activate $2,500 Enterprise Launch (10 Free Transfers + 14-Day Guarantee)
                <ArrowRight className="h-4 w-4 shrink-0" />
              </Link>
              <Button
                type="button"
                variant="outline"
                onClick={resetDemo}
                className="gap-1.5 border-[#222222] bg-[#050505] py-3 text-white hover:bg-[#161618]"
              >
                <RotateCcw className="h-4 w-4" />
                Start New Call
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Mid-Call $2,500 Enterprise Launch Instant Checkout Modal */}
      <Dialog open={checkoutModalOpen} onOpenChange={setCheckoutModalOpen}>
        <DialogContent className="max-w-lg border-[#222222] bg-[#0E0E10] text-white">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <CreditCard className="h-4 w-4 text-white" />
              $2,500 Enterprise Launch · Instant Checkout
            </DialogTitle>
            <DialogDescription className="text-[#A1A1AA]">
              Niko Enterprise — Invite-Only Partner Sandbox (Partner Code: NIKO2026) for{" "}
              {visitor || "Agency Principal"} at {agency || "your agency"}. Your live call remains
              active while completing checkout.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 text-xs">
            <div className="grid gap-3 rounded-xl border border-[#222222] bg-[#050505] p-4">
              <div className="flex justify-between">
                <span className="text-[#A1A1AA]">Principal / Agency</span>
                <span className="font-semibold text-white">
                  {visitor || "Agency Principal"} · {agency || "Agency"}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#A1A1AA]">Month-1 Enterprise Launch</span>
                <span className="text-right font-mono text-white">
                  10 Free Qualified Warm Transfers (&gt;20s talk time) · Full Beta Refund Guarantee
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#A1A1AA]">Dedicated Tenant SLA</span>
                <span className="text-right font-mono text-white">
                  24h provisioning (typically under 1 hour) · Instant email activation
                </span>
              </div>
              <label className="block space-y-1 text-[#A1A1AA]">
                <span>Receipt &amp; Welcome Login Email</span>
                <Input
                  type="email"
                  value={visitorEmail}
                  onChange={(e) => setVisitorEmail(e.target.value)}
                  placeholder="principal@youragency.com"
                  className="border-[#222222] bg-[#0E0E10] text-white"
                />
              </label>
            </div>

            <ul className="space-y-1.5 text-[#A1A1AA]">
              {[
                "A single closed U.S. Term Life, Final Expense, or IUL policy pays $1,200–$3,500+ in commission—closing just 1 policy pays back the $2,500 setup plus 10 free qualified transfers (>20s closer talk time).",
                "Written Beta Performance Guarantee: if we don't deliver all 10 qualified transfers as promised, you get a full refund guarantee.",
                "Dedicated isolated enterprise tenant node provisioned & approved within 24 hours (typically under 1 hour) after $2,500 Enterprise Launch settlement, with an instant email notification the exact second it goes live.",
              ].map((item) => (
                <li key={item} className="flex items-center gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#10B981]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>

            <ByoSipTrunkGate
              defaultAgencyName={agency}
              defaultContactName={visitor}
              defaultEmail={visitorEmail}
              defaultPhone={phoneNumber}
              defaultLines={validLines ?? 100}
              persistSipOnServer={false}
              compact
              renderCheckoutAction={({ sipVerified }) => (
                <div className="flex flex-col gap-2">
                  {sipVerified ? (
                    <Link
                      to="/auth"
                      search={{ mode: "signup", redirect: "/plans", tier: undefined }}
                      onClick={() => setCheckoutModalOpen(false)}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-center text-xs font-semibold text-[#050505] hover:bg-neutral-200"
                    >
                      Secure your workspace to continue to $2,500 checkout
                      <ArrowRight className="h-4 w-4 shrink-0" />
                    </Link>
                  ) : (
                    <p className="rounded-lg border border-[#27272A] bg-[#0E0E10] px-3 py-2 text-center text-[11px] text-[#A1A1AA]">
                      Verify your active SIP Trunk above to unlock $2,500 Enterprise Launch
                      checkout.
                    </p>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    className="border-[#222222] bg-[#050505] text-white hover:bg-[#161618]"
                    onClick={() => setCheckoutModalOpen(false)}
                  >
                    Keep Speaking Live With Niko
                  </Button>
                </div>
              )}
            />
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
