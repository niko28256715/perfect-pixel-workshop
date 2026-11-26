/**
 * Agency Earnings & Commission Tracker Domain Engine
 *
 * Strict contract-based calculation engine for Niko AI.
 * Never assumes fixed $50/$500 defaults or 90% closing rates.
 * Terms are bound to agreements and snapshotted per handoff.
 */

export type PaymentModel = "handoff_only" | "sale_only" | "both";
export type SalePaymentType = "fixed" | "percentage";
export type QualifyingCondition =
  "live_transfer" | "accepted_delivery" | "scheduled_callback" | "custom";

export type DeliveryChannel = "warm_transfer" | "email" | "sms" | "crm_webhook";
export type DeliveryState = "pending" | "delivered" | "acknowledged" | "failed";
export type ManagerOutcome = "awaiting_update" | "in_progress" | "done" | "lost";
export type SaleVerificationState = "none" | "reported" | "verified" | "disputed";

export interface AgencyAgreement {
  id: string;
  agencyId: string;
  agencyName: string;
  managerName: string;
  managerEmail: string;
  managerPhone: string;
  paymentModel: PaymentModel;
  handoffFee: number; // in billing currency
  billingCurrency: string; // e.g. "USD"
  salePaymentType: SalePaymentType;
  salePaymentFixedAmount: number;
  salePaymentPercentage: number; // e.g. 10.0 for 10%
  saleCommissionBaseDescription: string; // e.g. "Agreed net broker commission base" - NOT automatically policy premium
  qualifyingCondition: QualifyingCondition;
  customQualifyingCondition?: string | undefined;
  effectiveDate: string; // ISO date
  paymentDueIntervalDays: number; // e.g. 30
  notes: string;
  writtenAgreementConfirmed: boolean;
  licensingReviewed: boolean;
  salePaymentEligible: boolean; // only eligible if writtenAgreementConfirmed && licensingReviewed
  createdAt: string;
  updatedAt: string;
}

/**
 * Immutable snapshot of agreement terms stored with each handoff.
 * Changing agency agreement terms must NEVER recalculate earlier handoffs.
 */
export interface AgencyAgreementSnapshot {
  agreementId: string;
  agencyId: string;
  agencyName: string;
  paymentModel: PaymentModel;
  handoffFee: number;
  billingCurrency: string;
  salePaymentType: SalePaymentType;
  salePaymentFixedAmount: number;
  salePaymentPercentage: number;
  saleCommissionBaseDescription: string;
  qualifyingCondition: QualifyingCondition;
  customQualifyingCondition?: string | undefined;
  paymentDueIntervalDays: number;
  salePaymentEligible: boolean;
  snapshotTimestamp: string;
}

export interface AgencyHandoffRecord {
  id: string;
  agencyId: string;
  agencyName: string;
  leadId: string;
  leadName: string;
  leadPhone: string;
  leadState?: string;
  recipientStaffId: string;
  recipientStaffName: string;
  timestamp: string; // ISO
  deliveryChannel: DeliveryChannel;
  qualificationEvidence: string;
  linkedCallRecordId?: string;
  deliveryState: DeliveryState;
  isQualified: boolean;
  qualifiedAt: string | null;
  managerOutcome: ManagerOutcome;
  outcomeTimestamp: string | null;
  outcomeNotes: string;
  supportingReference?: string | undefined;
  nextFollowUpDate: string | null; // REQUIRED if in_progress
  lostReason: string | null; // REQUIRED if lost
  saleVerificationState: SaleVerificationState;
  saleVerifiedAt?: string | null;
  saleVerifiedBy?: string | null;
  saleDisputeReason?: string | null;
  agreedCommissionBase: number | null; // Verified commission base, NOT automatically policy premium
  agreementSnapshot: AgencyAgreementSnapshot | null;
  dealValue?: number | undefined; // Editable deal value per policy (defaults to $250)
  carrierId?: string;
  carrierName?: string;
  sipTrunkUri?: string;
  policyType?: string;
  coverageAmount?: number;
  primaryBeneficiary?: string;
  isSimulation?: boolean;
  simulationRunId?: string;
  tenantId?: string;
  disposition?: "DONE" | "NOT_DONE" | "LOSS";
  dispositionTimestamp?: string;
}

export interface AgencyPayment {
  id: string;
  agencyId: string;
  agencyName: string;
  amount: number;
  currency: string;
  paymentDate: string; // ISO
  reference: string;
  notes: string;
  createdAt: string;
}

export interface AgencyAdjustment {
  id: string;
  agencyId: string;
  agencyName: string;
  handoffId?: string | undefined;
  amount: number; // positive or negative
  currency: string;
  reason: string; // mandatory justification
  adminUser: string;
  createdAt: string;
}

export interface AgencyAuditLog {
  id: string;
  entityType: "agreement" | "handoff" | "payment" | "adjustment";
  entityId: string;
  action: string;
  details: string;
  timestamp: string;
}

export interface AgencyFinancialMetrics {
  agencyId: string;
  agencyName: string;
  currency: string;
  hasAgreement: boolean;
  agreementStatus: string;
  totalHandoffs: number;
  qualifiedHandoffsCount: number;
  reportedSalesCount: number;
  verifiedSalesCount: number;
  disputedCount: number;
  earnedHandoffFees: number;
  earnedSaleCommissions: number;
  totalEarned: number;
  estimatedPipeline: number;
  totalPaid: number;
  totalAdjustments: number;
  outstandingBalance: number;
  overdueBalance: number;
  disputedAmount: number;
}

/**
 * Creates an immutable snapshot of agreement terms for binding to a handoff.
 */
export function createAgreementSnapshot(agreement: AgencyAgreement): AgencyAgreementSnapshot {
  return {
    agreementId: agreement.id,
    agencyId: agreement.agencyId,
    agencyName: agreement.agencyName,
    paymentModel: agreement.paymentModel,
    handoffFee: Number(agreement.handoffFee) || 0,
    billingCurrency: agreement.billingCurrency || "USD",
    salePaymentType: agreement.salePaymentType,
    salePaymentFixedAmount: Number(agreement.salePaymentFixedAmount) || 0,
    salePaymentPercentage: Number(agreement.salePaymentPercentage) || 0,
    saleCommissionBaseDescription:
      agreement.saleCommissionBaseDescription || "Agreed commission base",
    qualifyingCondition: agreement.qualifyingCondition,
    customQualifyingCondition: agreement.customQualifyingCondition,
    paymentDueIntervalDays: Number(agreement.paymentDueIntervalDays) || 30,
    salePaymentEligible: Boolean(agreement.salePaymentEligible),
    snapshotTimestamp: new Date().toISOString(),
  };
}

/**
 * Calculate the earned handoff fee.
 * Strictly requires isQualified === true and handoff fee eligible in terms.
 */
export function calculateHandoffFee(record: AgencyHandoffRecord): number {
  if (!record.agreementSnapshot) return 0;
  if (!record.isQualified) return 0;
  const { paymentModel, handoffFee } = record.agreementSnapshot;
  if (paymentModel === "handoff_only" || paymentModel === "both") {
    return Math.max(0, Math.round(handoffFee * 100) / 100);
  }
  return 0;
}

/**
 * Calculate verified sale earnings.
 * Requires verified sale status, eligible agreement, and verified base (for percentage).
 */
export function calculateSaleEarnings(record: AgencyHandoffRecord): number {
  if (!record.agreementSnapshot) return 0;
  if (record.saleVerificationState !== "verified") return 0;
  if (!record.agreementSnapshot.salePaymentEligible) return 0;

  const { paymentModel, salePaymentType, salePaymentFixedAmount, salePaymentPercentage } =
    record.agreementSnapshot;

  if (paymentModel !== "sale_only" && paymentModel !== "both") {
    return 0;
  }

  if (salePaymentType === "fixed") {
    return Math.max(0, Math.round(salePaymentFixedAmount * 100) / 100);
  }

  if (salePaymentType === "percentage") {
    if (record.agreedCommissionBase === null || record.agreedCommissionBase === undefined) {
      return 0;
    }
    const base = Math.max(0, record.agreedCommissionBase);
    const pct = Math.max(0, salePaymentPercentage);
    const raw = (base * pct) / 100;
    return Math.round(raw * 100) / 100;
  }

  return 0;
}

/**
 * Total earned for a handoff record (qualified handoff fee + verified sale earnings).
 */
export function calculateHandoffTotalEarnings(record: AgencyHandoffRecord): number {
  return Math.round((calculateHandoffFee(record) + calculateSaleEarnings(record)) * 100) / 100;
}

/**
 * Estimated pipeline earnings (e.g. reported but unverified sales, or potential).
 */
export function calculateEstimatedEarnings(record: AgencyHandoffRecord): number {
  if (!record.agreementSnapshot) return 0;
  if (record.saleVerificationState === "verified") return 0; // Already earned, not estimated

  let estimated = 0;
  // If not yet qualified but delivered, potential handoff fee
  if (!record.isQualified && record.deliveryState === "delivered") {
    if (
      record.agreementSnapshot.paymentModel === "handoff_only" ||
      record.agreementSnapshot.paymentModel === "both"
    ) {
      estimated += record.agreementSnapshot.handoffFee;
    }
  }

  // If reported sale (manager selected done) but not yet verified
  if (record.saleVerificationState === "reported" && record.agreementSnapshot.salePaymentEligible) {
    if (
      record.agreementSnapshot.paymentModel === "sale_only" ||
      record.agreementSnapshot.paymentModel === "both"
    ) {
      if (record.agreementSnapshot.salePaymentType === "fixed") {
        estimated += record.agreementSnapshot.salePaymentFixedAmount;
      } else if (record.agreedCommissionBase) {
        estimated +=
          (record.agreedCommissionBase * record.agreementSnapshot.salePaymentPercentage) / 100;
      }
    }
  }

  return Math.round(estimated * 100) / 100;
}

/**
 * Transition validation for manager outcomes.
 * Enforces mandatory follow-up for in_progress and mandatory reason for lost.
 */
export function validateOutcomeTransition(
  _currentOutcome: ManagerOutcome,
  nextOutcome: ManagerOutcome,
  options: {
    nextFollowUpDate?: string | null;
    lostReason?: string | null;
  },
): { valid: boolean; error?: string } {
  if (nextOutcome === "in_progress") {
    if (!options.nextFollowUpDate || options.nextFollowUpDate.trim().length === 0) {
      return {
        valid: false,
        error: "Next follow-up date is required when setting outcome to In Progress.",
      };
    }
  }

  if (nextOutcome === "lost") {
    if (!options.lostReason || options.lostReason.trim().length === 0) {
      return {
        valid: false,
        error: "A specific loss reason is required when marking a lead as Lost.",
      };
    }
  }

  return { valid: true };
}

/**
 * Computes comprehensive financial totals for an agency or across all agencies.
 */
export function computeFinancialMetrics(
  agencyId: string,
  handoffs: AgencyHandoffRecord[],
  payments: AgencyPayment[],
  adjustments: AgencyAdjustment[],
  agreement?: AgencyAgreement,
): AgencyFinancialMetrics {
  const filteredHandoffs =
    agencyId === "all" ? handoffs : handoffs.filter((h) => h.agencyId === agencyId);
  const filteredPayments =
    agencyId === "all" ? payments : payments.filter((p) => p.agencyId === agencyId);
  const filteredAdjustments =
    agencyId === "all" ? adjustments : adjustments.filter((a) => a.agencyId === agencyId);

  let earnedHandoffFees = 0;
  let earnedSaleCommissions = 0;
  let estimatedPipeline = 0;
  let disputedAmount = 0;
  let overdueBalance = 0;

  const now = new Date();

  filteredHandoffs.forEach((h) => {
    const fee = calculateHandoffFee(h);
    const comm = calculateSaleEarnings(h);
    earnedHandoffFees += fee;
    earnedSaleCommissions += comm;
    estimatedPipeline += calculateEstimatedEarnings(h);

    if (h.saleVerificationState === "disputed") {
      // Disputed amount is potential sale or total
      if (h.agreementSnapshot?.salePaymentType === "fixed") {
        disputedAmount += h.agreementSnapshot.salePaymentFixedAmount;
      } else if (h.agreedCommissionBase && h.agreementSnapshot) {
        disputedAmount +=
          (h.agreedCommissionBase * h.agreementSnapshot.salePaymentPercentage) / 100;
      }
    }

    // Check overdue on unverified or unpaid
    const dueDays = h.agreementSnapshot?.paymentDueIntervalDays ?? 30;
    const handoffAgeDays =
      (now.getTime() - new Date(h.timestamp).getTime()) / (1000 * 60 * 60 * 24);
    if (handoffAgeDays > dueDays && (fee > 0 || comm > 0)) {
      overdueBalance += fee + comm;
    }
  });

  const totalEarned = Math.round((earnedHandoffFees + earnedSaleCommissions) * 100) / 100;
  const totalPaid =
    Math.round(filteredPayments.reduce((acc, p) => acc + (p.amount || 0), 0) * 100) / 100;
  const totalAdjustments =
    Math.round(filteredAdjustments.reduce((acc, a) => acc + (a.amount || 0), 0) * 100) / 100;
  const outstandingBalance = Math.round((totalEarned - totalPaid + totalAdjustments) * 100) / 100;

  // Cap overdue at outstanding balance
  const effectiveOverdue = Math.max(
    0,
    Math.min(outstandingBalance, Math.round(overdueBalance * 100) / 100),
  );

  const hasAgreement = Boolean(agreement);
  let agreementStatus = "No terms configured";
  if (agreement) {
    if (!agreement.salePaymentEligible) {
      agreementStatus = "Handoff Only (Licensing/Contract Pending)";
    } else {
      agreementStatus = "Fully Active";
    }
  }

  return {
    agencyId,
    agencyName: agreement?.agencyName || (agencyId === "all" ? "All Agencies Combined" : agencyId),
    currency: agreement?.billingCurrency || "USD",
    hasAgreement,
    agreementStatus,
    totalHandoffs: filteredHandoffs.length,
    qualifiedHandoffsCount: filteredHandoffs.filter((h) => h.isQualified).length,
    reportedSalesCount: filteredHandoffs.filter((h) => h.managerOutcome === "done").length,
    verifiedSalesCount: filteredHandoffs.filter((h) => h.saleVerificationState === "verified")
      .length,
    disputedCount: filteredHandoffs.filter((h) => h.saleVerificationState === "disputed").length,
    earnedHandoffFees: Math.round(earnedHandoffFees * 100) / 100,
    earnedSaleCommissions: Math.round(earnedSaleCommissions * 100) / 100,
    totalEarned,
    estimatedPipeline: Math.round(estimatedPipeline * 100) / 100,
    totalPaid,
    totalAdjustments,
    outstandingBalance,
    overdueBalance: effectiveOverdue,
    disputedAmount: Math.round(disputedAmount * 100) / 100,
  };
}

/**
 * Generate CSV export of handoff records.
 */
export function generateHandoffsCsv(records: AgencyHandoffRecord[]): string {
  const headers = [
    "Handoff ID",
    "Timestamp",
    "Agency",
    "Recipient Staff",
    "Lead Name",
    "Delivery Channel",
    "Delivery State",
    "Qualified",
    "Manager Outcome",
    "Sale Verification",
    "Agreed Commission Base",
    "Earned Handoff Fee",
    "Earned Sale Commission",
    "Total Earned",
    "Currency",
    "Next Follow-up",
    "Loss Reason",
    "Supporting Reference",
  ];

  const rows = records.map((r) => {
    const fee = calculateHandoffFee(r);
    const comm = calculateSaleEarnings(r);
    const total = calculateHandoffTotalEarnings(r);
    const cur = r.agreementSnapshot?.billingCurrency || "USD";

    return [
      `"${r.id}"`,
      `"${r.timestamp}"`,
      `"${r.agencyName.replace(/"/g, '""')}"`,
      `"${r.recipientStaffName.replace(/"/g, '""')}"`,
      `"${r.leadName.replace(/"/g, '""')}"`,
      `"${r.deliveryChannel}"`,
      `"${r.deliveryState}"`,
      `"${r.isQualified ? "Yes" : "No"}"`,
      `"${r.managerOutcome}"`,
      `"${r.saleVerificationState}"`,
      `"${r.agreedCommissionBase !== null ? r.agreedCommissionBase : ""}"`,
      `"${fee.toFixed(2)}"`,
      `"${comm.toFixed(2)}"`,
      `"${total.toFixed(2)}"`,
      `"${cur}"`,
      `"${r.nextFollowUpDate || ""}"`,
      `"${(r.lostReason || "").replace(/"/g, '""')}"`,
      `"${(r.supportingReference || "").replace(/"/g, '""')}"`,
    ].join(",");
  });

  return [headers.join(","), ...rows].join("\n");
}
