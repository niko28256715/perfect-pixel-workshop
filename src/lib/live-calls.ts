import { useSyncExternalStore } from "react";
import type { VoiceId } from "./cadence";

/**
 * In-memory registry of calls currently in progress so the admin can "listen live".
 * Calls are registered by the engine only AFTER every compliance check has passed.
 */
export interface LiveCall {
  id: string;
  leadName: string;
  leadPhone: string;
  fromNumber: string;
  voice: VoiceId;
  startedAt: string;
  status: "dialing" | "connected" | "ended";
  transcript: string;
  outcome?: string;
}

let calls: LiveCall[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function startLiveCall(c: Omit<LiveCall, "status" | "transcript" | "startedAt">) {
  calls = [
    { ...c, status: "dialing" as const, transcript: "", startedAt: new Date().toISOString() },
    ...calls.filter((x) => x.id !== c.id),
  ].slice(0, 20);
  emit();
}

export function connectLiveCall(id: string, transcript: string, outcome: string) {
  calls = calls.map((c) =>
    c.id === id ? { ...c, status: "connected" as const, transcript, outcome } : c,
  );
  emit();
  // Keep the call "live" for roughly its spoken length so the admin can tune in.
  const words = transcript.split(/\s+/).length;
  setTimeout(() => endLiveCall(id), Math.min(180000, Math.max(20000, words * 450)));
}

export function endLiveCall(id: string) {
  calls = calls.map((c) => (c.id === id ? { ...c, status: "ended" as const } : c));
  emit();
  // Drop finished calls from the live board after a short grace period.
  setTimeout(() => {
    calls = calls.filter((c) => c.id !== id || c.status !== "ended");
    emit();
  }, 15000);
}

export function getLiveCalls() {
  return calls;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

const EMPTY: LiveCall[] = [];
export function useLiveCalls(): LiveCall[] {
  return useSyncExternalStore(subscribe, getLiveCalls, () => EMPTY);
}

/** Splits a transcript into speaker turns: agent personas vs the prospect. */
export function parseTurns(transcript: string): { speaker: "agent" | "prospect"; text: string }[] {
  return transcript
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const m = line.match(/^([A-Za-z ]{2,20}):\s*(.*)$/);
      if (!m) return { speaker: "agent" as const, text: line };
      const who = (m[1] ?? "").trim().toLowerCase();
      const isAgent = /^(agent|ava|james|sophia|niko|hermes|assistant)$/.test(who);
      return { speaker: isAgent ? ("agent" as const) : ("prospect" as const), text: m[2] ?? "" };
    })
    .filter((t) => t.text.length > 0);
}
