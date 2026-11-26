import {
  calculateDepositUnlock,
  calculateTransferCharge,
  NIKO_ENGINE_LIMITS,
} from "@/lib/niko-engine";

export interface TenantBillingAccount {
  tenantId: string;
  monthOneSetupPaid: boolean;
  freeTransfersRemaining: number;
  freeTransfersUsed: number;
  clearedWalletBalance: number;
  campaignBudgetTotal: number;
  paymentMode: "elevate_ach" | "stripe_auto" | "whop_prepaid";
  fundsSettled: boolean;
  lockedQueueCount: number;
  campaignStatus: "active" | "budget_exhausted" | "paused";
}

export class PrepaidBillingEngine {
  canPlaceOutboundCall(account: TenantBillingAccount): boolean {
    if (!account.monthOneSetupPaid || account.campaignStatus !== "active") return false;
    if (
      account.freeTransfersRemaining > 0 &&
      account.freeTransfersUsed < NIKO_ENGINE_LIMITS.freeTransfers
    ) {
      return true;
    }
    return (
      account.fundsSettled && account.clearedWalletBalance >= NIKO_ENGINE_LIMITS.transferPriceUsd
    );
  }

  deductTransferFee(account: TenantBillingAccount): {
    success: boolean;
    newBalance: number;
    paused: boolean;
    reason?: "setup_payment_required" | "transfer_paywall";
  };
  deductTransferFee(
    account: TenantBillingAccount,
    closerTalkTimeSeconds: number,
  ): {
    success: boolean;
    newBalance: number;
    paused: boolean;
    reason?: "setup_payment_required" | "transfer_paywall";
  };
  deductTransferFee(
    account: TenantBillingAccount,
    closerTalkTimeSeconds = 0,
  ): {
    success: boolean;
    newBalance: number;
    paused: boolean;
    reason?: "setup_payment_required" | "transfer_paywall";
  } {
    if (!account.monthOneSetupPaid) {
      return {
        success: false,
        newBalance: account.clearedWalletBalance,
        paused: true,
        reason: "setup_payment_required",
      };
    }
    if (
      account.freeTransfersRemaining > 0 &&
      account.freeTransfersUsed < NIKO_ENGINE_LIMITS.freeTransfers
    ) {
      account.freeTransfersRemaining -= 1;
      account.freeTransfersUsed += 1;
      return { success: true, newBalance: account.clearedWalletBalance, paused: false };
    }

    if (
      account.fundsSettled &&
      account.clearedWalletBalance >= NIKO_ENGINE_LIMITS.transferPriceUsd &&
      account.campaignStatus === "active"
    ) {
      const charge = calculateTransferCharge(closerTalkTimeSeconds);
      account.clearedWalletBalance -= charge;
      const isPaused = account.clearedWalletBalance < NIKO_ENGINE_LIMITS.transferPriceUsd;
      if (isPaused) account.campaignStatus = "budget_exhausted";
      return { success: true, newBalance: account.clearedWalletBalance, paused: isPaused };
    }

    account.campaignStatus = "budget_exhausted";
    return {
      success: false,
      newBalance: account.clearedWalletBalance,
      paused: true,
      reason: "transfer_paywall",
    };
  }

  calculateDepositUnits(depositAmount: number): {
    unlockedTransfers: number;
    remainingCredit: number;
  } {
    const unlock = calculateDepositUnlock(depositAmount);
    return {
      unlockedTransfers: unlock.unlockedLeads,
      remainingCredit: unlock.remainingCredit,
    };
  }

  /**
   * Partial Partition Unlock: every settled $50 unlocks one queued lead.
   * When a locked-queue size is given, unlocks never exceed it and the rest stay queued.
   */
  calculatePartialUnlock(
    settledDeposit: number,
    lockedQueueCount?: number,
  ): { unlockedLeads: number; remainingCredit: number; stillLocked: number } {
    return calculateDepositUnlock(settledDeposit, lockedQueueCount);
  }

  canCancelSubscription(account: TenantBillingAccount): { allowed: boolean; reason?: string } {
    if (account.freeTransfersUsed > 3) {
      return {
        allowed: false,
        reason:
          "Anti-Churn Lock: Trial commitments and unlocked transfer balances must be settled before cancellation.",
      };
    }
    return { allowed: true };
  }

  calculateOneDayWalletSizing(activeLines: number): number {
    const raw =
      activeLines *
      NIKO_ENGINE_LIMITS.callsPerLinePerDay *
      NIKO_ENGINE_LIMITS.baselineTransferRate *
      NIKO_ENGINE_LIMITS.transferPriceUsd;
    return Math.max(NIKO_ENGINE_LIMITS.monthOneSetupUsd, raw);
  }
}

export function calculateRecommendedEscrowTranche(activeLines: number): number {
  return Math.max(5000, activeLines * 60 * 0.08 * 50 * 2);
}

export const ELEVATE_ACH_INSTRUCTIONS = {
  accountName: "Niko AI Escrow Trust FBO Enterprise",
  routingNumber: "021000021",
  accountNumber: "9982341100",
  bankName: "JPMorgan Chase Bank, N.A. New York",
  swiftCode: "CHASUS33",
};

export const prepaidBillingEngine = new PrepaidBillingEngine();
