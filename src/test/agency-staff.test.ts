import { afterEach, describe, expect, it } from "vitest";
import { generateWarmTransferPacket } from "@/lib/brain.functions";
import {
  addAgencyStaff,
  getState,
  INITIAL_AGENCY_STAFF,
  recordWarmTransfer,
  resetAll,
  updateMonthlyReportEmail,
  updateStaffStatus,
} from "@/lib/store";

afterEach(() => resetAll());

describe("agency staff presence and routing", () => {
  it("seeds the four agency team members with their requested presence and licenses", () => {
    const staff = getState().agencyStaff;

    expect(staff).toHaveLength(4);
    expect(staff.map((member) => [member.name, member.status])).toEqual([
      ["Marcus Vance", "online"],
      ["Elena Rostova", "online"],
      ["David Chen", "on_call"],
      ["Sarah Jenkins", "busy"],
    ]);
    expect(staff.find((member) => member.name === "Marcus Vance")?.licenseStates).toEqual([
      "FL",
      "TX",
      "NC",
    ]);
  });

  it("routes to the strongest online staff member licensed in the prospect state", () => {
    const result = generateWarmTransferPacket(
      {
        name: "Returning lead",
        state: "ca",
        vehiclesCount: 2,
        currentCarrier: "Example Mutual",
        status: "queued",
      },
      INITIAL_AGENCY_STAFF,
      { savingsDelta: "$20/mo verified", resolvedObjection: "Wants a comparison" },
    );

    expect(result.staff?.name).toBe("Elena Rostova");
    expect(result.bullets).toHaveLength(3);
    expect(result.bullets.join(" ")).toContain("2 vehicles");
    expect(result.bullets.join(" ")).toContain("$20/mo verified");
    expect(result.bullets.join(" ")).toContain("Wants a comparison");
  });

  it("does not claim an unverified savings delta or route to busy or unlicensed staff", () => {
    const result = generateWarmTransferPacket(
      {
        name: "Texas lead",
        state: "TX",
        currentCarrier: "Example Mutual",
        status: "queued",
      },
      INITIAL_AGENCY_STAFF,
    );

    expect(result.staff?.name).toBe("Marcus Vance");
    expect(result.bullets[1]).toContain("Not verified; quote required");

    const unavailable = generateWarmTransferPacket(
      { name: "Ohio lead", state: "OH", status: "queued" },
      INITIAL_AGENCY_STAFF,
    );
    expect(unavailable.staff).toBeNull();
  });

  it("updates presence, records transfers, adds staff, and saves the report email", () => {
    updateStaffStatus("staff-marcus-vance", "busy");
    recordWarmTransfer("staff-marcus-vance");
    addAgencyStaff({
      name: "Taylor Reed",
      role: "producer",
      status: "online",
      extension: "104",
      directNumber: "+1 (305) 555-0104",
      licenseStates: ["FL"],
      specialties: ["Homeowners"],
      transfersToday: 0,
      closingRate: 18,
      lastActiveAt: "2026-11-02T09:00:00.000Z",
    });
    updateMonthlyReportEmail("  audit@example.com  ");

    const state = getState();
    expect(state.agencyStaff.find((member) => member.id === "staff-marcus-vance")).toMatchObject({
      status: "busy",
      transfersToday: 1,
    });
    expect(state.agencyStaff.some((member) => member.name === "Taylor Reed")).toBe(true);
    expect(state.monthlyReportEmail).toBe("audit@example.com");
  });
});
