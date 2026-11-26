import { describe, expect, it, beforeEach } from "vitest";
import {
  getState,
  setState,
  addCarrier,
  updateCarrier,
  deleteCarrier,
  testCarrierTrunk,
  updateCommissionSettings,
  COMMISSION_PRESETS,
  DEFAULT_COMMISSION_SETTINGS,
  INITIAL_CARRIERS,
  type Lead,
} from "@/lib/store";
import { resolveCarrierForLead, dispatchWarmTransfer } from "@/lib/engine";

describe("Carrier Partner SIP Trunk Management & Commission Routing Suite", () => {
  beforeEach(() => {
    // Reset store state to initial carriers and commission settings before each test
    setState((s) => ({
      ...s,
      carriers: [...INITIAL_CARRIERS],
      commissionSettings: { ...DEFAULT_COMMISSION_SETTINGS },
      agencyHandoffs: [],
    }));
  });

  describe("Carrier Trunk CRUD Operations & Safety Guard", () => {
    it("provisions a new carrier SIP trunk with unique ID and attaches it to the matrix", () => {
      const created = addCarrier({
        name: "Prudential Financial",
        tier: "preferred",
        supportedLines: ["term", "iul"],
        sipTrunkUri: "sip:transfers-pru@trunk.niko.internal",
        directPhone: "+18005550789",
        underwritingSpeed: "accelerated",
        notes: "AUW fast track up to $2M",
      });

      expect(created.id).toBeDefined();
      expect(created.name).toBe("Prudential Financial");
      expect(created.sipTrunkUri).toBe("sip:transfers-pru@trunk.niko.internal");

      const inStore = getState().carriers.find((c) => c.id === created.id);
      expect(inStore).toBeDefined();
      expect(inStore?.underwritingSpeed).toBe("accelerated");
    });

    it("updates existing carrier configuration parameters", () => {
      const created = addCarrier({
        name: "Pacific Life",
        tier: "standard",
        supportedLines: ["iul"],
        sipTrunkUri: "sip:paclife@trunk.niko.internal",
        directPhone: "+18005550222",
        underwritingSpeed: "traditional",
      });

      updateCarrier(created.id, {
        tier: "preferred",
        underwritingSpeed: "accelerated",
        directPhone: "+18005550333",
      });

      const updated = getState().carriers.find((c) => c.id === created.id);
      expect(updated?.tier).toBe("preferred");
      expect(updated?.underwritingSpeed).toBe("accelerated");
      expect(updated?.directPhone).toBe("+18005550333");
    });

    it("decommissions an existing carrier trunk", () => {
      const created = addCarrier({
        name: "Temporary Carrier",
        tier: "standard",
        supportedLines: ["term"],
        sipTrunkUri: "sip:temp@trunk.niko.internal",
        directPhone: "+18005550999",
        underwritingSpeed: "instant",
      });

      expect(getState().carriers.some((c) => c.id === created.id)).toBe(true);

      deleteCarrier(created.id);
      expect(getState().carriers.some((c) => c.id === created.id)).toBe(false);
    });

    it("strictly blocks deletion of the permanent internal fallback desk", () => {
      expect(() => {
        deleteCarrier("internal-agency-desk");
      }).toThrowError(/Cannot delete internal agency fallback trunk/i);

      const fallback = getState().carriers.find((c) => c.id === "internal-agency-desk");
      expect(fallback).toBeDefined();
      expect(fallback?.sipTrunkUri).toBe("sip:closers@trunk.niko.internal");
    });
  });

  describe("RFC 3261 OPTIONS Heartbeat Simulation (testCarrierTrunk)", () => {
    it("returns 200 OK and valid roundtrip latency for valid RFC 3261 SIP URI", async () => {
      const result = await testCarrierTrunk("lincoln-financial");
      expect(result.success).toBe(true);
      expect(result.latencyMs).toBeGreaterThan(0);
      expect(result.status).toContain("200 OK");
      expect(result.status).toContain("RFC 3261");
    });

    it("returns RFC 3261 syntax error if SIP URI is malformed", async () => {
      const badCarrier = addCarrier({
        name: "Malformed SIP Carrier",
        tier: "standard",
        supportedLines: ["term"],
        sipTrunkUri: "http://invalid-not-sip.com",
        directPhone: "+18005550000",
        underwritingSpeed: "instant",
      });

      const result = await testCarrierTrunk(badCarrier.id);
      expect(result.success).toBe(false);
      expect(result.status).toContain("RFC 3261 Syntax Error");
    });

    it("handles nonexistent carrier IDs gracefully", async () => {
      const result = await testCarrierTrunk("nonexistent-carrier-id-999");
      expect(result.success).toBe(false);
      expect(result.status).toContain("not found");
    });
  });

  describe("Persistent Commission Contract Engine", () => {
    it("hydrates default IMO Standard parameters", () => {
      const settings = getState().commissionSettings;
      expect(settings.transferFee).toBe(50);
      expect(settings.avgAnnualPremium).toBe(1800);
      expect(settings.firstYearCommissionPct).toBe(50);
      expect(settings.overrideCommissionPct).toBe(12.5);
      expect(settings.contractTierName).toBe("IMO Standard");
    });

    it("updates commission model with Executive Top Producer preset", () => {
      updateCommissionSettings(COMMISSION_PRESETS.top_producer);
      const settings = getState().commissionSettings;
      expect(settings.transferFee).toBe(75);
      expect(settings.avgAnnualPremium).toBe(2400);
      expect(settings.firstYearCommissionPct).toBe(70);
      expect(settings.overrideCommissionPct).toBe(15);
      expect(settings.contractTierName).toBe("Executive Top Producer");
    });

    it("updates commission model with Final Expense Specialist preset", () => {
      updateCommissionSettings(COMMISSION_PRESETS.final_expense);
      const settings = getState().commissionSettings;
      expect(settings.transferFee).toBe(40);
      expect(settings.avgAnnualPremium).toBe(1100);
      expect(settings.firstYearCommissionPct).toBe(80);
      expect(settings.overrideCommissionPct).toBe(10);
      expect(settings.contractTierName).toBe("Final Expense Specialist");
    });

    it("allows custom overrides and retains partial values", () => {
      updateCommissionSettings({
        transferFee: 65,
        contractTierName: "Custom IMO Tier",
      });
      const settings = getState().commissionSettings;
      expect(settings.transferFee).toBe(65);
      expect(settings.contractTierName).toBe("Custom IMO Tier");
      // Other values must remain intact
      expect(settings.avgAnnualPremium).toBe(1800);
    });
  });

  describe("Intelligent Carrier Policy Routing & Warm Handoff Dispatch", () => {
    it("routes 'term' and 'iul' policies to Lincoln Financial or Transamerica", () => {
      const termCarrier = resolveCarrierForLead("term");
      expect(["lincoln-financial", "transamerica"]).toContain(termCarrier.id);
      expect(termCarrier.sipTrunkUri).toContain("trunk.niko.internal");

      const iulCarrier = resolveCarrierForLead("iul");
      expect(["lincoln-financial", "transamerica"]).toContain(iulCarrier.id);
    });

    it("routes 'final_expense' policies to Mutual of Omaha", () => {
      const carrier = resolveCarrierForLead("final_expense");
      expect(carrier.id).toBe("mutual-of-omaha");
      expect(carrier.sipTrunkUri).toBe("sip:omaha-living@trunk.niko.internal");
    });

    it("routes 'mortgage_protection' policies to Foresters Financial", () => {
      const carrier = resolveCarrierForLead("mortgage_protection");
      expect(carrier.id).toBe("foresters-financial");
      expect(carrier.sipTrunkUri).toBe("sip:foresters-family@trunk.niko.internal");
    });

    it("falls back to Internal Agency Closer Desk when no carrier matches", () => {
      const carrier = resolveCarrierForLead(undefined, { carriers: [] });
      expect(carrier.id).toBe("internal-agency-desk");
      expect(carrier.sipTrunkUri).toBe("sip:closers@trunk.niko.internal");
    });

    it("dispatches warm transfer attaching resolved carrier ID, name, and SIP trunk URI", () => {
      const lead: Lead = {
        id: "lead-route-test-1",
        name: "Jonathan Drake",
        phone: "+13055550888",
        email: "drake@test.com",
        group: "Life",
        notes: "DIME verified",
        voice: "ava",
        attempts: 1,
        status: "queued",
        nextCallAt: null,
        createdAt: new Date().toISOString(),
        policyType: "final_expense",
        coverageAmount: 25000,
        primaryBeneficiary: "Daughter",
        state: "FL",
      };

      const handoff = dispatchWarmTransfer(lead);

      expect(handoff).toBeDefined();
      expect(handoff.leadId).toBe("lead-route-test-1");
      expect(handoff.carrierId).toBe("mutual-of-omaha");
      expect(handoff.carrierName).toBe("Mutual of Omaha");
      expect(handoff.sipTrunkUri).toBe("sip:omaha-living@trunk.niko.internal");
      expect(handoff.dealValue).toBe(getState().commissionSettings.transferFee);

      // Verify handoff was stored in agencyHandoffs
      const recorded = getState().agencyHandoffs.find((h) => h.id === handoff.id);
      expect(recorded).toBeDefined();
      expect(recorded?.carrierName).toBe("Mutual of Omaha");
    });
  });
});
