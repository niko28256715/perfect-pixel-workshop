import { speakAssistantVoice, speakClientVoice } from "./learning.functions";
import type { ClientNeuralVoice } from "./client-voice-tts";
import {
  fallbackAssistantSpeech,
  fallbackBrowserSpeech,
  stopSpeaking,
  type SpeechVoiceId,
} from "./voices";

let current: HTMLAudioElement | null = null;

export function stopVoice() {
  current?.pause();
  current = null;
  stopSpeaking();
}

/** Plays a natural neural client voice; falls back to browser speech if server audio is unavailable. */
export async function playClientVoice(voice: ClientNeuralVoice, text: string): Promise<void> {
  stopVoice();
  try {
    const { audio } = await speakClientVoice({ data: { voice, text: text.slice(0, 600) } });
    if (audio) {
      await new Promise<void>((resolve) => {
        const el = new Audio(audio);
        current = el;
        el.onended = () => resolve();
        el.onerror = () => resolve();
        void el.play().catch(() => resolve());
      });
      return;
    }
  } catch {
    // Fall back to browser speech synthesis below
  }
  await new Promise<void>((resolve) => {
    fallbackBrowserSpeech(voice as SpeechVoiceId, text, resolve);
  });
}

/** Plays the dedicated neutral in-app assistant voice, never a caller or master persona. */
export async function playAssistantVoice(text: string): Promise<void> {
  stopVoice();
  try {
    const { audio } = await speakAssistantVoice({ data: { text: text.slice(0, 600) } });
    if (audio) {
      await new Promise<void>((resolve) => {
        const element = new Audio(audio);
        current = element;
        element.onended = () => resolve();
        element.onerror = () => resolve();
        void element.play().catch(() => resolve());
      });
      return;
    }
  } catch (error) {
    console.warn("Neutral assistant neural voice unavailable; using browser speech.", error);
  }
  await new Promise<void>((resolve) => fallbackAssistantSpeech(text, resolve));
}
