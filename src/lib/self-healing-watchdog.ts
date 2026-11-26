import { supabase } from "@/integrations/supabase/client";
import { safeDecode } from "@/lib/utf8-sanitize";

export type WatchdogRecoveryLog = {
  id: string;
  at: string;
  scope: "llm" | "scraper" | "webhook" | "channel" | "system";
  operation: string;
  attempts: number;
  message: string;
  metadata?: Record<string, unknown>;
};

const STORAGE_KEY = "niko_watchdog_recoveries_v1";
const MAX_LOGS = 50;

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function readLogs(): WatchdogRecoveryLog[] {
  if (!isBrowser()) return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw
      ? (safeDecode(raw, { op: "json", storageKey: STORAGE_KEY, fallback: [] }) as unknown)
      : [];
    return Array.isArray(parsed) ? (parsed as WatchdogRecoveryLog[]) : [];
  } catch {
    return [];
  }
}

function writeLogs(logs: WatchdogRecoveryLog[]): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(logs.slice(0, MAX_LOGS)));
  } catch {
    // ignore
  }
}

export function getWatchdogRecoveries(): WatchdogRecoveryLog[] {
  return readLogs();
}

export async function logWatchdogRecovery(log: Omit<WatchdogRecoveryLog, "id" | "at">): Promise<void> {
  const entry: WatchdogRecoveryLog = {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    ...log,
  };
  writeLogs([entry, ...readLogs()]);
  try {
    await (supabase as any).from("live_feed_events").insert({
      event_type: "watchdog_recovery",
      source: `watchdog:${entry.scope}`,
      message: `[SELF-HEALING][${entry.scope}] ${entry.operation} recovered after ${entry.attempts} attempt(s): ${entry.message}`,
      payload: {
        operation: entry.operation,
        attempts: entry.attempts,
        metadata: entry.metadata ?? {},
        recovered_at: entry.at,
      },
      created_at: entry.at,
    });
  } catch {
    // local log remains authoritative for admin UI
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withSelfHealing<T>(
  opts: {
    scope: WatchdogRecoveryLog["scope"];
    operation: string;
    maxAttempts?: number;
    baseDelayMs?: number;
    shouldRetry?: (error: unknown, attempt: number) => boolean;
    onRetry?: (error: unknown, attempt: number) => void;
  },
  fn: (attempt: number) => Promise<T>,
): Promise<T> {
  const maxAttempts = Math.max(1, opts.maxAttempts ?? 3);
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const result = await fn(attempt);
      if (attempt > 1) {
        void logWatchdogRecovery({
          scope: opts.scope,
          operation: opts.operation,
          attempts: attempt,
          message: "Automatic retry recovered the operation.",
        });
      }
      return result;
    } catch (error) {
      lastError = error;
      const retryable = opts.shouldRetry ? opts.shouldRetry(error, attempt) : attempt < maxAttempts;
      if (!retryable || attempt >= maxAttempts) break;
      opts.onRetry?.(error, attempt);
      await sleep(opts.baseDelayMs ?? 400 * attempt);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError ?? "Unknown watchdog failure"));
}
