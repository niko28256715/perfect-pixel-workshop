import { prospectDiscoveryEngine } from "../discovery/prospects";
import { isPriceWaitlistObjection } from "@/lib/niko-engine";

export const GMAIL_ELEVEN_INBOX_POOL_SIZE = 11;

export interface GmailAccountPool {
  id: string;
  email: string;
  sentToday: number;
  dailyCap: number;
  bounceRate: number;
  authWarning: boolean;
  paused: boolean;
}

const SIP_OBJECTION_RE =
  /\b(?:no sip|need(?: a)? sip|don't have(?: a)? sip|without sip|no twilio|no telnyx|lend sip|sip waitlist|using ringcentral)\b/i;

function buildDefaultElevenInboxPool(): GmailAccountPool[] {
  return Array.from({ length: GMAIL_ELEVEN_INBOX_POOL_SIZE }, (_, idx) => ({
    id: `gmail_${idx + 1}`,
    email: `outreach${idx + 1}@niko-insurance.ai`,
    sentToday: (idx * 3) % 16,
    dailyCap: 45,
    bounceRate: idx % 3 === 0 ? 0.01 : 0.005,
    authWarning: false,
    paused: false,
  }));
}

export class GmailWarmupManager {
  private accounts: GmailAccountPool[] = buildDefaultElevenInboxPool();

  ensureElevenInboxPool(): GmailAccountPool[] {
    while (this.accounts.length < GMAIL_ELEVEN_INBOX_POOL_SIZE) {
      const nextNum = this.accounts.length + 1;
      this.accounts.push({
        id: `gmail_${nextNum}`,
        email: `outreach${nextNum}@niko-insurance.ai`,
        sentToday: 0,
        dailyCap: 45,
        bounceRate: 0.0,
        authWarning: false,
        paused: false,
      });
    }
    return this.accounts;
  }

  registerAccount(email: string): GmailAccountPool {
    const acc: GmailAccountPool = {
      id: `gmail_${this.accounts.length + 1}`,
      email,
      sentToday: 0,
      dailyCap: 45,
      bounceRate: 0.0,
      authWarning: false,
      paused: false,
    };
    this.accounts.push(acc);
    return acc;
  }

  detectPriceObjection(replyBody: string): boolean {
    return isPriceWaitlistObjection(replyBody);
  }

  detectSipNeededObjection(replyBody: string): boolean {
    return SIP_OBJECTION_RE.test(replyBody);
  }

  processIncomingReply(
    prospectEmail: string,
    replyText: string,
  ): { action: string; replyMessage: string } {
    if (this.detectPriceObjection(replyText)) {
      prospectDiscoveryEngine.tagPriceWaitlistByEmail(prospectEmail);
      return {
        action: "price_waitlist",
        replyMessage:
          "Thank you for your candid feedback. We have placed you on our priority waitlist for the upcoming Basic Tier launch, and we will notify you automatically on Day 31.",
      };
    }

    if (this.detectSipNeededObjection(replyText)) {
      return {
        action: "sip_needed_waitlist",
        replyMessage:
          "Thanks for letting us know! We have queued your agency on the Priority SIP Lending Waitlist and notified Super-Admin while you connect your Telnyx or Twilio trunk.",
      };
    }

    return {
      action: "demo_invite",
      replyMessage:
        "Thanks for your interest! You can experience our consultative in-browser AI demo at https://niko-insurance.ai/?invite=NIKO2026#demo or review the $2,500 Founder plan at https://niko-insurance.ai/plans.",
    };
  }

  getNextAvailableInbox(): GmailAccountPool | null {
    const active = this.accounts
      .filter(
        (acc) =>
          !acc.paused && !acc.authWarning && acc.bounceRate <= 0.03 && acc.sentToday < acc.dailyCap,
      )
      .sort((a, b) => a.sentToday - b.sentToday);
    return active[0] || null;
  }

  recordEmailSent(accountId: string, bounced: boolean = false): void {
    const acc = this.accounts.find((a) => a.id === accountId);
    if (acc) {
      acc.sentToday++;
      if (bounced) {
        acc.bounceRate = (acc.bounceRate * acc.sentToday + 1) / (acc.sentToday + 1);
        if (acc.bounceRate > 0.03) {
          acc.paused = true;
        }
      }
    }
  }

  setAccountAuthWarning(accountId: string, warning: boolean): void {
    const acc = this.accounts.find((a) => a.id === accountId);
    if (acc) {
      acc.authWarning = warning;
      if (warning) acc.paused = true;
    }
  }

  getPoolStatus(): GmailAccountPool[] {
    return this.accounts;
  }
}

export const gmailWarmupManager = new GmailWarmupManager();
