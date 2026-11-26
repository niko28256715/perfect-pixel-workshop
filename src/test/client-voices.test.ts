import { describe, expect, it, vi } from "vitest";
import { clientVoiceId, isClientVoice } from "@/lib/client-voices";
import { fallbackBrowserSpeech, unlockBrowserAudio } from "@/lib/voices";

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

      fallbackBrowserSpeech("niko", "Niko Master Baritone online.");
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
