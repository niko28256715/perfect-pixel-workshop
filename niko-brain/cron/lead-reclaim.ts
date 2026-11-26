export interface ReclaimResult {
  releasedCount: number;
  notifiedCount: number;
}

export class LeadReclaimCron {
  runDay25Warnings(): number {
    // Notify agencies whose leads expire in 5 days
    return 3; // simulated notification count
  }

  runDay30Reclaim(): ReclaimResult {
    // Release unpaid locked leads into enterprise rematch pool
    return {
      releasedCount: 15,
      notifiedCount: 15,
    };
  }
}

export const leadReclaimCron = new LeadReclaimCron();
