import type { VoiceId } from "./cadence";
import { getAdminSecret } from "./admin-secrets-vault";
import { getState } from "./store";
import { generateNeuralVoice } from "./tts.functions";

declare global {
  interface Window {
    _activeUtterances?: Set<SpeechSynthesisUtterance>;
  }
}

// Module-level anchor preventing Chrome/Safari from garbage-collecting utterances mid-speech
if (typeof window !== "undefined") {
  if (!window._activeUtterances) {
    window._activeUtterances = new Set<SpeechSynthesisUtterance>();
  }
  if (window.speechSynthesis) {
    window.speechSynthesis.getVoices();
    window.speechSynthesis.onvoiceschanged = () => {
      window.speechSynthesis.getVoices();
    };
    const unlockAudio = () => {
      window.speechSynthesis.getVoices();
      if (window.speechSynthesis.paused) window.speechSynthesis.resume();
    };
    window.addEventListener("pointerdown", unlockAudio, { once: true });
    window.addEventListener("keydown", unlockAudio, { once: true });
  }
}

export interface VoiceConfig {
  name: string;
  role: string;
  gender: "male" | "female";
  pitch: number;
  rate: number;
  openers: string[];
}

export interface AgencyWinbackOpenerParams {
  prospectName?: string;
  agentName?: string;
  agencyName?: string;
  policyType?: string;
}

function isAdminMasterVoiceRoute(): boolean {
  if (typeof window === "undefined") return false;
  return window.location.pathname.replace(/\/+$/, "") === "/admin";
}

export type SubAgentPersonalityId = "ava" | "james" | "sophia" | "marcus" | "elena";

export type SpeechVoiceId =
  | VoiceId
  | "hermes"
  | "growth_director"
  | "assistant"
  | "athena"
  | "niko"
  | "jarvis"
  | "closer"
  | "prospect"
  | "marcus"
  | "elena";
export type NikoVoiceProfile =
  | "admin_master"
  | "admin_hermes"
  | "growth_director"
  | "growth_analyst"
  | "landing_closer"
  | "desk_copilot"
  | "client_copilot"
  | "demo_roleplay"
  | "prospect"
  | SubAgentPersonalityId;

export const VOICES: Record<VoiceId, VoiceConfig> = {
  ava: {
    name: "Ava",
    role: "High-Energy Senior Closer · Warm Inflection · Term & Mortgage Protection",
    gender: "female",
    pitch: 1.08,
    rate: 1.03,
    openers: [getAgencyWinbackOpener({ agentName: "Ava" })],
  },
  james: {
    name: "James",
    role: "Senior Underwriting Closer · Warm Authority · Universal Life & Policy Audit",
    gender: "male",
    pitch: 0.94,
    rate: 1.0,
    openers: [getAgencyWinbackOpener({ agentName: "James" })],
  },
  sophia: {
    name: "Sophia",
    role: "Strategic Senior Closer · Empathetic Legacy Consultant · Whole Life & Burial",
    gender: "female",
    pitch: 1.02,
    rate: 0.98,
    openers: [getAgencyWinbackOpener({ agentName: "Sophia" })],
  },
  marcus: {
    name: "Marcus",
    role: "Senior Advisor Closer · Confident, Warm & Institutional",
    gender: "male",
    pitch: 0.89,
    rate: 1.02,
    openers: [getAgencyWinbackOpener({ agentName: "Marcus" })],
  },
  elena: {
    name: "Elena",
    role: "Empathetic Senior Closer · Warm, Persuasive & Reassuring",
    gender: "female",
    pitch: 1.05,
    rate: 0.99,
    openers: [getAgencyWinbackOpener({ agentName: "Elena" })],
  },
};

export const STUDIO_VOICES: Record<SubAgentPersonalityId, VoiceConfig> = {
  ava: VOICES.ava,
  james: VOICES.james,
  sophia: VOICES.sophia,
  marcus: VOICES.marcus,
  elena: VOICES.elena,
};

export const NIKO_VOICE: VoiceConfig = {
  name: "Niko Master Baritone",
  role: "Autonomous Operations Director · Composed Executive Cadence",
  gender: "male",
  pitch: 0.8,
  rate: 0.94,
  openers: [
    "Niko online. Operations primed and all caller lines active. Ready for your directive.",
    "Good morning, Niko here. Trunks and compliance firewalls nominal. Ready to deploy directives.",
    "Executive briefing active. Outbound pool secure with zero compliance flags. What is our target?",
  ],
};

export const BRAIN_VOICE: VoiceConfig = NIKO_VOICE;
export const HERMES_VOICE: VoiceConfig = {
  name: "Hermes Executive Analyst",
  role: "Commanding neutral operations baritone",
  gender: "male",
  pitch: 0.82,
  rate: 0.94,
  openers: ["Hermes Executive Analyst online. Operations status ready."],
};
export const ATHENA_VOICE: VoiceConfig = {
  name: "Athena Advisor",
  role: "Crisp analytical advisor",
  gender: "female",
  pitch: 1.08,
  rate: 1.02,
  openers: ["Athena Advisor online. I’m ready to review the available workspace data."],
};
export const DESK_VOICES = {
  hermes: HERMES_VOICE,
  athena: ATHENA_VOICE,
  niko: NIKO_VOICE,
} as const;
export type DeskVoiceId = keyof typeof DESK_VOICES;

export const CLOSER_VOICE: VoiceConfig = {
  name: "Niko Closer Voice",
  role: "Persuasive Enterprise Consultative Closer",
  gender: "male",
  pitch: 0.95,
  rate: 1.01,
  openers: [],
};

export const GROWTH_DIRECTOR_VOICE: VoiceConfig = {
  name: "Niko Growth & Outreach Director",
  role: "Sharp Autonomous Growth & Segmentation Strategist",
  gender: "male",
  pitch: 1.04,
  rate: 1.05,
  openers: [
    "Niko Growth Director online. Segmenting Solo Brokers, Small Agencies, and Large IMOs across our 11 Gmail inboxes and social outreach workers.",
  ],
};

export const DESK_COPILOT_VOICE: VoiceConfig = {
  name: "Niko Desk Co-Pilot",
  role: "Neutral Campaign Supervisor",
  gender: "female",
  pitch: 1,
  rate: 1.06,
  openers: ["Niko Desk Co-Pilot ready. I’m reviewing campaign readiness and closer coverage."],
};

export const PROSPECT_VOICE: VoiceConfig = {
  name: "Prospect",
  role: "Policyholder",
  gender: "male",
  pitch: 0.95,
  rate: 1.0,
  openers: [],
};

/** Promise wrapper so callers can play a conversation turn by turn. */
export function speakAsync(id: SpeechVoiceId, text: string): Promise<void> {
  return new Promise((resolve) => speak(id, text, resolve));
}

export const JARVIS_VOICE: VoiceConfig = {
  ...BRAIN_VOICE,
  name: "Jarvis (Executive Chief of Staff)",
};

/**
 * Generates carrier-compliant outbound winback conversational opener:
 * "Hi [Prospect Name], this is [Agent Name] calling from [Agency Name]'s policyholder services. You previously requested a review of your life insurance coverage with us, and we're following up on your pending renewal benefits..."
 */
export function getAgencyWinbackOpener(params?: AgencyWinbackOpenerParams): string {
  const prospect = params?.prospectName || "[First Name]";
  const agent = params?.agentName || "[Agent Name]";
  const agency = params?.agencyName || "[Agency Name]";
  const policyType = params?.policyType || "[Policy Type]";
  return `Hi ${prospect}, this is ${agent} on a recorded line with ${agency}. I'm reaching out regarding your previous ${policyType} policy with us that lapsed recently. We've just unlocked an updated rate lock for your profile—do you have two minutes to confirm your active beneficiary?`;
}

/**
 * Returns a randomized opener for a persona, ensuring it never repeats
 * the exact same sentence consecutively.
 */
export function getRandomOpener(
  voiceId: VoiceId | SubAgentPersonalityId,
  lastOpener?: string,
  context?: Omit<AgencyWinbackOpenerParams, "agentName">,
): string {
  const cfg = STUDIO_VOICES[voiceId as SubAgentPersonalityId] || VOICES[voiceId as VoiceId];
  if (!cfg?.openers?.length) {
    return getAgencyWinbackOpener(context);
  }
  const filtered = cfg.openers.filter((op) => op !== lastOpener);
  const pool = filtered.length > 0 ? filtered : cfg.openers;
  const opener = pool[Math.floor(Math.random() * pool.length)] ?? pool[0] ?? "";
  if (!opener.includes("[First Name]")) return opener;

  const state = getState();
  const agencyName =
    context?.agencyName ||
    state.tenants.find((tenant) => tenant.id === state.activeTenantId)?.name ||
    "[Agency Name]";
  return getAgencyWinbackOpener({
    ...context,
    agentName: cfg.name,
    agencyName,
    policyType: context?.policyType || "life insurance",
  });
}

// Preferred Natural/Neural online voices for Chrome, Edge, and Safari ($0 browser mode)
const PREFERRED_MALE_VOICES = [
  "google uk english male",
  "microsoft andrew online (natural)",
  "microsoft guy online (natural)",
  "microsoft davis online (natural)",
  "google us english",
  "microsoft christopher online (natural)",
  "microsoft eric online (natural)",
  "microsoft ryan online (natural)",
  "daniel (enhanced)",
  "alex",
];

const PREFERRED_FEMALE_VOICES = [
  "microsoft ava online (natural)",
  "samantha",
  "samantha (enhanced)",
  "microsoft jenny online (natural)",
  "microsoft aria online (natural)",
  "ava (premium)",
  "microsoft michelle online (natural)",
  "karen (enhanced)",
  "victoria",
];

const NEURAL_REGEX = /(natural|neural|online|multilingual|premium|enhanced)/i;
const MALE_REGEX =
  /(guy|davis|andrew|brian|christopher|roger|daniel|alex|male|david|mark|james|aaron|tom|george|eric)/i;
const FEMALE_REGEX =
  /(jenny|aria|ava|emma|michelle|samantha|female|zira|sonia|libby|victoria|karen|catherine|serena)/i;

export function pickBestVoice(
  gender: "male" | "female",
  offset = 0,
  language = "en",
): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !window.speechSynthesis) return null;
  const englishVoices = window.speechSynthesis.getVoices().filter((v) => v.lang.startsWith("en"));
  const localizedVoices = englishVoices.filter((voice) =>
    voice.lang.toLowerCase().startsWith(language.toLowerCase()),
  );
  const all = localizedVoices.length ? localizedVoices : englishVoices;
  if (all.length === 0) return null;

  const preferredList = gender === "male" ? PREFERRED_MALE_VOICES : PREFERRED_FEMALE_VOICES;
  const genderRegex = gender === "male" ? MALE_REGEX : FEMALE_REGEX;

  // Rank 1: Explicit premium neural voices requested for zero-cost browser mode
  const requestedPremium =
    gender === "male"
      ? ["google uk english male", "microsoft andrew online (natural)"]
      : ["microsoft ava online (natural)", "samantha"];
  const premiumMatches = requestedPremium
    .map((pref) => all.find((v) => v.name.toLowerCase().includes(pref)))
    .filter((v): v is SpeechSynthesisVoice => Boolean(v));
  if (premiumMatches.length > 0) {
    return premiumMatches[offset % premiumMatches.length] ?? null;
  }

  // Rank 2: Specific named high-fidelity natural online voices
  const exactMatches = all.filter((v) =>
    preferredList.some((pref) => v.name.toLowerCase().includes(pref)),
  );
  if (exactMatches.length > 0) {
    return exactMatches[offset % exactMatches.length] ?? null;
  }

  // Rank 3: High quality Neural/Natural online voice with matching gender
  const naturalGenderMatch = all.filter(
    (v) => NEURAL_REGEX.test(v.name) && genderRegex.test(v.name),
  );
  if (naturalGenderMatch.length > 0) {
    return naturalGenderMatch[offset % naturalGenderMatch.length] ?? null;
  }

  // Rank 4: Google voices as universal natural fallback
  const googleVoice = all.filter((v) => /google\s+(uk|us)\s+english/i.test(v.name));
  if (googleVoice.length > 0) {
    return googleVoice[0] ?? null;
  }

  // Rank 5: Any natural/neural voice in English
  const naturalMatch = all.filter((v) => NEURAL_REGEX.test(v.name));
  if (naturalMatch.length > 0) {
    return naturalMatch[offset % naturalMatch.length] ?? null;
  }

  // Rank 6: Standard gender matching voice
  const genderMatch = all.filter((v) => genderRegex.test(v.name));
  if (genderMatch.length > 0) {
    return genderMatch[offset % genderMatch.length] ?? null;
  }

  return all[offset % all.length] ?? all[0] ?? null;
}

const AGENT_BROWSER_VOICE_NAMES: Partial<Record<SpeechVoiceId, string>> = {
  niko: "google uk english male",
  growth_director: "microsoft guy online",
  closer: "microsoft ryan online",
  assistant: "microsoft sonia online",
  ava: "microsoft ava online",
  james: "microsoft davis online",
  sophia: "microsoft aria online",
  marcus: "microsoft eric online",
  elena: "microsoft jenny online",
};

function pickProfileBrowserVoice(
  id: SpeechVoiceId,
  gender: "male" | "female",
  language: string,
): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !window.speechSynthesis) return null;
  const voices = window.speechSynthesis.getVoices();
  const preferred = AGENT_BROWSER_VOICE_NAMES[id];
  if (preferred) {
    const match = voices.find(
      (voice) =>
        voice.lang.toLowerCase().startsWith(language.toLowerCase()) &&
        voice.name.toLowerCase().includes(preferred),
    );
    if (match) return match;
  }
  return pickBestVoice(gender, browserVoiceOffset(id), language);
}

/**
 * Converts numbers, currencies, and percentages into natural spoken English words
 * to prevent robotic digit-by-digit recitation (e.g., "$1,000,000" -> "one million dollars").
 */
export function verbalizeSpokenText(text: string): string {
  if (!text) return "";
  let s = text;

  // Specific high-frequency life insurance currency expansions
  s = s.replace(/\$1[,.]?000[,.]?000(?:\.00)?\b|\$1[mM]\b/g, "one million dollars");
  s = s.replace(/\$2[,.]?500[,.]?000(?:\.00)?\b|\$2\.5[mM]\b/g, "two point five million dollars");
  s = s.replace(/\$2[,.]?000[,.]?000(?:\.00)?\b|\$2[mM]\b/g, "two million dollars");
  s = s.replace(/\$750[,.]?000(?:\.00)?\b|\$750[kK]\b/g, "seven hundred fifty thousand dollars");
  s = s.replace(/\$620[,.]?000(?:\.00)?\b/g, "six hundred twenty thousand dollars");
  s = s.replace(/\$500[,.]?000(?:\.00)?\b|\$500[kK]\b/g, "five hundred thousand dollars");
  s = s.replace(/\$250[,.]?000(?:\.00)?\b|\$250[kK]\b/g, "two hundred fifty thousand dollars");
  s = s.replace(/\$100[,.]?000(?:\.00)?\b|\$100[kK]\b/g, "one hundred thousand dollars");
  s = s.replace(/\$50[,.]?000(?:\.00)?\b|\$50[kK]\b/g, "fifty thousand dollars");
  s = s.replace(/\$40[,.]?000(?:\.00)?\b|\$40[kK]\b/g, "forty thousand dollars");
  s = s.replace(/\$25[,.]?000(?:\.00)?\b|\$25[kK]\b/g, "twenty-five thousand dollars");
  s = s.replace(/\$10[,.]?000(?:\.00)?\b|\$10[kK]\b/g, "ten thousand dollars");
  s = s.replace(/\$1[,.]?800(?:\.00)?\b/g, "eighteen hundred dollars");
  s = s.replace(/\$1[,.]?350(?:\.00)?\b/g, "thirteen fifty dollars");
  s = s.replace(/\$1[,.]?250(?:\.00)?\b/g, "twelve fifty dollars");
  s = s.replace(/\$162\.50\b/g, "one hundred sixty-two dollars and fifty cents");
  s = s.replace(/\$112\.50\b/g, "one hundred twelve dollars and fifty cents");
  s = s.replace(/\$50(?:\.00)?\b/g, "fifty dollars");
  s = s.replace(/\$40(?:\.00)?\b/g, "forty dollars");
  s = s.replace(/\$35(?:\.00)?\b/g, "thirty-five dollars");
  s = s.replace(/\$0\.60\b/g, "sixty cents");

  // Bare number expansions with commas
  s = s.replace(/\b1,000,000\b/g, "one million");
  s = s.replace(/\b750,000\b/g, "seven hundred fifty thousand");
  s = s.replace(/\b500,000\b/g, "five hundred thousand");
  s = s.replace(/\b250,000\b/g, "two hundred fifty thousand");
  s = s.replace(/\b100,000\b/g, "one hundred thousand");
  s = s.replace(/\b50,000\b/g, "fifty thousand");
  s = s.replace(/\b25,000\b/g, "twenty-five thousand");
  s = s.replace(/\b10,000\b/g, "ten thousand");

  // Percentages
  s = s.replace(/\b18%\b/g, "eighteen percent");
  s = s.replace(/\b15(?:\.0)?%\b/g, "fifteen percent");
  s = s.replace(/\b14(?:\.2)?%\b/g, "fourteen point two percent");
  s = s.replace(/\b12\.5%\b/g, "twelve point five percent");
  s = s.replace(/\b12%\b/g, "twelve percent");
  s = s.replace(/\b10%\b/g, "ten percent");
  s = s.replace(/\b2\.5%\b/g, "two point five percent");
  s = s.replace(/\b(\d+(?:\.\d+)?)%/g, "$1 percent");

  // Common Life Insurance shorthand & term years
  s = s.replace(/\b30[- ]?years?\b|\b30[- ]?yr\b/gi, "thirty year");
  s = s.replace(/\b20[- ]?years?\b|\b20[- ]?yr\b/gi, "twenty year");
  s = s.replace(/\b15[- ]?years?\b|\b15[- ]?yr\b/gi, "fifteen year");
  s = s.replace(/\b10[- ]?years?\b|\b10[- ]?yr\b/gi, "ten year");
  s = s.replace(/\b42\s*(?:yo|years? old)\b/gi, "forty-two year old");
  s = s.replace(/\b38\s*(?:yo|years? old)\b/gi, "thirty-eight year old");
  s = s.replace(/\b51\s*(?:yo|years? old)\b/gi, "fifty-one year old");
  s = s.replace(/\b67\s*(?:yo|years? old)\b/gi, "sixty-seven year old");
  s = s.replace(/\b63\s*(?:yo|years? old)\b/gi, "sixty-three year old");

  return s;
}

export const verbalizeNumbersForSpeech = verbalizeSpokenText;

/** Prepares text to be spoken with natural conversational pauses, converting robotic dashes & symbols */
export function humanizeSpokenText(text: string): string {
  const verbalized = verbalizeSpokenText(text);
  return verbalized
    .replace(/PROPOSAL:.*$/ims, "")
    .replace(/^\s*(Agent|Assistant|Sophia|James|Ava|Niko|Hermes|Prospect|Customer|Lead):\s*/i, "")
    .replace(/[*_#`~]/g, "")
    .replace(/^\s*[-•*]\s+/gm, "")
    .replace(/\bAI\b/g, "A-I")
    .replace(/\bVIN\b/g, "V-I-N")
    .replace(/\bSMS\b/g, "text message")
    .replace(/\b(\d{1,2})\/(\d{1,2})\b/g, "$1 or $2")
    .replace(/[$](\d+)/g, "$1 dollars")
    .trim();
}

interface SpokenSegment {
  text: string;
  pauseAfterMs: number;
}

/** Splits text into human breathing segments with 120ms–200ms pauses after punctuation */
function splitIntoBreathingSegments(text: string): SpokenSegment[] {
  const chunks: SpokenSegment[] = [];
  const regex = /([^?!.]+)([?!.]+)?/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const rawChunk = match[1]?.trim();
    const punct = match[2]?.trim() || "";
    if (!rawChunk && !punct) continue;

    const segmentText = punct ? `${rawChunk}${punct}` : rawChunk;
    if (!segmentText) continue;

    chunks.push({ text: segmentText, pauseAfterMs: 60 });
  }

  if (chunks.length === 0 && text.trim()) {
    chunks.push({ text: text.trim(), pauseAfterMs: 150 });
  }

  return chunks;
}

// Module-level references to manage playback, timeouts & barge-in
let currentAudio: HTMLAudioElement | null = null;
let currentPlaybackId = 0;
let activeSpeechTimeout: ReturnType<typeof setTimeout> | null = null;
let activeUtterance: SpeechSynthesisUtterance | null = null;
let lastCancelAt = 0;
let audioContextUnlocked = false;
let serverGeminiTtsUnavailable = false;

/** Synchronously warms AudioContext & SpeechSynthesis inside click/submit handlers before async awaits. */
export function unlockBrowserAudio(): void {
  if (typeof window === "undefined") return;
  try {
    if (window.speechSynthesis) {
      window.speechSynthesis.getVoices();
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
    }
    if (!audioContextUnlocked) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        if (ctx.state === "suspended") {
          void ctx.resume().catch(() => {});
        }
        const buffer = ctx.createBuffer(1, 1, 22050);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.start(0);
        setTimeout(() => {
          void ctx.close().catch(() => {});
        }, 250);
      }
      audioContextUnlocked = true;
    }
  } catch {
    // Ignore audio context restrictions in headless/SSR test environments
  }
}

function scheduleSpeechUtterance(utterance: SpeechSynthesisUtterance, playbackId: number) {
  if (typeof window === "undefined" || !window.speechSynthesis) return;
  const elapsedSinceCancel = Date.now() - lastCancelAt;
  if (elapsedSinceCancel < 45) {
    activeSpeechTimeout = setTimeout(() => {
      activeSpeechTimeout = null;
      if (playbackId !== currentPlaybackId) return;
      if (window.speechSynthesis.paused) window.speechSynthesis.resume();
      window.speechSynthesis.speak(utterance);
    }, 45 - elapsedSinceCancel);
    return;
  }
  if (window.speechSynthesis.paused) {
    window.speechSynthesis.resume();
  }
  window.speechSynthesis.speak(utterance);
}

export function stopSpeaking() {
  currentPlaybackId++;
  if (currentAudio) {
    try {
      currentAudio.pause();
      currentAudio.currentTime = 0;
    } catch {
      /* ignore */
    }
    currentAudio = null;
  }
  if (activeSpeechTimeout) {
    clearTimeout(activeSpeechTimeout);
    activeSpeechTimeout = null;
  }
  activeUtterance = null;
  if (typeof window !== "undefined") {
    if (window._activeUtterances) {
      window._activeUtterances.clear();
    }
    if (
      window.speechSynthesis &&
      (window.speechSynthesis.speaking || window.speechSynthesis.pending)
    ) {
      lastCancelAt = Date.now();
      window.speechSynthesis.cancel();
    }
  }
}

/**
 * Uses configured neural speech when available, with browser synthesis as the default/fallback.
 */
export function speak(id: SpeechVoiceId, text: string, onEnd?: () => void) {
  if (typeof window === "undefined") return;
  if (
    (id === "niko" || id === "hermes" || id === "jarvis") &&
    !isAdminMasterVoiceRoute()
  ) {
    onEnd?.();
    return;
  }
  unlockBrowserAudio();

  const cleaned = humanizeSpokenText(text);
  if (!cleaned) {
    onEnd?.();
    return;
  }

  const settings = getState().apiSettings;
  const { ttsProvider, ttsApiKey } = settings;
  const providerApiKey =
    ttsApiKey.trim() || (ttsProvider === "gemini" ? settings.apiKey.trim() : "");
  if (!providerApiKey && ttsProvider !== "easyvoice") {
    const profile: NikoVoiceProfile =
      id === "niko" || id === "hermes" || id === "jarvis"
        ? "admin_hermes"
        : id === "assistant" || id === "athena"
          ? "client_copilot"
          : id === "prospect"
            ? "prospect"
            : id === "ava"
              ? "ava"
              : id === "james"
                ? "james"
                : id === "sophia"
                  ? "sophia"
                  : id === "marcus"
                    ? "marcus"
                    : id === "elena"
                      ? "elena"
                      : "client_copilot";
    speakNikoVoice(cleaned, profile, onEnd);
    return;
  }
  stopSpeaking();
  const playbackId = ++currentPlaybackId;

  function fallback() {
    if (playbackId !== currentPlaybackId) return;
    startBrowserSpeechSegments(id, cleaned, playbackId, onEnd);
  }

  // Gemini can use a server-side GEMINI_API_KEY unless prior call proved none is configured.
  const canTryServerGemini = ttsProvider === "gemini" && !serverGeminiTtsUnavailable;
  if (
    ttsProvider === "browser" ||
    (!providerApiKey && ttsProvider !== "easyvoice" && !canTryServerGemini)
  ) {
    fallback();
    return;
  }

  const provider = ttsProvider;
  const mappedVoiceId: "james" | "sophia" | "ava" | "niko" | "prospect" =
    id === "hermes" || id === "jarvis"
      ? "niko"
      : id === "athena"
        ? "sophia"
        : id === "marcus"
          ? "james"
          : id === "elena"
            ? "sophia"
            : id === "assistant"
              ? "ava"
              : id === "james" ||
                  id === "sophia" ||
                  id === "ava" ||
                  id === "niko" ||
                  id === "prospect"
                ? id
                : "ava";

  const ttsPromise = generateNeuralVoice({
    data: {
      voiceId: mappedVoiceId,
      text: cleaned,
      provider,
      ...(providerApiKey ? { apiKey: providerApiKey } : {}),
    },
  });
  const timeoutMs = 1050;
  let timeoutHandle: ReturnType<typeof setTimeout>;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(
      () => reject(new Error(`Neural TTS timeout after ${timeoutMs}ms`)),
      timeoutMs,
    );
  });

  void Promise.race([ttsPromise, timeoutPromise])
    .finally(() => clearTimeout(timeoutHandle))
    .then((res) => {
      if (playbackId !== currentPlaybackId) return;
      if (!res?.base64Audio) {
        fallback();
        return;
      }

      const audioUrl = `data:${res.mimeType || "audio/mp3"};base64,${res.base64Audio}`;
      const audio = new Audio(audioUrl);
      currentAudio = audio;
      audio.onended = () => {
        if (currentAudio === audio) currentAudio = null;
        if (playbackId === currentPlaybackId) onEnd?.();
      };
      audio.onerror = () => {
        fallback();
      };
      audio.play().catch(fallback);
    })
    .catch((err) => {
      const msg = err instanceof Error ? err.message : "";
      if (provider === "gemini" && !providerApiKey && /key|auth|401|403/i.test(msg)) {
        serverGeminiTtsUnavailable = true;
      }
      fallback();
    });
}

function startBrowserSpeechSegments(
  id: SpeechVoiceId,
  text: string,
  playbackId: number,
  onEnd?: () => void,
) {
  if (typeof window === "undefined" || !window.speechSynthesis) {
    onEnd?.();
    return;
  }

  const persona =
    id === "prospect"
      ? PROSPECT_VOICE
      : id === "closer"
        ? CLOSER_VOICE
        : id === "growth_director"
          ? GROWTH_DIRECTOR_VOICE
          : id === "hermes"
            ? HERMES_VOICE
            : id === "athena"
              ? ATHENA_VOICE
              : id === "assistant"
                ? DESK_COPILOT_VOICE
                : id === "niko"
                  ? NIKO_VOICE
                  : id === "jarvis"
                    ? JARVIS_VOICE
                    : STUDIO_VOICES[id as SubAgentPersonalityId] ||
                      VOICES[id as VoiceId] ||
                      BRAIN_VOICE;
  const gender = persona.gender;
  const segments = splitIntoBreathingSegments(text);
  let idx = 0;

  function speakNext() {
    if (playbackId !== currentPlaybackId) return;
    if (idx >= segments.length) {
      activeUtterance = null;
      onEnd?.();
      return;
    }
    const seg = segments[idx++];
    if (!seg) {
      onEnd?.();
      return;
    }
    const utter = new SpeechSynthesisUtterance(seg.text);
    const selectedVoice = pickProfileBrowserVoice(
      id,
      gender,
      id === "hermes" || id === "niko" ? "en-GB" : "en",
    );
    if (selectedVoice) utter.voice = selectedVoice;
    utter.pitch = persona.pitch;
    utter.rate = persona.rate;
    utter.onstart = () => {
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("niko:speech-start"));
      }
    };
    utter.onend = () => {
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("niko:speech-end"));
      }
      window._activeUtterances?.delete(utter);
      if (playbackId !== currentPlaybackId) return;
      activeSpeechTimeout = setTimeout(() => {
        activeSpeechTimeout = null;
        speakNext();
      }, seg.pauseAfterMs);
    };
    utter.onerror = (event) => {
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("niko:speech-end"));
      }
      window._activeUtterances?.delete(utter);
      if (playbackId !== currentPlaybackId) return;
      if (event.error === "canceled" || event.error === "interrupted") return;
      activeUtterance = null;
      onEnd?.();
    };
    activeUtterance = utter;
    window._activeUtterances?.add(utter);
    scheduleSpeechUtterance(utter, playbackId);
  }

  speakNext();
}

function browserVoiceOffset(id: SpeechVoiceId): number {
  if (id === "niko" || id === "hermes" || id === "jarvis") return 0;
  if (id === "growth_director") return 1;
  if (id === "closer") return 2;
  if (id === "assistant" || id === "athena") return 3;
  if (id === "ava") return 4;
  if (id === "james") return 5;
  if (id === "sophia") return 6;
  if (id === "marcus") return 7;
  if (id === "elena") return 8;
  return 9;
}

export const NIKO_PROFILE_VOICES: Record<NikoVoiceProfile, SpeechVoiceId> = {
  admin_hermes: "niko",
  admin_master: "niko",
  growth_analyst: "growth_director",
  growth_director: "growth_director",
  landing_closer: "closer",
  client_copilot: "assistant",
  desk_copilot: "assistant",
  demo_roleplay: "closer",
  prospect: "prospect",
  ava: "ava",
  james: "james",
  sophia: "sophia",
  marcus: "marcus",
  elena: "elena",
};

type DirectTtsProvider = "openai" | "elevenlabs";

export function getClientNeuralTtsKey(): { provider: DirectTtsProvider; apiKey: string } | null {
  const vaultEleven = getAdminSecret("ELEVENLABS_API_KEY")?.trim();
  const eleven =
    vaultEleven || (import.meta.env["VITE_ELEVENLABS_API_KEY"] as string | undefined)?.trim();
  if (eleven) return { provider: "elevenlabs", apiKey: eleven };

  const vaultOpenAi = getAdminSecret("OPENAI_API_KEY")?.trim();
  const openAi =
    vaultOpenAi || (import.meta.env["VITE_OPENAI_API_KEY"] as string | undefined)?.trim();
  if (openAi) return { provider: "openai", apiKey: openAi };

  return null;
}

export function openAiVoiceForProfile(profile: NikoVoiceProfile): string {
  if (profile === "admin_master" || profile === "admin_hermes") return "onyx";
  if (profile === "growth_analyst" || profile === "growth_director") return "echo";
  if (profile === "landing_closer" || profile === "demo_roleplay") return "fable";
  if (profile === "desk_copilot" || profile === "client_copilot") return "alloy";
  if (profile === "ava") return "shimmer";
  if (profile === "james") return "verse";
  if (profile === "sophia") return "coral";
  if (profile === "marcus") return "ash";
  if (profile === "elena") return "sage";
  return "ballad";
}

export function elevenLabsVoiceForProfile(profile: NikoVoiceProfile): string {
  if (profile === "admin_master" || profile === "admin_hermes") return "pNInz6obpgDQGcFmaJgB";
  if (profile === "growth_analyst" || profile === "growth_director") return "TxGEqnHWrfWFTfGW9XjX"; // Tier 2: Growth & Outreach Director (/admin Outreach)
  if (profile === "landing_closer" || profile === "demo_roleplay") return "ErXwobaYiN019PkySvjV";
  if (profile === "desk_copilot" || profile === "client_copilot") return "21m00Tcm4TlvDq8ikWAM";
  if (profile === "ava") return "EXAVITQu4vr4xnSDxMaL";
  if (profile === "james") return "N2lVS1w4EtoT3dr4eOWO";
  if (profile === "sophia") return "MF3mGyEYCl7XYWbV9V6O";
  if (profile === "marcus") return "IKne3meq5aSn9XLyUdCD";
  if (profile === "elena") return "XB0fDUnXU5powFXDhCwa";
  return "AZnzlk1XvdvUeBnXmlld";
}

export function openAiSpeedForProfile(profile: NikoVoiceProfile): number {
  if (profile === "admin_master" || profile === "admin_hermes") return 0.94;
  if (profile === "growth_analyst" || profile === "growth_director") return 1.05;
  if (profile === "landing_closer" || profile === "demo_roleplay") return 1.01;
  if (profile === "desk_copilot" || profile === "client_copilot") return 1;
  if (profile === "ava") return 1.03;
  if (profile === "james") return 1;
  if (profile === "sophia") return 0.98;
  if (profile === "marcus") return 1.02;
  if (profile === "elena") return 0.99;
  return 1;
}

async function tryClientNeuralTts(
  text: string,
  profile: NikoVoiceProfile,
  playbackId: number,
): Promise<HTMLAudioElement | null> {
  const key = getClientNeuralTtsKey();
  if (!key) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1100);
  try {
    let response: Response;
    if (key.provider === "openai") {
      response = await fetch("https://api.openai.com/v1/audio/speech", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key.apiKey}`,
          "Content-Type": "application/json",
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: "gpt-4o-mini-tts",
          voice: openAiVoiceForProfile(profile),
          input: text.slice(0, 1200),
          speed: openAiSpeedForProfile(profile),
          response_format: "mp3",
        }),
      });
    } else {
      const voiceId = elevenLabsVoiceForProfile(profile);
      response = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}/stream?optimize_streaming_latency=4&output_format=mp3_44100_128`,
        {
          method: "POST",
          headers: {
            "xi-api-key": key.apiKey,
            "Content-Type": "application/json",
            Accept: "audio/mpeg",
          },
          signal: controller.signal,
          body: JSON.stringify({
            text: text.slice(0, 1200),
            model_id: "eleven_multilingual_v2",
            voice_settings: { speed: openAiSpeedForProfile(profile) },
          }),
        },
      );
    }
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob.size || playbackId !== currentPlaybackId) return null;
    const audio = new Audio(URL.createObjectURL(blob));
    audio.onended = () => URL.revokeObjectURL(audio.src);
    audio.onerror = () => URL.revokeObjectURL(audio.src);
    return audio;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/** Vault-first neural TTS (OpenAI/ElevenLabs), then high-quality browser neural voices. */
/** Vault-first neural TTS (OpenAI/ElevenLabs), then high-quality browser neural voices. */
export function speakNikoVoice(text: string, profile: NikoVoiceProfile, onEnd?: () => void): void {
  if (typeof window === "undefined") {
    onEnd?.();
    return;
  }
  if (
    (profile === "admin_hermes" || profile === "admin_master") &&
    !isAdminMasterVoiceRoute()
  ) {
    onEnd?.();
    return;
  }
  unlockBrowserAudio();
  stopSpeaking();
  const cleaned = humanizeSpokenText(text);
  if (!cleaned) {
    onEnd?.();
    return;
  }

  const voiceId = NIKO_PROFILE_VOICES[profile];
  const playbackId = ++currentPlaybackId;
  const fallback = () => {
    if (playbackId !== currentPlaybackId) return;
    if (profile === "admin_hermes" || profile === "admin_master") {
      void speakMasterBaritoneSynthesis(cleaned)
        .then(onEnd)
        .catch(() => {
          fallbackBrowserSpeech("hermes", cleaned, onEnd);
        });
    } else if (profile === "client_copilot" || profile === "desk_copilot") {
      fallbackBrowserSpeech("assistant", cleaned, onEnd);
    } else if (profile === "growth_analyst" || profile === "growth_director") {
      fallbackBrowserSpeech("growth_director", cleaned, onEnd);
    } else if (profile === "demo_roleplay" || profile === "landing_closer") {
      fallbackBrowserSpeech("closer", cleaned, onEnd);
    } else {
      fallbackBrowserSpeech(voiceId, cleaned, onEnd);
    }
  };

  // Vault-first: Admin API Keys & Secrets Vault, then VITE_* env vars.
  const clientKey = getClientNeuralTtsKey();
  if (clientKey) {
    void tryClientNeuralTts(cleaned, profile, playbackId)
      .then((audio) => {
        if (playbackId !== currentPlaybackId) return;
        if (!audio) {
          fallback();
          return;
        }
        currentAudio = audio;
        audio.onended = () => {
          if (currentAudio === audio) currentAudio = null;
          if (playbackId === currentPlaybackId) onEnd?.();
        };
        audio.onerror = fallback;
        void audio.play().catch(fallback);
      })
      .catch(fallback);
    return;
  }

  // No client neural key: fall back to high-quality browser neural voices (no server dependency).
  fallback();
}
/**
 * Browser fallback speech with distinct character pitch/rate settings and GC anchoring
 */
export function fallbackBrowserSpeech(id: SpeechVoiceId, text: string, onEnd?: () => void) {
  if (typeof window === "undefined" || !window.speechSynthesis) {
    if (onEnd) onEnd();
    return;
  }
  if (
    (id === "niko" || id === "hermes" || id === "jarvis") &&
    !isAdminMasterVoiceRoute()
  ) {
    onEnd?.();
    return;
  }
  unlockBrowserAudio();
  stopSpeaking();
  const playbackId = ++currentPlaybackId;
  const cleaned = humanizeSpokenText(text);
  if (!cleaned) {
    onEnd?.();
    return;
  }
  startBrowserSpeechSegments(id, cleaned, playbackId, onEnd);
}

/** Browser fallback for neutral in-app assistant/client modes; prefers high-quality neural voices. */
export function fallbackAssistantSpeech(text: string, onEnd?: () => void) {
  fallbackBrowserSpeech("assistant", text, onEnd);
}
/**
 * 1-click test speaker audio function: speaks verification phrase via Niko voice.
 */
export function testSpeakerAudio(onEnd?: () => void): void {
  unlockBrowserAudio();
  fallbackBrowserSpeech("niko", "Niko online. Audio channels operational.", onEnd);
}

export const testAudioOutput = testSpeakerAudio;

/**
 * Spoken audio executive briefing using Master Agent Niko's voice.
 */
export function speakTextWithNikoVoice(text: string): Promise<void> {
  return new Promise((resolve) => speakNikoVoice(text, "admin_hermes", resolve));
}

/**
 * Super-Admin Niko Master Baritone synthesis tuned specifically to pitch 0.82 / rate 0.94
 * via browser Web Speech API with reliable completion and error propagation.
 */
export function speakMasterBaritoneSynthesis(text: string): Promise<void> {
  if (typeof window === "undefined" || !window.speechSynthesis) {
    return Promise.reject(new Error("Browser speech synthesis is unavailable."));
  }
  if (!isAdminMasterVoiceRoute()) {
    return Promise.reject(new Error("Niko Master Baritone is only available in /admin."));
  }
  unlockBrowserAudio();
  stopSpeaking();

  const cleaned = humanizeSpokenText(text);
  if (!cleaned) return Promise.resolve();

  const playbackId = ++currentPlaybackId;
  return new Promise((resolve, reject) => {
    const utter = new SpeechSynthesisUtterance(cleaned);
    const baritoneVoice = pickProfileBrowserVoice("niko", "male", "en");
    if (baritoneVoice) utter.voice = baritoneVoice;
    utter.lang = "en-US";
    utter.pitch = NIKO_VOICE.pitch;
    utter.rate = NIKO_VOICE.rate;
    utter.onstart = () => {
      window.dispatchEvent(new CustomEvent("niko:speech-start"));
    };
    utter.onend = () => {
      window.dispatchEvent(new CustomEvent("niko:speech-end"));
      window._activeUtterances?.delete(utter);
      if (activeUtterance === utter) activeUtterance = null;
      resolve();
    };
    utter.onerror = (event) => {
      window.dispatchEvent(new CustomEvent("niko:speech-end"));
      window._activeUtterances?.delete(utter);
      if (activeUtterance === utter) activeUtterance = null;
      if (event.error === "canceled" || event.error === "interrupted") {
        resolve();
        return;
      }
      reject(new Error(`Audio playback error (${event.error || "blocked"}).`));
    };
    activeUtterance = utter;
    window._activeUtterances?.add(utter);
    scheduleSpeechUtterance(utter, playbackId);
  });
}
