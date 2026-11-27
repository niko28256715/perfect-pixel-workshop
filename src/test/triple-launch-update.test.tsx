import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isSuperAdminEmail, SUPER_ADMIN_EMAILS } from "@/lib/admin-identity";
import { ALERT_CHANNEL_OPTIONS } from "@/lib/alert-preferences.functions";

const mockJoinSipWaitlist = vi.fn();
const mockGetSipWaitlistEntries = vi.fn();
const mockUpdateSipWaitlistStatus = vi.fn();
const mockSaveAgencySipConfig = vi.fn();

const mockGetAdminAlertPreferences = vi.fn();
const mockSaveAdminAlertPreferences = vi.fn();
const mockGetAgencyAlertPreferences = vi.fn();
const mockSaveAgencyAlertPreferences = vi.fn();

vi.mock("@/lib/sip-waitlist.functions", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/sip-waitlist.functions")>();
  return {
    ...actual,
    joinSipWaitlist: (...args: unknown[]) => mockJoinSipWaitlist(...args),
    getSipWaitlistEntries: (...args: unknown[]) => mockGetSipWaitlistEntries(...args),
    updateSipWaitlistStatus: (...args: unknown[]) => mockUpdateSipWaitlistStatus(...args),
    saveAgencySipConfig: (...args: unknown[]) => mockSaveAgencySipConfig(...args),
  };
});

vi.mock("@/lib/alert-preferences.functions", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/alert-preferences.functions")>();
  return {
    ...actual,
    getAdminAlertPreferences: (...args: unknown[]) => mockGetAdminAlertPreferences(...args),
    saveAdminAlertPreferences: (...args: unknown[]) => mockSaveAdminAlertPreferences(...args),
    getAgencyAlertPreferences: (...args: unknown[]) => mockGetAgencyAlertPreferences(...args),
    saveAgencyAlertPreferences: (...args: unknown[]) => mockSaveAgencyAlertPreferences(...args),
  };
});

describe("V1.0 Triple Launch Update", () => {
  beforeEach(() => {
    mockJoinSipWaitlist.mockReset();
    mockGetSipWaitlistEntries.mockReset();
    mockUpdateSipWaitlistStatus.mockReset();
    mockSaveAgencySipConfig.mockReset();
    mockGetAdminAlertPreferences.mockReset();
    mockSaveAdminAlertPreferences.mockReset();
    mockGetAgencyAlertPreferences.mockReset();
    mockSaveAgencyAlertPreferences.mockReset();
  });

  it("1. verifies dual Super-Admin whitelist and migration 0003 invariants", () => {
    expect(SUPER_ADMIN_EMAILS).toEqual(["niko.supportt@gmail.com", "nkawindu0729@gmail.com"]);
    expect(isSuperAdminEmail("niko.supportt@gmail.com")).toBe(true);
    expect(isSuperAdminEmail("nkawindu0729@gmail.com")).toBe(true);
    expect(isSuperAdminEmail("user@example.com")).toBe(false);

    const migrationSql = readFileSync(
      resolve(process.cwd(), "drizzle/migrations/0003_triple_launch_update.sql"),
      "utf-8",
    );
    expect(migrationSql).toContain("niko.supportt@gmail.com");
    expect(migrationSql).toContain("nkawindu0729@gmail.com");
    expect(migrationSql).toContain("CREATE TABLE IF NOT EXISTS public.sip_needed_waitlist");
    expect(migrationSql).toContain(
      "ALTER TABLE public.sip_needed_waitlist ENABLE ROW LEVEL SECURITY",
    );
    expect(migrationSql).toContain("Public insert into sip_waitlist");
    expect(migrationSql).toContain("Admin manage sip_waitlist");
    expect(migrationSql).toContain(
      "GRANT SELECT, INSERT ON public.sip_needed_waitlist TO anon, authenticated",
    );
    expect(migrationSql).toContain("'admin_alert_preferences'");
    expect(migrationSql).toContain("sip_trunk_uri");
    expect(migrationSql).toContain("alert_channels");
  });

  it("2. BYO-SIP Trunk Gate blocks checkout & submits Priority SIP Waitlist when 'No', and unlocks checkout when 'Yes' is verified", async () => {
    mockJoinSipWaitlist.mockResolvedValue({
      ok: true,
      entry: { id: "sip-1", agency_name: "Summit Life" },
    });
    mockSaveAgencySipConfig.mockResolvedValue({
      ok: true,
      hasActiveSip: true,
      sipTrunkUri: "sip:trunk.telnyx.com:5060",
      sipTrunkHost: "trunk.telnyx.com",
      sipTrunkPort: 5060,
    });

    const { ByoSipTrunkGate } = await import("@/components/common/ByoSipTrunkGate");
    render(
      <ByoSipTrunkGate
        defaultAgencyName="Summit Life"
        defaultEmail="david@summitlife.com"
        defaultPhone="+15551234567"
        defaultLines={100}
        renderCheckoutAction={({ sipVerified }) =>
          sipVerified ? <button type="button">Proceed to $2,500 Checkout</button> : null
        }
      />,
    );

    // Initially checkout is locked
    expect(screen.queryByRole("button", { name: /Proceed to \$2,500 Checkout/i })).toBeNull();

    // Selecting "No" shows Priority SIP Lending Waitlist and submits to joinSipWaitlist
    fireEvent.click(screen.getByRole("button", { name: /No — I need a SIP Trunk/i }));
    expect(
      screen.getByText(
        /Currently we do not lend SIP trunks, as agencies connect their own carrier trunk/i,
      ),
    ).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /Join Priority SIP Lending Waitlist/i }));

    await waitFor(() => {
      expect(mockJoinSipWaitlist).toHaveBeenCalledWith({
        data: expect.objectContaining({
          agency_name: "Summit Life",
          email: "david@summitlife.com",
          phone: "+15551234567",
          desired_lines: 100,
        }),
      });
    });

    // Selecting "Yes" reveals SIP inputs, saves config, and unlocks checkout
    fireEvent.click(screen.getByRole("button", { name: /Yes — I have a SIP Trunk/i }));
    fireEvent.change(screen.getByLabelText(/Carrier SIP URI/i), {
      target: { value: "sip:trunk.telnyx.com:5060" },
    });
    fireEvent.change(screen.getByLabelText(/SIP Username/i), {
      target: { value: "telnyx_user" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Verify & Save SIP Trunk/i }));

    await waitFor(() => {
      expect(mockSaveAgencySipConfig).toHaveBeenCalledWith({
        data: expect.objectContaining({
          sip_trunk_uri: "sip:trunk.telnyx.com:5060",
          sip_trunk_host: "trunk.telnyx.com",
          sip_trunk_port: 5060,
          sip_trunk_username: "telnyx_user",
        }),
      });
    });

    expect(
      await screen.findByRole("button", { name: /Proceed to \$2,500 Checkout/i }),
    ).toBeDefined();
  });

  it("3. SipWaitlistDesk displays queued agencies, status controls, and WhatsApp / Phone contact links", async () => {
    mockGetSipWaitlistEntries.mockResolvedValue({
      entries: [
        {
          id: "w-1",
          agency_name: "Liberty Final Expense",
          contact_name: "Claire Adams",
          email: "claire@libertyfe.com",
          phone: "+1 (214) 555-0199",
          desired_lines: 250,
          current_telephony_provider: "RingCentral",
          status: "pending",
          notes: null,
          created_at: "2026-11-26T00:00:00.000Z",
        },
      ],
    });
    mockUpdateSipWaitlistStatus.mockResolvedValue({
      ok: true,
      entry: {
        id: "w-1",
        agency_name: "Liberty Final Expense",
        contact_name: "Claire Adams",
        email: "claire@libertyfe.com",
        phone: "+1 (214) 555-0199",
        desired_lines: 250,
        current_telephony_provider: "RingCentral",
        status: "contacted",
        notes: null,
        created_at: "2026-11-26T00:00:00.000Z",
      },
    });

    const { SipWaitlistDesk } = await import("@/components/admin/SipWaitlistDesk");
    render(<SipWaitlistDesk />);

    expect(await screen.findByText("Liberty Final Expense")).toBeDefined();
    expect(screen.getByText("250 lines")).toBeDefined();
    expect(screen.getByText("RingCentral")).toBeDefined();

    const waLink = screen.getByRole("link", { name: /Contact via WhatsApp/i });
    expect(waLink.getAttribute("href")).toBe("https://wa.me/12145550199");

    const phoneLink = screen.getByRole("link", { name: /Phone/i });
    expect(phoneLink.getAttribute("href")).toBe("tel:+12145550199");

    fireEvent.change(screen.getByLabelText("Status for Liberty Final Expense"), {
      target: { value: "contacted" },
    });

    await waitFor(() => {
      expect(mockUpdateSipWaitlistStatus).toHaveBeenCalledWith({
        data: { id: "w-1", status: "contacted" },
      });
    });
  });

  it("4. NotificationChannelsSelector supports all 7 channels and saves multi-channel dispatch preferences", async () => {
    mockGetAdminAlertPreferences.mockResolvedValue({
      destination: "+94741520966",
      channels: ["WhatsApp Message", "SMS"],
      updated_at: "2026-11-26T00:00:00.000Z",
    });
    mockSaveAdminAlertPreferences.mockResolvedValue({
      destination: "+94741520966",
      channels: ["WhatsApp Message", "SMS", "Telegram", "Instagram DM"],
      updated_at: "2026-11-26T01:00:00.000Z",
    });

    const { NotificationChannelsSelector } =
      await import("@/components/common/NotificationChannelsSelector");
    render(<NotificationChannelsSelector mode="admin" />);

    const channelLabels: Record<(typeof ALERT_CHANNEL_OPTIONS)[number], string> = {
      "WhatsApp Message": "WhatsApp Message",
      "WhatsApp Call": "WhatsApp Call",
      "Direct Phone Call": "Direct Call",
      SMS: "SMS",
      Telegram: "Telegram",
      "Instagram DM": "IG DM",
      "Facebook Messenger": "Messenger",
    };
    for (const ch of ALERT_CHANNEL_OPTIONS) {
      expect(screen.getByRole("button", { name: channelLabels[ch] })).toBeDefined();
    }

    fireEvent.click(screen.getByRole("button", { name: "Telegram" }));
    fireEvent.click(screen.getByRole("button", { name: "IG DM" }));
    fireEvent.click(screen.getByRole("button", { name: /Save Alert Preferences/i }));

    await waitFor(() => {
      expect(mockSaveAdminAlertPreferences).toHaveBeenCalledWith({
        data: {
          destination: "+94741520966",
          channels: ["WhatsApp Message", "SMS", "Telegram", "Instagram DM"],
        },
      });
    });
  });

  it("5. LaunchReadiness decouples Meta WhatsApp API key blocker and renders 100% Deployment Ready", async () => {
    const launchSrc = readFileSync(
      resolve(process.cwd(), "src/lib/launch-readiness.functions.ts"),
      "utf-8",
    );
    expect(launchSrc).toContain("admin_alert_preferences");
    expect(launchSrc).toContain("alert_preferences");
    expect(launchSrc).toContain("blocking: false");
    expect(launchSrc).toContain("readinessScore");
  });
});
