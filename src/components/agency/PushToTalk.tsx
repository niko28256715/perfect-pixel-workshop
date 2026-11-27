import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Loader2, Mic, Send, Square, Volume2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { invokeNikoBrain, speakNikoReply } from "@/lib/niko-brain-client";
import { stopSpeaking } from "@/lib/voices";
import {
  appendNikoChatMessage,
  readNikoChannelTurns,
  type NikoChatChannel,
} from "@/lib/chat-history";

type Turn = { role: "user" | "assistant"; content: string };

type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
};

function createRecognition(): Recognition | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as Record<string, new () => Recognition>;
  const Ctor = w["SpeechRecognition"] ?? w["webkitSpeechRecognition"];
  return Ctor ? new Ctor() : null;
}

/** Unified agency voice interaction widget: captures browser mic, animates real-time SVG waveform, plays back neural voice. */
export function PushToTalk({
  agentName,
  agencyName,
  stats = "",
  onRespond,
  voiceMode = "client_copilot",
  tenantId,
  displayName,
  inputPlaceholder,
}: {
  agentName: string;
  agencyName: string;
  stats?: string;
  niche?: string;
  linesCount?: number;
  onRespond?: (transcript: string) => Promise<string>;
  voiceMode?: "client_copilot" | "growth_analyst" | "growth_director";
  tenantId?: string;
  displayName?: string;
  inputPlaceholder?: string;
}) {
  const channel: NikoChatChannel =
    voiceMode === "client_copilot" && tenantId
      ? `client_copilot_${tenantId}`
      : voiceMode === "client_copilot"
        ? "client_copilot_unknown"
        : "growth_subagent";
  const [state, setState] = useState<"idle" | "listening" | "speaking" | "alert">("idle");
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<Turn[]>([]);
  const [lastHeard, setLastHeard] = useState("");
  const [typedQuery, setTypedQuery] = useState("");
  const [waveBars, setWaveBars] = useState<number[]>(() => Array(20).fill(0.16));

  const recRef = useRef<Recognition | null>(null);
  const committedBufferRef = useRef("");
  const currentSegmentRef = useRef("");
  const manualStopRef = useRef(false);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const transcriptScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      setHistory(readNikoChannelTurns(channel));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load saved chat history.");
    }
  }, [channel]);

  const stopMicCapture = useCallback(() => {
    if (rafRef.current !== null && typeof cancelAnimationFrame !== "undefined") {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (micStreamRef.current) {
      for (const t of micStreamRef.current.getTracks()) t.stop();
      micStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
  }, []);

  const stopPlayback = useCallback(() => {
    stopSpeaking();
  }, []);

  useEffect(() => {
    return () => {
      manualStopRef.current = true;
      recRef.current?.stop();
      stopMicCapture();
      stopPlayback();
    };
  }, [stopMicCapture, stopPlayback]);

  useEffect(() => {
    if (transcriptScrollRef.current) {
      transcriptScrollRef.current.scrollTop = transcriptScrollRef.current.scrollHeight;
    }
  }, [history, lastHeard, state]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (state !== "listening" && state !== "speaking") {
      setWaveBars(Array(20).fill(0.16));
      return;
    }

    let phase = 0;
    const freqBuffer = analyserRef.current
      ? new Uint8Array(analyserRef.current.frequencyBinCount)
      : null;

    const animate = () => {
      phase += 0.16;
      const analyser = analyserRef.current;
      if (state === "listening" && analyser && freqBuffer) {
        analyser.getByteFrequencyData(freqBuffer);
        setWaveBars(
          Array.from({ length: 20 }, (_, idx) => {
            const val = (freqBuffer[idx % freqBuffer.length] ?? 0) / 255;
            return Math.max(0.16, Math.min(1, val * 1.15));
          }),
        );
      } else {
        setWaveBars(
          Array.from({ length: 20 }, (_, idx) =>
            Math.max(0.18, Math.min(0.95, 0.35 + Math.abs(Math.sin(phase + idx * 0.45)) * 0.55)),
          ),
        );
      }
      rafRef.current = requestAnimationFrame(animate);
    };
    rafRef.current = requestAnimationFrame(animate);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [state]);

  const playReply = (reply: string) => {
    stopPlayback();
    setState("speaking");
    speakNikoReply(reply, voiceMode, () => setState("idle"));
  };

  const ask = async (question: string) => {
    const trimmed = question.trim();
    if (!trimmed) return;
    const nextHistory: Turn[] = [...history, { role: "user" as const, content: trimmed }].slice(
      -20,
    );
    setHistory(nextHistory);
    try {
      appendNikoChatMessage(channel, "user", trimmed);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save this chat message.");
    }
    setLastHeard("");
    setBusy(true);
    setState("alert");
    let deadline: ReturnType<typeof setTimeout> | undefined;
    try {
      const replyPromise = onRespond
        ? await onRespond(trimmed)
        : invokeNikoBrain({
            mode: voiceMode,
            context: `Agency: ${agencyName}. Agent name: ${agentName}. ${stats}`,
            messages: nextHistory,
          }).then((result) => result.reply);
      const reply = await Promise.race([
        Promise.resolve(replyPromise),
        new Promise<never>((_, reject) => {
          deadline = setTimeout(
            () =>
              reject(
                new Error(
                  "The reply is taking too long. Your message is preserved; please retry when available.",
                ),
              ),
            35000,
          );
        }),
      ]);
      setHistory((h) => [...h, { role: "assistant" as const, content: reply }]);
      try {
        appendNikoChatMessage(channel, "assistant", reply);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not save the assistant reply.");
      }
      playReply(reply);
    } catch (e) {
      const statusReply = `${agentName} status: ${
        e instanceof Error ? e.message : "The request could not be completed."
      }`;
      setHistory((h) => [...h, { role: "assistant", content: statusReply }]);
      try {
        appendNikoChatMessage(channel, "assistant", statusReply);
      } catch (historyError) {
        toast.error(
          historyError instanceof Error
            ? historyError.message
            : "Could not save the request status reply.",
        );
      }
      setState("idle");
      setTypedQuery(trimmed);
      toast.error(e instanceof Error ? e.message : `${agentName} couldn't answer right now.`);
    } finally {
      if (deadline) clearTimeout(deadline);
      setBusy(false);
    }
  };

  const bindAndStartRecognition = (rec: Recognition) => {
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.continuous = true;
    currentSegmentRef.current = "";
    rec.onresult = (event) => {
      const seg = Array.from(event.results)
        .map((r) => r[0]?.transcript ?? "")
        .join(" ")
        .trim();
      currentSegmentRef.current = seg;
      const combined = [committedBufferRef.current, seg].filter(Boolean).join(" ").trim();
      setLastHeard(combined);
    };
    rec.onerror = (event) => {
      if (event.error !== "aborted" && event.error !== "no-speech") {
        manualStopRef.current = true;
        toast.error(
          event.error === "not-allowed" ? "Please allow microphone access." : "Mic error.",
        );
      }
    };
    rec.onend = () => {
      if (currentSegmentRef.current.trim()) {
        committedBufferRef.current = [committedBufferRef.current, currentSegmentRef.current]
          .filter(Boolean)
          .join(" ")
          .trim();
        currentSegmentRef.current = "";
      }

      if (!manualStopRef.current) {
        // Browser paused silently mid-sentence; keep continuous capture alive until explicit Stop & Send.
        const restartRec = createRecognition();
        if (restartRec) {
          recRef.current = restartRec;
          bindAndStartRecognition(restartRec);
          try {
            restartRec.start();
            return;
          } catch {
            // fall through to submit if restart unavailable
          }
        }
      }

      recRef.current = null;
      stopMicCapture();
      const said = [committedBufferRef.current, currentSegmentRef.current]
        .filter(Boolean)
        .join(" ")
        .trim();
      committedBufferRef.current = "";
      currentSegmentRef.current = "";
      if (said) void ask(said);
      else setState("idle");
    };
    rec.start();
  };

  const startListening = async () => {
    if (busy || state === "listening") return;
    stopPlayback();

    if (typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        micStreamRef.current = stream;
        const AudioCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtor) {
          const ctx = new AudioCtor();
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          src.connect(analyser);
          audioCtxRef.current = ctx;
          analyserRef.current = analyser;
        }
      } catch {
        // Proceed cleanly to SpeechRecognition / text input if mic permission denied
      }
    }

    const rec = createRecognition();
    if (!rec) {
      stopMicCapture();
      toast.error("Browser speech recognition unavailable. Use the text prompt below to test.");
      return;
    }
    manualStopRef.current = false;
    committedBufferRef.current = "";
    currentSegmentRef.current = "";
    recRef.current = rec;
    setLastHeard("");
    setState("listening");
    bindAndStartRecognition(rec);
  };

  const stopListening = () => {
    manualStopRef.current = true;
    const rec = recRef.current;
    const buffered = [committedBufferRef.current, currentSegmentRef.current]
      .filter(Boolean)
      .join(" ")
      .trim();
    if (rec && typeof rec.stop === "function") {
      try {
        rec.stop();
      } catch {
        recRef.current = null;
        stopMicCapture();
        committedBufferRef.current = "";
        currentSegmentRef.current = "";
        if (buffered) void ask(buffered);
        else setState("idle");
      }
    } else {
      recRef.current = null;
      stopMicCapture();
      committedBufferRef.current = "";
      currentSegmentRef.current = "";
      if (buffered) void ask(buffered);
      else setState("idle");
    }
  };

  const toggleListening = () => {
    if (state === "listening") stopListening();
    else void startListening();
  };

  const handleSubmitText = (event: FormEvent) => {
    event.preventDefault();
    if (!typedQuery.trim() || busy) return;
    const text = typedQuery.trim();
    setTypedQuery("");
    void ask(text);
  };

  const sendTargetLabel = displayName?.trim() || agentName?.trim() || "Niko";
  const label =
    state === "listening"
      ? `Stop & Send to ${sendTargetLabel}`
      : busy
        ? `${sendTargetLabel} is thinking…`
        : "Start Speaking";

  return (
    <div className="flex w-full flex-col items-stretch gap-3">
      {/* Real-time Audio Waveform */}
      <svg
        viewBox="0 0 200 32"
        aria-label="Live studio audio waveform"
        className="h-8 w-full rounded-lg border border-[#222222] bg-[#050505] px-2 py-1"
      >
        {waveBars.map((level, idx) => {
          const h = Math.max(4, Math.round(level * 24));
          const y = (32 - h) / 2;
          return (
            <rect
              key={idx}
              x={idx * 10 + 2}
              y={y}
              width="6"
              height={h}
              rx="3"
              fill={
                state === "speaking" ? "#FFFFFF" : state === "listening" ? "#10B981" : "#A1A1AA"
              }
              fillOpacity={state === "idle" ? 0.35 : 0.9}
            />
          );
        })}
      </svg>

      <div className="flex w-full items-center gap-2">
        <button
          type="button"
          aria-label={
            state === "listening"
              ? `Stop & Send to ${sendTargetLabel}`
              : `Start Speaking · Push-to-Talk ${sendTargetLabel}`
          }
          onClick={toggleListening}
          disabled={busy}
          className={`flex h-10 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
            state === "listening"
              ? "border border-[#222222] bg-[#161618] text-white"
              : "bg-white text-[#050505] hover:bg-neutral-200"
          } disabled:opacity-60`}
        >
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : state === "listening" ? (
            <Square className="h-4 w-4 fill-current text-[#10B981]" />
          ) : state === "speaking" ? (
            <Volume2 className="h-4 w-4" />
          ) : (
            <Mic className="h-4 w-4" />
          )}
          <span className="truncate">{label}</span>
        </button>
        {state === "speaking" && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              stopPlayback();
              setState("idle");
            }}
            className="h-10 shrink-0 border-[#222222] bg-[#050505] text-white hover:bg-[#161618] whitespace-nowrap"
          >
            Mute / Stop Audio
          </Button>
        )}
      </div>

      <form onSubmit={handleSubmitText} className="flex w-full gap-2">
        <Input
          value={typedQuery}
          onChange={(e) => setTypedQuery(e.target.value)}
          placeholder={
            inputPlaceholder ?? `Test ${sendTargetLabel} with a policyholder objection…`
          }
          disabled={busy}
          className="h-10 border-[#222222] bg-[#050505] px-3 text-xs text-white placeholder:text-neutral-600"
        />
        <Button
          type="submit"
          size="sm"
          disabled={busy || !typedQuery.trim()}
          className="h-10 bg-white px-3 text-[#050505] hover:bg-neutral-200"
        >
          <Send className="h-3.5 w-3.5" />
        </Button>
      </form>

      {(history.length > 0 || lastHeard || state === "listening") && (
        <div
          ref={transcriptScrollRef}
          aria-label="Agent Voice Transcript"
          className="max-h-52 w-full space-y-2 overflow-y-auto rounded-xl border border-[#222222] bg-[#050505] p-3 text-left text-xs"
        >
          {history.map((turn, idx) => (
            <p
              key={idx}
              className={
                turn.role === "user"
                  ? "text-[#A1A1AA] leading-relaxed"
                  : "text-white leading-relaxed"
              }
            >
              <span className="font-semibold text-white">
                {turn.role === "user" ? "You:" : `${sendTargetLabel}:`}
              </span>{" "}
              {turn.content}
            </p>
          ))}
          {state === "listening" && (
            <p className="text-[#A1A1AA] italic leading-relaxed">
              <span className="inline-flex items-center gap-1.5 font-semibold not-italic text-white">
                <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                Listening (live):
              </span>{" "}
              {lastHeard || "Speak naturally — pause anytime, click Stop & Send when done."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
