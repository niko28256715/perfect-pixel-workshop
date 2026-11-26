import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, beforeEach } from "vitest";
import { NikoVisorAvatar } from "@/components/NikoVisorAvatar";
import {
  deleteTenant,
  updateTenantTargetStates,
  updateTenantAdvisoryVoice,
  updateTenantSettlementMode,
  isSundayCallingFrozen,
  triggerSuperAdminBriefing,
  maskProspectPII,
  getState,
  setState,
  initial,
} from "@/lib/store";

describe("Multi-Agency Platform Architecture", () => {
  beforeEach(() => {
    setState(() => initial());
  });

  describe("Client Deletion Lockout Firewall", () => {
    it("locks tenant deletion from non-admin or unauthorized emails", () => {
      const res = deleteTenant("tenant-apex-101", "manager@apexlifepartners.com");
      expect(res.success).toBe(false);
      expect(res.reason).toContain("Legal Hold: Agency records are immutable");

      const tenant = getState().tenants.find((t) => t.id === "tenant-apex-101");
      expect(tenant).toBeDefined();
    });

    it("locks tenant deletion when no email is provided", () => {
      const res = deleteTenant("tenant-apex-101");
      expect(res.success).toBe(false);
      expect(res.reason).toContain("Master Super-Admin (nkawindu0729@gmail.com / niko.supportt@gmail.com)");
    });

    it("authorizes tenant deletion when either whitelisted master super-admin approves", () => {
      const res = deleteTenant("tenant-vanguard-102", "nkawindu0729@gmail.com");
      expect(res.success).toBe(true);

      const tenant = getState().tenants.find((t) => t.id === "tenant-vanguard-102");
      expect(tenant).toBeUndefined();

      const resPrimary = deleteTenant("tenant-apex-101", "niko.supportt@gmail.com");
      expect(resPrimary.success).toBe(true);
    });
  });

  describe("12-Hour State Timezone Corridor Enforcement", () => {
    it("allows up to 3 state corridors on basic plan", () => {
      const res = updateTenantTargetStates("tenant-vanguard-102", ["TX", "FL", "GA"]);
      expect(res.success).toBe(true);

      const tenant = getState().tenants.find((t) => t.id === "tenant-vanguard-102");
      expect(tenant?.targetStates).toEqual(["TX", "FL", "GA"]);
    });

    it("blocks exceeding 3 state corridors on basic tier", () => {
      const res = updateTenantTargetStates("tenant-vanguard-102", ["TX", "FL", "GA", "CA"]);
      expect(res.success).toBe(false);
      expect(res.message).toContain("Plan Tier Limit: BASIC is capped at 3");
    });

    it("allows up to 5 state corridors on pro/enterprise tier", () => {
      const res = updateTenantTargetStates("tenant-apex-101", ["TX", "FL", "CA", "OH", "NC"]);
      expect(res.success).toBe(true);

      const tenant = getState().tenants.find((t) => t.id === "tenant-apex-101");
      expect(tenant?.targetStates?.length).toBe(5);
    });
  });

  describe("Dual-Mode Settlement Architecture", () => {
    it("updates settlement mode to instant_whatsapp or eod_5pm_batch", () => {
      updateTenantSettlementMode("tenant-apex-101", "eod_5pm_batch");
      let tenant = getState().tenants.find((t) => t.id === "tenant-apex-101");
      expect(tenant?.settlementMode).toBe("eod_5pm_batch");

      updateTenantSettlementMode("tenant-apex-101", "instant_whatsapp");
      tenant = getState().tenants.find((t) => t.id === "tenant-apex-101");
      expect(tenant?.settlementMode).toBe("instant_whatsapp");
    });

    it("masks PII properly for EOD 5pm batch mode", () => {
      const pii = maskProspectPII({
        leadName: "Jonathan Miller",
        leadPhone: "+1 (512) 555-0199",
        carrierName: "Lincoln Financial",
      });

      expect(pii.maskedName).toBe("J*** M***");
      expect(pii.maskedPhone).toBe("+1 (***) ***-0199");
      expect(pii.maskedCarrier).toBe("*** Financial");
    });
  });

  describe("Internal Manager Advisory Co-Pilot Voices", () => {
    it("updates advisory voice between baritone, coach, and audit", () => {
      updateTenantAdvisoryVoice("tenant-apex-101", "baritone");
      let tenant = getState().tenants.find((t) => t.id === "tenant-apex-101");
      expect(tenant?.advisoryVoice).toBe("baritone");

      updateTenantAdvisoryVoice("tenant-apex-101", "audit");
      tenant = getState().tenants.find((t) => t.id === "tenant-apex-101");
      expect(tenant?.advisoryVoice).toBe("audit");
    });
  });

  describe("Tri-Channel Automation & Sunday 24h Cool-Down", () => {
    it("automatically freezes calling on Sunday without a manual override", () => {
      expect(isSundayCallingFrozen(new Date(Date.UTC(2026, 9, 25, 12, 0)))).toBe(true);
      expect(isSundayCallingFrozen(new Date(Date.UTC(2026, 9, 26, 12, 0)))).toBe(false);
    });

    it("dispatches phone, whatsapp, and email briefings to master super admin", () => {
      const phoneRes = triggerSuperAdminBriefing("phone");
      expect(phoneRes.success).toBe(true);
      expect(phoneRes.briefing.channel).toBe("phone");
      expect(phoneRes.briefing.recipient).toBe("nkawindu0729@gmail.com");

      const waRes = triggerSuperAdminBriefing("whatsapp");
      expect(waRes.success).toBe(true);
      expect(waRes.briefing.channel).toBe("whatsapp");

      const emailRes = triggerSuperAdminBriefing("email");
      expect(emailRes.success).toBe(true);
      expect(emailRes.briefing.channel).toBe("email");
      expect(emailRes.briefing.summary).toContain("CSV Attached");
    });
  });

  describe("NikoVisorAvatar Interactive Component", () => {
    it("renders chassis choices without debug state buttons", () => {
      render(<NikoVisorAvatar size="md" theme="cobalt" showControls={true} />);
      expect(screen.getByText("Deep Cobalt")).toBeDefined();
      expect(screen.queryByRole("button", { name: /^TRANSFER$/ })).toBeNull();
    });
  });
});
