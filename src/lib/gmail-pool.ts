export const GMAIL_INBOX_LIMIT = 11;
export const GMAIL_MIN_DAILY_LIMIT = 50;
export const GMAIL_MAX_DAILY_LIMIT = 75;

export function validateGmailDailyLimit(limit: number) {
  if (!Number.isInteger(limit) || limit < 50 || limit > 75) throw new Error("Choose a daily limit from 50 to 75.");
  return limit;
}

export function validateGmailPoolAddition(count: number) {
  if (count >= GMAIL_INBOX_LIMIT) throw new Error("The Gmail pool is limited to 11 inboxes.");
}

export interface GmailInboxView {
  id: string;
  email: string;
  dailyLimit: number;
  sentToday: number;
  status: "active" | "paused" | "warmup_hold";
  smtpStatus: "untested" | "passed" | "failed";
  hasPassword: boolean;
  testedAt: string | null;
}

export function summarizeGmailPool(inboxes: GmailInboxView[]) {
  const active = inboxes.filter(inbox => inbox.status === "active");
  return { total: inboxes.length, active: active.length, sent: inboxes.reduce((sum, inbox) => sum + inbox.sentToday, 0), capacity: active.reduce((sum, inbox) => sum + inbox.dailyLimit, 0) };
}