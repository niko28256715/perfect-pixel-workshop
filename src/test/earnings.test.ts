import { describe, expect, it } from "vitest";
import {
  calculateHandoffFee,
  calculateHandoffTotalEarnings,
  calculateSaleEarnings,
  computeFinancialMetrics,
  createAgreementSnapshot,
  generateHandoffsCsv,
  validateOutcomeTransition,
  type AgencyAdjustment,
  type AgencyAgreement,
  type AgencyHandoffRecord,
  type AgencyPayment,
} from "@/lib/earnings";

describe("Agency Earnings & Commission Tracker", () => {
  const mockAgreementApex: AgencyAgreement = {
    id: "agr-apex-test",
    agencyId: "agency-apex",
    agencyName: "Apex Coverage Partners",
    managerName: "Marcus Vance",
    managerEmail: "marcus@apex.com",
    managerPhone: "+1 (305) 555-0101",
    paymentModel: "both",
    handoffFee: 50,
    billingCurrency: "USD",
    salePaymentType: "fixed",
    salePaymentFixedAmount: 500,
    salePaymentPercentage: 0,
    saleCommissionBaseDescription: "Standard closed policy",
    qualifyingCondition: "live_transfer",
    effectiveDate: "2026-09-01T00:00:00.000Z",
    paymentDueIntervalDays: 30,
    notes: "Apex master agreement",
    writtenAgreementConfirmed: true,
    licensingReviewed: true,
    salePaymentEligible: true,
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-01T00:00:00.000Z",
  };

  const mockAgreementPercentage: AgencyAgreement = {
    id: "agr-vanguard-test",
    agencyId: "agency-vanguard",
    agencyName: "Vanguard Risk Group",
    managerName: "Elena Rostova",
    managerEmail: "elena@vanguard.com",
    managerPhone: "+1 (212) 555-0102",
    paymentModel: "both",
    handoffFee: 30,
    billingCurrency: "USD",
    salePaymentType: "percentage",
    salePaymentFixedAmount: 0,
    salePaymentPercentage: 10,
    saleCommissionBaseDescription: "Agreed net broker commission base",
    qualifyingCondition: "accepted_delivery",
    effectiveDate: "2026-09-15T00:00:00.000Z",
    paymentDueIntervalDays: 15,
    notes: "10% net broker commission",
    writtenAgreementConfirmed: true,
    licensingReviewed: true,
    salePaymentEligible: true,
    createdAt: "2026-09-15T00:00:00.000Z",
    updatedAt: "2026-09-15T00:00:00.000Z",
  };

  it("calculates $50 qualifying handoff fee before sale verification and $550 after verified sale", () => {
    const snapshot = createAgreementSnapshot(mockAgreementApex);
    const handoff: AgencyHandoffRecord = {
      id: "hnd-test-01",
      agencyId: "agency-apex",
      agencyName: "Apex Coverage Partners",
      leadId: "lead-1",
      leadName: "James Sterling",
      leadPhone: "+13055550199",
      recipientStaffId: "staff-1",
      recipientStaffName: "Marcus Vance",
      timestamp: new Date().toISOString(),
      deliveryChannel: "warm_transfer",
      qualificationEvidence: "Live connected transfer verified",
      deliveryState: "delivered",
      isQualified: true,
      qualifiedAt: new Date().toISOString(),
      managerOutcome: "done",
      outcomeTimestamp: new Date().toISOString(),
      outcomeNotes: "Manager bound policy",
      nextFollowUpDate: null,
      lostReason: null,
      saleVerificationState: "reported", // reported but not yet verified
      saleVerifiedAt: null,
      saleVerifiedBy: null,
      saleDisputeReason: null,
      agreedCommissionBase: null,
      agreementSnapshot: snapshot,
    };

    // Before verification: handoff fee = $50, sale earnings = $0, total = $50
    expect(calculateHandoffFee(handoff)).toBe(50);
    expect(calculateSaleEarnings(handoff)).toBe(0);
    expect(calculateHandoffTotalEarnings(handoff)).toBe(50);

    // After admin verifies the sale
    const verifiedHandoff: AgencyHandoffRecord = {
      ...handoff,
      saleVerificationState: "verified",
      saleVerifiedAt: new Date().toISOString(),
      saleVerifiedBy: "Auditor",
    };

    expect(calculateHandoffFee(verifiedHandoff)).toBe(50);
    expect(calculateSaleEarnings(verifiedHandoff)).toBe(500);
    expect(calculateHandoffTotalEarnings(verifiedHandoff)).toBe(550);
  });

  it("calculates 10% on $200 base = $20 for percentage-based agreements", () => {
    const snapshot = createAgreementSnapshot(mockAgreementPercentage);
    const handoff: AgencyHandoffRecord = {
      id: "hnd-test-02",
      agencyId: "agency-vanguard",
      agencyName: "Vanguard Risk Group",
      leadId: "lead-2",
      leadName: "Brenda Lawson",
      leadPhone: "+12125550188",
      recipientStaffId: "staff-2",
      recipientStaffName: "Elena Rostova",
      timestamp: new Date().toISOString(),
      deliveryChannel: "warm_transfer",
      qualificationEvidence: "Accepted quote delivery",
      deliveryState: "acknowledged",
      isQualified: true,
      qualifiedAt: new Date().toISOString(),
      managerOutcome: "done",
      outcomeTimestamp: new Date().toISOString(),
      outcomeNotes: "Bound commercial policy",
      nextFollowUpDate: null,
      lostReason: null,
      saleVerificationState: "verified",
      saleVerifiedAt: new Date().toISOString(),
      saleVerifiedBy: "Auditor",
      saleDisputeReason: null,
      agreedCommissionBase: 200.0, // 10% of $200.00 = $20.00
      agreementSnapshot: snapshot,
    };

    expect(calculateHandoffFee(handoff)).toBe(30);
    expect(calculateSaleEarnings(handoff)).toBe(20);
    expect(calculateHandoffTotalEarnings(handoff)).toBe(50);
  });

  it("prevents double counting on retry delivery and status edits", () => {
    const snapshot = createAgreementSnapshot(mockAgreementApex);
    const handoff: AgencyHandoffRecord = {
      id: "hnd-test-03",
      agencyId: "agency-apex",
      agencyName: "Apex Coverage Partners",
      leadId: "lead-3",
      leadName: "Robert Martinez",
      leadPhone: "+16145550166",
      recipientStaffId: "staff-1",
      recipientStaffName: "Marcus Vance",
      timestamp: new Date().toISOString(),
      deliveryChannel: "warm_transfer",
      qualificationEvidence: "Live connected transfer verified",
      deliveryState: "delivered",
      isQualified: true,
      qualifiedAt: new Date().toISOString(),
      managerOutcome: "done",
      outcomeTimestamp: new Date().toISOString(),
      outcomeNotes: "Manager saved outcome multiple times",
      nextFollowUpDate: null,
      lostReason: null,
      saleVerificationState: "verified",
      saleVerifiedAt: new Date().toISOString(),
      saleVerifiedBy: "Auditor",
      saleDisputeReason: null,
      agreedCommissionBase: null,
      agreementSnapshot: snapshot,
    };

    // Calling multiple times yields deterministic identical output
    const fee1 = calculateHandoffFee(handoff);
    const fee2 = calculateHandoffFee(handoff);
    expect(fee1).toBe(50);
    expect(fee2).toBe(50);

    const sale1 = calculateSaleEarnings(handoff);
    const sale2 = calculateSaleEarnings(handoff);
    expect(sale1).toBe(500);
    expect(sale2).toBe(500);
  });

  it("preserves historical earnings when agreement terms are subsequently changed", () => {
    // Original agreement: handoffFee $50
    const snapshotV1 = createAgreementSnapshot(mockAgreementApex);
    const historicalHandoff: AgencyHandoffRecord = {
      id: "hnd-historical",
      agencyId: "agency-apex",
      agencyName: "Apex Coverage Partners",
      leadId: "lead-4",
      leadName: "Historical Lead",
      leadPhone: "+15550100",
      recipientStaffId: "staff-1",
      recipientStaffName: "Marcus Vance",
      timestamp: "2026-09-10T12:00:00.000Z",
      deliveryChannel: "warm_transfer",
      qualificationEvidence: "Qualified under v1 contract",
      deliveryState: "delivered",
      isQualified: true,
      qualifiedAt: "2026-09-10T12:05:00.000Z",
      managerOutcome: "done",
      outcomeTimestamp: "2026-09-10T15:00:00.000Z",
      outcomeNotes: "Done",
      nextFollowUpDate: null,
      lostReason: null,
      saleVerificationState: "verified",
      saleVerifiedAt: "2026-09-11T10:00:00.000Z",
      saleVerifiedBy: "Auditor",
      saleDisputeReason: null,
      agreedCommissionBase: null,
      agreementSnapshot: snapshotV1,
    };

    // Now agreement terms are updated for future business: handoff fee raised to $80, sale fixed to $600
    const updatedAgreement: AgencyAgreement = {
      ...mockAgreementApex,
      handoffFee: 80,
      salePaymentFixedAmount: 600,
      updatedAt: "2026-10-01T00:00:00.000Z",
    };
    const snapshotV2 = createAgreementSnapshot(updatedAgreement);

    const newHandoff: AgencyHandoffRecord = {
      ...historicalHandoff,
      id: "hnd-new",
      timestamp: "2026-10-05T12:00:00.000Z",
      agreementSnapshot: snapshotV2,
    };

    // The historical handoff must still calculate to $50 handoff + $500 sale = $550
    expect(calculateHandoffFee(historicalHandoff)).toBe(50);
    expect(calculateSaleEarnings(historicalHandoff)).toBe(500);
    expect(calculateHandoffTotalEarnings(historicalHandoff)).toBe(550);

    // The new handoff calculates to $80 handoff + $600 sale = $680
    expect(calculateHandoffFee(newHandoff)).toBe(80);
    expect(calculateSaleEarnings(newHandoff)).toBe(600);
    expect(calculateHandoffTotalEarnings(newHandoff)).toBe(680);
  });

  it("handles partial payments and adjustments to correctly compute outstanding balance", () => {
    const snapshot = createAgreementSnapshot(mockAgreementApex);
    const handoff: AgencyHandoffRecord = {
      id: "hnd-55",
      agencyId: "agency-apex",
      agencyName: "Apex Coverage Partners",
      leadId: "lead-55",
      leadName: "Test Account",
      leadPhone: "+15550999",
      recipientStaffId: "staff-1",
      recipientStaffName: "Marcus Vance",
      timestamp: new Date().toISOString(),
      deliveryChannel: "warm_transfer",
      qualificationEvidence: "Verified",
      deliveryState: "delivered",
      isQualified: true,
      qualifiedAt: new Date().toISOString(),
      managerOutcome: "done",
      outcomeTimestamp: new Date().toISOString(),
      outcomeNotes: "",
      nextFollowUpDate: null,
      lostReason: null,
      saleVerificationState: "verified",
      saleVerifiedAt: new Date().toISOString(),
      saleVerifiedBy: "Auditor",
      saleDisputeReason: null,
      agreedCommissionBase: null,
      agreementSnapshot: snapshot,
    };

    // Total earned: $50 + $500 = $550.00
    const payments: AgencyPayment[] = [
      {
        id: "p1",
        agencyId: "agency-apex",
        agencyName: "Apex Coverage Partners",
        amount: 200.0,
        currency: "USD",
        paymentDate: new Date().toISOString(),
        reference: "PARTIAL-1",
        notes: "First installment",
        createdAt: new Date().toISOString(),
      },
      {
        id: "p2",
        agencyId: "agency-apex",
        agencyName: "Apex Coverage Partners",
        amount: 150.0,
        currency: "USD",
        paymentDate: new Date().toISOString(),
        reference: "PARTIAL-2",
        notes: "Second installment",
        createdAt: new Date().toISOString(),
      },
    ];

    const adjustments: AgencyAdjustment[] = [
      {
        id: "adj-1",
        agencyId: "agency-apex",
        agencyName: "Apex Coverage Partners",
        amount: -25.0, // $25 credit deduction
        currency: "USD",
        reason: "Administrative fee waiver per addendum",
        adminUser: "Principal Auditor",
        createdAt: new Date().toISOString(),
      },
    ];

    const metrics = computeFinancialMetrics(
      "agency-apex",
      [handoff],
      payments,
      adjustments,
      mockAgreementApex,
    );

    // Total Earned: $550.00
    expect(metrics.totalEarned).toBe(550.0);
    // Total Paid: $200 + $150 = $350.00
    expect(metrics.totalPaid).toBe(350.0);
    // Total Adjustments: -$25.00
    expect(metrics.totalAdjustments).toBe(-25.0);
    // Outstanding Balance = 550 - 350 + (-25) = $175.00
    expect(metrics.outstandingBalance).toBe(175.0);
  });

  it("does not count reported but unverified sales toward verified sale earnings", () => {
    const snapshot = createAgreementSnapshot(mockAgreementApex);
    const reportedHandoff: AgencyHandoffRecord = {
      id: "hnd-reported-only",
      agencyId: "agency-apex",
      agencyName: "Apex Coverage Partners",
      leadId: "lead-rep",
      leadName: "Reported Prospect",
      leadPhone: "+15551234",
      recipientStaffId: "staff-1",
      recipientStaffName: "Marcus Vance",
      timestamp: new Date().toISOString(),
      deliveryChannel: "warm_transfer",
      qualificationEvidence: "Verified",
      deliveryState: "delivered",
      isQualified: true,
      qualifiedAt: new Date().toISOString(),
      managerOutcome: "done", // Manager selected done
      outcomeTimestamp: new Date().toISOString(),
      outcomeNotes: "Closer claimed policy was bound",
      nextFollowUpDate: null,
      lostReason: null,
      saleVerificationState: "reported", // NOT verified
      saleVerifiedAt: null,
      saleVerifiedBy: null,
      saleDisputeReason: null,
      agreedCommissionBase: null,
      agreementSnapshot: snapshot,
    };

    // Handoff fee is earned ($50), but sale commission is NOT earned ($0)
    expect(calculateHandoffFee(reportedHandoff)).toBe(50);
    expect(calculateSaleEarnings(reportedHandoff)).toBe(0);
    expect(calculateHandoffTotalEarnings(reportedHandoff)).toBe(50);
  });

  it("returns zero and does not calculate earnings when agreement snapshot is missing", () => {
    const orphanedHandoff: AgencyHandoffRecord = {
      id: "hnd-no-terms",
      agencyId: "agency-unknown",
      agencyName: "Unknown Agency Corp",
      leadId: "lead-unk",
      leadName: "Orphaned Prospect",
      leadPhone: "+15559999",
      recipientStaffId: "staff-unk",
      recipientStaffName: "Unknown Closer",
      timestamp: new Date().toISOString(),
      deliveryChannel: "warm_transfer",
      qualificationEvidence: "Unverified",
      deliveryState: "delivered",
      isQualified: true,
      qualifiedAt: new Date().toISOString(),
      managerOutcome: "done",
      outcomeTimestamp: new Date().toISOString(),
      outcomeNotes: "",
      nextFollowUpDate: null,
      lostReason: null,
      saleVerificationState: "verified",
      saleVerifiedAt: new Date().toISOString(),
      saleVerifiedBy: "Auditor",
      saleDisputeReason: null,
      agreedCommissionBase: 500,
      agreementSnapshot: null, // Missing agreement snapshot
    };

    expect(calculateHandoffFee(orphanedHandoff)).toBe(0);
    expect(calculateSaleEarnings(orphanedHandoff)).toBe(0);
    expect(calculateHandoffTotalEarnings(orphanedHandoff)).toBe(0);
  });

  it("enforces mandatory follow-up date for in_progress and mandatory reason for lost", () => {
    // in_progress without follow-up date must fail
    const v1 = validateOutcomeTransition("awaiting_update", "in_progress", {
      nextFollowUpDate: "",
    });
    expect(v1.valid).toBe(false);
    expect(v1.error).toContain("Next follow-up date is required");

    // in_progress with valid date succeeds
    const v2 = validateOutcomeTransition("awaiting_update", "in_progress", {
      nextFollowUpDate: "2026-11-20",
    });
    expect(v2.valid).toBe(true);

    // lost without reason must fail
    const v3 = validateOutcomeTransition("in_progress", "lost", {
      lostReason: "",
    });
    expect(v3.valid).toBe(false);
    expect(v3.error).toContain("specific loss reason is required");

    // lost with reason succeeds
    const v4 = validateOutcomeTransition("in_progress", "lost", {
      lostReason: "Competitor lower rate verified",
    });
    expect(v4.valid).toBe(true);
  });

  it("generates formatted CSV ledger export correctly", () => {
    const snapshot = createAgreementSnapshot(mockAgreementApex);
    const handoffs: AgencyHandoffRecord[] = [
      {
        id: "hnd-csv-1",
        agencyId: "agency-apex",
        agencyName: "Apex Coverage Partners",
        leadId: "lead-csv",
        leadName: "CSV Test Lead",
        leadPhone: "+13055550199",
        recipientStaffId: "staff-1",
        recipientStaffName: "Marcus Vance",
        timestamp: "2026-10-25T14:30:00.000Z",
        deliveryChannel: "warm_transfer",
        qualificationEvidence: "Verified",
        deliveryState: "delivered",
        isQualified: true,
        qualifiedAt: "2026-10-25T14:35:00.000Z",
        managerOutcome: "done",
        outcomeTimestamp: "2026-10-25T16:00:00.000Z",
        outcomeNotes: "Bound",
        nextFollowUpDate: null,
        lostReason: null,
        saleVerificationState: "verified",
        saleVerifiedAt: "2026-10-26T10:00:00.000Z",
        saleVerifiedBy: "Auditor",
        saleDisputeReason: null,
        agreedCommissionBase: null,
        agreementSnapshot: snapshot,
      },
    ];

    const csv = generateHandoffsCsv(handoffs);
    expect(csv).toContain("Handoff ID,Timestamp,Agency");
    expect(csv).toContain("hnd-csv-1");
    expect(csv).toContain("Apex Coverage Partners");
    expect(csv).toContain("50.00");
    expect(csv).toContain("500.00");
    expect(csv).toContain("550.00");
  });
});
