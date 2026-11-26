export interface LinkedInAccount {
  accountId: string;
  dailyConnectionsSent: number;
  dailyDmsSent: number;
  lastActionAt: number;
}

export class LinkedInOutreachWorker {
  private accounts: Map<string, LinkedInAccount> = new Map([
    ["li_1", { accountId: "li_1", dailyConnectionsSent: 0, dailyDmsSent: 0, lastActionAt: 0 }],
    ["li_2", { accountId: "li_2", dailyConnectionsSent: 0, dailyDmsSent: 0, lastActionAt: 0 }],
  ]);

  generatePersonalizationHook(profileSummary: string, name: string): string {
    const cleanSummary = profileSummary.trim() || "insurance professional scaling their book";
    return `Hi ${name}, I noticed your impressive background in ${cleanSummary}. We are helping agencies automate 1,000 active calling lines without carrier spam flags.`;
  }

  canSendConnection(accountId = "li_1"): boolean {
    const acc = this.accounts.get(accountId);
    if (!acc) return false;
    return acc.dailyConnectionsSent < 25;
  }

  canSendDm(accountId = "li_1"): boolean {
    const acc = this.accounts.get(accountId);
    if (!acc) return false;
    return acc.dailyDmsSent < 25;
  }

  recordConnection(accountId = "li_1"): void {
    const acc = this.accounts.get(accountId);
    if (acc) {
      acc.dailyConnectionsSent++;
      acc.lastActionAt = Date.now();
    }
  }

  recordDm(accountId = "li_1"): void {
    const acc = this.accounts.get(accountId);
    if (acc) {
      acc.dailyDmsSent++;
      acc.lastActionAt = Date.now();
    }
  }

  getRandomJitterMs(): number {
    // 3 to 8 minutes in ms
    return (Math.floor(Math.random() * (8 - 3 + 1)) + 3) * 60 * 1000;
  }
}

export const linkedInOutreachWorker = new LinkedInOutreachWorker();
