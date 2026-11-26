import { prospectDiscoveryEngine } from "../discovery/prospects";
import { isPriceWaitlistObjection } from "@/lib/niko-engine";

export interface GmailAccountPool {
  id: string;
  email: string;
  sentToday: number;
  dailyCap: number;
  bounceRate: number;
  authWarning: boolean;
  paused: boolean;
}

export class GmailWarmupManager {
  private accounts: GmailAccountPool[] = [
    {
      id: "gmail_1",
      email: "outreach1@niko-insurance.ai",
      sentToday: 12,
      dailyCap: 45,
      bounceRate: 0.01,
      authWarning: false,
      paused: false,
    },
    {
      id: "gmail_2",
      email: "outreach2@niko-insurance.ai",
      sentToday: 8,
      dailyCap: 45,
      bounceRate: 0.005,
      authWarning: false,
      paused: false,
    },
    {
      id: "gmail_3",
      email: "outreach3@niko-insurance.ai",
      sentToday: 15,
      dailyCap: 45,
      bounceRate: 0.02,
      authWarning: false,
      paused: false,
    },
    {
      id: "gmail_4",
      email: "outreach4@niko-insurance.ai",
      sentToday: 4,
      dailyCap: 45,
      bounceRate: 0.0,
      authWarning: false,
      paused: false,
    },
  ];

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
