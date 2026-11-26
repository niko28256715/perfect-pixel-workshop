import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Section } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { voiceScript } from "@/lib/brain.functions";
import type { VoiceId } from "@/lib/cadence";
import { detectOptOut } from "@/lib/compliance";
import { getApprovedCounterPlays } from "@/lib/objections";
import {
  analyzeUtterance,
  analyzeUtteranceLocally,
  routePersonaForMood,
  type UtteranceAnalysis,
} from "@/lib/sentiment.functions";
import { useStore } from "@/lib/store";
import { getRandomOpener, speak, stopSpeaking, VOICES } from "@/lib/voices";

type Turn = { role: "user" | "assistant"; content: string };
type Recog = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  onresult:
    | ((e: {
        resultIndex: number;
        results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
      }) => void)
    | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};

const OBJECTION_PRESETS = [
  {
    label: "Win-Back / Re-activate",
    text: "My final expense policy lapsed last year. Why should I start again?",
  },
  {
    label: "Re-subscription Voucher",
    text: "Can I get that $50 returning member credit to lock in my old grandfathered rate?",
  },
  {
    label: "Happy with carrier",
    text: "I'm already happy with my current carrier, everything is set up.",
  },
  {
    label: "Just email me",
    text: "Just send me an email or mail me a quote, I'm at work right now.",
  },
  {
    label: "Rates too high",
    text: "Insurance is way too high everywhere, I can't afford anything extra.",
  },
  {
    label: "How'd you get my number?",
    text: "How did you get my phone number? Who is this again?",
  },
  {
    label: "Already have work coverage",
    text: "I already have life insurance through my job, I think that covers it.",
  },
  {
    label: "Too young / healthy",
    text: "I'm healthy and young, I don't really need life insurance right now.",
  },
];

/**
 * Unified Voice Studio:
 * Mode A: Live Interactive Roleplay (Mic on, live STT, real-time barge-in, brainChat, opt-out)
 * Mode B: Quick Scenario Rehearsal (Objection presets + custom prompt, persona speech synthesis)
 */
export function RoleplayDesk() {
  const knowledge = useStore((s) => s.knowledge);
  const calls = useStore((s) => s.calls);

  const [activeTab, setActiveTab] = useState<"live" | "rehearsal">("live");
  const [voice, setVoice] = useState<VoiceId>("james");
  const [currentOpener, setCurrentOpener] = useState(VOICES.james.openers[0] ?? "");

  // Mode A: Live Interactive Roleplay state
  const [turns, setTurns] = useState<Turn[]>([]);
  const [live, setLive] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [interim, setInterim] = useState("");
  const [bargeIns, setBargeIns] = useState(0);
  const [dncTriggered, setDncTriggered] = useState(false);
  const [sentiment, setSentiment] = useState<UtteranceAnalysis | null>(null);
  const recRef = useRef<Recog | null>(null);
  const liveRef = useRef(false);
  const speakingRef = useRef(false);
  const turnsRef = useRef<Turn[]>([]);
  const lastOpenerRef = useRef<Record<VoiceId, string>>({
    james: VOICES.james.openers[0] ?? "",
    sophia: VOICES.sophia.openers[0] ?? "",
    ava: VOICES.ava.openers[0] ?? "",
    marcus: VOICES.marcus.openers[0] ?? "",
    elena: VOICES.elena.openers[0] ?? "",
  });
  const silenceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const lastDispatchedTextRef = useRef<string>("");
  const [supported, setSupported] = useState(true);

  // Mode B: Quick Scenario Rehearsal state
  const [rehearsalPrompt, setRehearsalPrompt] = useState(
    "Customer says: 'I'm currently happy with Northwestern Mutual, they've handled my whole life policy for years.'",
  );
  const [rehearsalResponse, setRehearsalResponse] = useState("");
  const [rehearsalBusy, setRehearsalBusy] = useState(false);

  useEffect(() => {
    const w = window as unknown as {
      SpeechRecognition?: unknown;
      webkitSpeechRecognition?: unknown;
    };
    setSupported(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition));
    return () => {
      liveRef.current = false;
      recRef.current?.stop();
      stopSpeaking();
    };
  }, []);

  const handleSelectPersona = (id: VoiceId) => {
    if (live) {
      toast.warning("End the active call before switching voice persona.");
      return;
    }
    setVoice(id);
    const newOpener = getRandomOpener(id, lastOpenerRef.current[id]);
    lastOpenerRef.current[id] = newOpener;
    setCurrentOpener(newOpener);
  };

  const handleCycleOpener = () => {
    const newOpener = getRandomOpener(voice, currentOpener);
    lastOpenerRef.current[voice] = newOpener;
    setCurrentOpener(newOpener);
    toast.info(`Rotated opener for ${VOICES[voice].name}`);
  };

  const handleTestOpener = () => {
    stopSpeaking();
    speak(voice, currentOpener);
  };

  const setSpeak = (v: boolean) => {
    speakingRef.current = v;
    setSpeaking(v);
  };

  const aiSay = (text: string) => {
    setSpeak(true);
    speak(voice, text, () => setSpeak(false));
  };

  // Live Roleplay response generation
  const respond = async (userText: string) => {
    const next = [...turnsRef.current, { role: "user" as const, content: userText }];
    turnsRef.current = next;
    setTurns(next);

    if (detectOptOut(`Customer: ${userText}`)) {
      stopSpeaking();
      setSpeak(false);
      liveRef.current = false;
      recRef.current?.stop();
      setLive(false);
      setInterim("");
      setDncTriggered(true);
      toast.error("DNC opt-out detected. Roleplay stopped; no outbound call was placed.");
      return;
    }

    // Fast synchronous local sentiment analysis (0ms network latency)
    const analysis = analyzeUtteranceLocally(userText);
    setSentiment(analysis);

    setThinking(true);
    try {
      const v = VOICES[voice]; // Maintain locked user persona throughout the call
      const recentConversation = next
        .slice(-6)
        .map((turn) => `${turn.role === "user" ? "Customer" : v.name}: ${turn.content}`)
        .join("\n")
        .slice(-420);
      const response = await voiceScript({
        data: {
          voice,
          knowledge,
          approvedCounterPlays: getApprovedCounterPlays(calls, knowledge),
          prompt:
            `Live roleplay as ${v.name} (${v.role}). Respond naturally to the latest customer turn using this recent conversation:\n${recentConversation}`.slice(
              0,
              500,
            ),
        },
      });
      const text = response.text.trim() || "Sorry, could you say that again?";
      const done = [...next, { role: "assistant" as const, content: text }];
      turnsRef.current = done;
      setTurns(done);
      if (liveRef.current) aiSay(text);
    } catch {
      toast.error(
        "The AI could not reply. Check the server-side Lovable AI Gateway configuration.",
      );
    } finally {
      setThinking(false);
    }
  };

  // Start Live Interactive Call
  const startLiveCall = () => {
    const w = window as unknown as {
      SpeechRecognition?: new () => Recog;
      webkitSpeechRecognition?: new () => Recog;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return;

    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-US";

    const flushUtterance = (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || trimmed === lastDispatchedTextRef.current) return;
      lastDispatchedTextRef.current = trimmed;
      if (silenceTimerRef.current) {
        clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }
      setInterim("");
      void respond(trimmed);
    };

    rec.onresult = (e) => {
      let finalText = "";
      let partial = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (!res?.[0]) continue;
        if (res.isFinal) finalText += res[0].transcript;
        else partial += res[0].transcript;
      }

      // Instant barge-in: the millisecond the prospect speaks, duck/kill agent speech
      if ((partial.trim() || finalText.trim()) && speakingRef.current) {
        stopSpeaking();
        setSpeak(false);
        setBargeIns((n) => n + 1);
      }

      setInterim(partial);

      if (silenceTimerRef.current) {
        clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }

      if (finalText.trim()) {
        flushUtterance(finalText);
      } else if (partial.trim().length > 3) {
        // Fast 380ms interim silence detection for sub-second turn-taking
        silenceTimerRef.current = setTimeout(() => {
          flushUtterance(partial);
        }, 380);
      }
    };

    rec.onerror = (e) => {
      if (e.error === "not-allowed") {
        toast.error("Microphone access was blocked. Allow microphone access in your browser.");
        liveRef.current = false;
        setLive(false);
      }
    };

    rec.onend = () => {
      if (liveRef.current) rec.start(); // keep listening
    };

    recRef.current = rec;
    liveRef.current = true;
    setLive(true);
    setDncTriggered(false);
    lastDispatchedTextRef.current = "";
    turnsRef.current = [];
    setTurns([]);
    setBargeIns(0);
    setSentiment(null);
    rec.start();

    // Opening line
    const opener = currentOpener;
    turnsRef.current = [{ role: "assistant", content: opener }];
    setTurns(turnsRef.current);
    aiSay(opener);
  };

  // End Live Call
  const endLiveCall = () => {
    liveRef.current = false;
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    recRef.current?.stop();
    stopSpeaking();
    setSpeak(false);
    setLive(false);
    setInterim("");
    lastDispatchedTextRef.current = "";
  };

  // Mode B: Quick Scenario Rehearsal
  const handleRehearse = async () => {
    if (!rehearsalPrompt.trim()) return;
    setRehearsalBusy(true);
    stopSpeaking();

    try {
      const res = await voiceScript({
        data: {
          voice,
          knowledge,
          approvedCounterPlays: getApprovedCounterPlays(calls, knowledge),
          prompt: rehearsalPrompt,
        },
      });

      setRehearsalResponse(res.text);
      speak(voice, res.text);
    } catch (e) {
      toast.error((e as Error).message || "Failed to generate rehearsal response");
    } finally {
      setRehearsalBusy(false);
    }
  };

  return (
    <Section
      title="Voice Studio & Live Roleplay Desk"
      desc="Unified high-fidelity voice lab: interact live over microphone with barge-in interruption or quickly rehearse tough objection responses."
    >
      <div className="space-y-5">
        {/* Persona Selector Bar */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Active Voice Persona & Acoustic Delivery
            </span>
            <span className="text-[11px] font-mono text-muted-foreground">
              Rate: {VOICES[voice].rate}x · Pitch: {VOICES[voice].pitch} · Neural Natural
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {(Object.keys(VOICES) as VoiceId[]).map((id) => {
              const info = VOICES[id];
              const isSelected = voice === id;
              return (
                <button
                  key={id}
                  type="button"
                  disabled={live}
                  onClick={() => handleSelectPersona(id)}
                  className={`relative flex flex-col justify-between rounded-xl border p-3.5 text-left transition-all ${
                    isSelected
                      ? "border-primary bg-primary/5 shadow-sm ring-1 ring-primary"
                      : "hover:border-foreground/30 hover:bg-muted/50"
                  } ${live ? "opacity-60 cursor-not-allowed" : "cursor-pointer"}`}
                >
                  <div className="flex items-center justify-between">
                    <p className="font-semibold text-sm text-foreground">{info.name}</p>
                    <span className="rounded border border-[#222222] bg-[#050505] px-1.5 py-0.5 text-[10px] font-medium capitalize text-[#A1A1AA]">
                      {id === "james" ? "Auditor" : id === "sophia" ? "Advisor" : "Closer"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground line-clamp-2">{info.role}</p>
                  <div className="mt-3 flex items-center justify-between pt-2 border-t border-border/50 text-[11px] text-muted-foreground">
                    <span>{info.gender === "male" ? "Male Natural" : "Female Natural"}</span>
                    <span className="font-mono text-[10px]">{info.rate}x rate</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Dynamic Opener Bar */}
        <div className="rounded-lg border bg-card p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[#10B981]" />
              <span className="text-xs font-semibold text-foreground">
                Current {VOICES[voice].name} Opening Hook
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={handleTestOpener}
              >
                Play Opener
              </Button>
              <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={handleCycleOpener}>
                Cycle Opener
              </Button>
            </div>
          </div>
          <p className="text-xs text-muted-foreground italic leading-relaxed bg-muted/40 p-2.5 rounded-md border">
            "{currentOpener}"
          </p>
        </div>

        {/* Mode Tabs */}
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "live" | "rehearsal")}>
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="live">
              Mode A: Live Interactive Roleplay (Mic + Barge-In)
            </TabsTrigger>
            <TabsTrigger value="rehearsal">
              Mode B: Quick Scenario & Objection Rehearsal
            </TabsTrigger>
          </TabsList>

          {/* Mode A: Live Roleplay */}
          <TabsContent value="live" className="space-y-4 pt-3">
            {!supported ? (
              <p className="text-sm text-destructive">
                Your browser does not support Web Speech Recognition. Please use Chrome, Edge, or
                Safari to roleplay with your microphone.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/20 p-3">
                  <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                    {dncTriggered && (
                      <span
                        role="status"
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#222222] bg-[#0E0E10] px-2.5 py-1 font-semibold text-[#EF4444]"
                      >
                        <span className="size-1.5 rounded-full bg-[#EF4444]" />
                        DNC OPT-OUT
                      </span>
                    )}
                    <span>
                      Live Status:{" "}
                      <strong className="text-foreground">
                        {!live
                          ? "Idle (Ready to call)"
                          : speaking
                            ? `${VOICES[voice].name} is speaking…`
                            : thinking
                              ? "AI synthesizing reply…"
                              : "Listening to you (Speak anytime)"}
                      </strong>
                    </span>
                    <span>
                      Barge-ins handled: <strong className="text-foreground">{bargeIns}</strong>
                    </span>
                    <span>
                      Turn count: <strong className="text-foreground">{turns.length}</strong>
                    </span>
                    {sentiment && (
                      <span aria-live="polite">
                        Mood:{" "}
                        <strong className="text-foreground">
                          {sentiment.frustration} frustration
                        </strong>
                        {" · "}
                        Intent:{" "}
                        <strong className="text-foreground">{sentiment.buyingIntent}</strong>
                        {" · "}
                        Score: <strong className="text-foreground">{sentiment.confidence}%</strong>
                        <span className="ml-1 text-[10px]">({sentiment.source})</span>
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {live ? (
                      <Button size="sm" variant="destructive" onClick={endLiveCall}>
                        End Roleplay Call
                      </Button>
                    ) : (
                      <Button size="sm" onClick={startLiveCall}>
                        Start Roleplay Call
                      </Button>
                    )}
                  </div>
                </div>

                <div className="max-h-80 space-y-2.5 overflow-y-auto rounded-lg border bg-muted/30 p-4 text-sm">
                  {turns.length === 0 && (
                    <div className="space-y-1 text-xs text-muted-foreground py-6 text-center">
                      <p className="font-semibold text-foreground">Microphone Ready</p>
                      <p>
                        Click "Start Roleplay Call" to dial in. Talk over the agent at any point to
                        test real-time barge-in interruption.
                      </p>
                      <p className="pt-2 text-[11px] text-muted-foreground">
                        Test objections like: "I'm already happy with my carrier" or "Take me off
                        your list".
                      </p>
                    </div>
                  )}

                  {turns.map((t, i) => (
                    <div key={i} className={t.role === "user" ? "text-right" : ""}>
                      <span
                        className={`inline-block max-w-[85%] rounded-lg px-3.5 py-2 text-xs leading-relaxed shadow-sm ${
                          t.role === "user"
                            ? "bg-primary text-primary-foreground text-left"
                            : "bg-card border text-foreground"
                        }`}
                      >
                        <span className="block text-[10px] font-semibold uppercase tracking-wider opacity-70 mb-0.5">
                          {t.role === "user" ? "You (Prospect)" : VOICES[voice].name}
                        </span>
                        {t.content}
                      </span>
                    </div>
                  ))}
                  {interim && (
                    <p className="text-right italic text-xs text-muted-foreground">{interim}…</p>
                  )}
                </div>
              </div>
            )}
          </TabsContent>

          {/* Mode B: Quick Scenario Rehearsal */}
          <TabsContent value="rehearsal" className="space-y-4 pt-3">
            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
                  Click a Quick Objection Preset:
                </label>
                <div className="flex flex-wrap gap-2">
                  {OBJECTION_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => setRehearsalPrompt(`Customer says: "${p.text}"`)}
                      className="rounded-md border bg-card px-2.5 py-1 text-xs text-foreground transition-colors hover:bg-secondary hover:border-primary/50"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
                  Custom Scenario or Prospect Objection:
                </label>
                <Textarea
                  rows={2}
                  className="text-xs"
                  placeholder="e.g. Customer says: 'I already have a whole life policy with Northwestern Mutual.'"
                  value={rehearsalPrompt}
                  onChange={(e) => setRehearsalPrompt(e.target.value)}
                />
              </div>

              <div className="flex items-center gap-2">
                <Button onClick={handleRehearse} disabled={rehearsalBusy}>
                  {rehearsalBusy ? "Synthesizing…" : `Rehearse as ${VOICES[voice].name}`}
                </Button>
                {rehearsalResponse && (
                  <Button variant="outline" onClick={() => speak(voice, rehearsalResponse)}>
                    Replay
                  </Button>
                )}
                <Button variant="ghost" onClick={stopSpeaking}>
                  Stop Audio
                </Button>
              </div>

              {rehearsalResponse && (
                <div className="rounded-lg border bg-muted/40 p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-foreground">
                      {VOICES[voice].name}'s Humanized Spoken Response:
                    </span>
                    <span className="text-[10px] text-muted-foreground font-mono">
                      {rehearsalResponse.split(/\s+/).length} words · Spoken pace
                    </span>
                  </div>
                  <p className="text-xs italic leading-relaxed text-foreground">
                    "{rehearsalResponse}"
                  </p>
                </div>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </Section>
  );
}
