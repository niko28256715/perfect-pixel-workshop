import { describe, expect, it, vi } from "vitest";
import { clientVoiceId, isClientVoice } from "@/lib/client-voices";
import {
  CLOSER_VOICE,
  DESK_COPILOT_VOICE,
  elevenLabsVoiceForProfile,
  fallbackBrowserSpeech,
  GROWTH_DIRECTOR_VOICE,
  NIKO_VOICE,
  openAiVoiceForProfile,
  unlockBrowserAudio,
  VOICES,
} from "@/lib/voices";

describe("client sub-agent voices", () => {
  it("never hands the master Niko voice to a client agent", () => {
    expect(clientVoiceId("Niko")).toBe("ava");
    expect(clientVoiceId("hermes")).toBe("ava");
    expect(isClientVoice("niko")).toBe(false);
  });
  it("keeps a client's chosen sub-agent voice", () => {
    expect(clientVoiceId("James")).toBe("james");
    expect(isClientVoice("elena")).toBe(true);
  });

  it("keeps all nine operational voices unique across neural IDs and browser offsets", () => {
    const profiles = [
      "admin_master",
      "growth_director",
      "landing_closer",
      "desk_copilot",
      "ava",
      "james",
      "sophia",
      "marcus",
      "elena",
    ] as const;
    const elevenLabsIds = profiles.map(elevenLabsVoiceForProfile);
    const openAiVoices = profiles.map(openAiVoiceForProfile);
    const browserVoiceConfigs = [
      NIKO_VOICE,
      GROWTH_DIRECTOR_VOICE,
      CLOSER_VOICE,
      DESK_COPILOT_VOICE,
      VOICES.ava,
      VOICES.james,
      VOICES.sophia,
      VOICES.marcus,
      VOICES.elena,
    ];

    expect(elevenLabsIds).toEqual([
      "pNInz6obpgDQGcFmaJgB",
      "TxGEqnHWrfWFTfGW9XjX",
      "ErXwobaYiN019PkySvjV",
      "21m00Tcm4TlvDq8ikWAM",
      "EXAVITQu4vr4xnSDxMaL",
      "N2lVS1w4EtoT3dr4eOWO",
      "MF3mGyEYCl7XYWbV9V6O",
      "IKne3meq5aSn9XLyUdCD",
      "XB0fDUnXU5powFXDhCwa",
    ]);
    expect(elevenLabsIds.every((id) => id.length === 20)).toBe(true);
    expect(openAiVoices).toEqual([
      "onyx",
      "echo",
      "fable",
      "alloy",
      "shimmer",
      "verse",
      "coral",
      "ash",
      "sage",
    ]);
    expect(
      new Set(browserVoiceConfigs.map(({ pitch, rate }) => `${pitch}:${rate}`)).size,
    ).toBe(9);
  });

  it("speaks synchronously via speechSynthesis without unnecessary cancel() when nothing is playing", () => {
    const speak = vi.fn();
    const cancel = vi.fn();
    const resume = vi.fn();
    const origSynth = window.speechSynthesis;
    const origUtterance = globalThis.SpeechSynthesisUtterance;
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        speaking: false,
        pending: false,
        paused: true,
        getVoices: () => [],
        speak,
        cancel,
        resume,
        onvoiceschanged: null,
      },
    });
    globalThis.SpeechSynthesisUtterance = function MockUtterance(
      this: { text: string },
      t: string,
    ) {
      this.text = t;
    } as unknown as typeof SpeechSynthesisUtterance;

    try {
      unlockBrowserAudio();
      expect(resume).toHaveBeenCalled();

      fallbackBrowserSpeech("assistant", "Niko Desk Co-Pilot online.");
      expect(cancel).not.toHaveBeenCalled();
      expect(speak).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, "speechSynthesis", {
        configurable: true,
        value: origSynth,
      });
      globalThis.SpeechSynthesisUtterance = origUtterance;
    }
  });
});
