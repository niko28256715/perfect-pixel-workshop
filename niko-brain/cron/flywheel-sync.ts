import { sanitizeLifeInsurancePitch } from "@/lib/compliance";
import type { VersionedSkillRecord } from "@/lib/niko-platform.types";

/** Client sub-agent voices eligible for Nightly Flywheel sync (Niko Master Baritone is strictly excluded). */
export const ACTIVE_CLIENT_SUB_AGENTS = ["ava", "james", "sophia", "marcus", "elena"] as const;
export type ClientSubAgentVoice = (typeof ACTIVE_CLIENT_SUB_AGENTS)[number];

export const EXCLUDED_MASTER_VOICES = ["niko"] as const;

export interface FlywheelScriptSyncInput {
  winningScripts: ReadonlyArray<{
    id: string;
    niche: string;
    anonymizedTranscript: string;
    createdAt: string;
  }>;
  objectionRebuttals?: string;
  versionedSkills?: ReadonlyArray<VersionedSkillRecord>;
  now?: Date;
}

export interface AgentFlywheelUpdate {
  voiceId: ClientSubAgentVoice;
  syncedAt: string;
  objectionHandlers: string[];
  anonymizedLinesSynced: number;
  naicViolationsSanitized: number;
}

export interface NightlyFlywheelSyncReport {
  syncedAt: string;
  totalHandlersExtracted: number;
  excludedVoices: readonly string[];
  agentUpdates: AgentFlywheelUpdate[];
}

export function anonymizeFlywheelHandler(raw: string): string {
  return raw
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[EMAIL_REDACTED]")
    .replace(/(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\d{3})[-.\s]?\d{3}[-.\s]?\d{4}/g, "[PHONE_REDACTED]")
    .replace(/\b(?:SSN|DOB|Policy\s*#?)[\s:]*[A-Z0-9-]{4,}\b/gi, "[POLICY_ID_REDACTED]")
    .replace(/\b(Mr\.|Mrs\.|Ms\.|Dr\.)\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?/g, "$1 [PROSPECT]")
    .trim();
}

/**
 * Nightly Flywheel Script Sync:
 * Extracts top-performing anonymized objection handlers from `agent_memory`
 * (winningScripts + objectionRebuttals + rebuttal SKILL.md rules), scrubs PII & NAIC 570
 * violations, and pushes them into every active client sub-agent (Ava, James, Sophia,
 * Marcus, Elena) — strictly excluding Niko Master Baritone.
 */
export function syncNightlyFlywheelScripts(
  input: FlywheelScriptSyncInput,
): NightlyFlywheelSyncReport {
  const now = input.now ?? new Date();
  const syncedAt = now.toISOString();

  const candidateLines: string[] = [];

  for (const script of input.winningScripts.slice(0, 15)) {
    if (script.anonymizedTranscript.trim()) {
      candidateLines.push(`[${script.niche}] ${script.anonymizedTranscript.trim()}`);
    }
  }

  for (const skill of input.versionedSkills ?? []) {
    if (skill.category === "rebuttal" || skill.category === "playbook") {
      candidateLines.push(`[v${skill.version} ${skill.title}] ${skill.markdownContent.trim()}`);
    }
  }

  if (input.objectionRebuttals?.trim()) {
    const splitLines = input.objectionRebuttals
      .split(/\n+/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 12);
    candidateLines.push(...splitLines.slice(0, 10));
  }

  let naicViolationsSanitized = 0;
  const deduped = new Set<string>();
  const cleanHandlers: string[] = [];

  for (const line of candidateLines) {
    const anonymized = anonymizeFlywheelHandler(line);
    const naic = sanitizeLifeInsurancePitch(anonymized);
    naicViolationsSanitized += naic.violations.length;
    const finalLine = naic.sanitizedText.slice(0, 320);
    if (finalLine && !deduped.has(finalLine)) {
      deduped.add(finalLine);
      cleanHandlers.push(finalLine);
    }
  }

  const agentUpdates: AgentFlywheelUpdate[] = ACTIVE_CLIENT_SUB_AGENTS.map((voiceId) => ({
    voiceId,
    syncedAt,
    objectionHandlers: cleanHandlers,
    anonymizedLinesSynced: cleanHandlers.length,
    naicViolationsSanitized,
  }));

  return {
    syncedAt,
    totalHandlersExtracted: cleanHandlers.length,
    excludedVoices: EXCLUDED_MASTER_VOICES,
    agentUpdates,
  };
}
