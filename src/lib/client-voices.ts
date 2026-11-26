import type { SpeechVoiceId } from "./voices";

/** Voices clients may give their sub-agents. The master voices (Niko, Hermes, Jarvis, Athena) are admin-only. */
export const CLIENT_VOICE_IDS = ["ava", "james", "sophia", "marcus", "elena"] as const;
export type ClientVoiceId = (typeof CLIENT_VOICE_IDS)[number];

/** Maps a stored voice name to a client voice, never returning a master voice. */
export function clientVoiceId(stored: string | null | undefined): ClientVoiceId {
  const id = (stored ?? "").trim().toLowerCase();
  return (CLIENT_VOICE_IDS as readonly string[]).includes(id) ? (id as ClientVoiceId) : "ava";
}

export const isClientVoice = (id: SpeechVoiceId | string): boolean =>
  (CLIENT_VOICE_IDS as readonly string[]).includes(id.toLowerCase());
