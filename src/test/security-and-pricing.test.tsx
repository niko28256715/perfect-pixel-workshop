import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FundWalletModal } from "@/components/FundWalletModal";
import {
  DAY31_PLAN_TIERS,
  calculateDepositUnlock,
  calculateTransferCharge,
  getVolumeTierPricing,
} from "@/lib/niko-engine";

const mockGetUser = vi.fn();
const mockGetSession = vi.fn();
const mockRpc = vi.fn();
const mockFrom = vi.fn();

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: (...args: unknown[]) => mockGetUser(...args),
      getSession: (...args: unknown[]) => mockGetSession(...args),
    },
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: (...args: unknown[]) => mockFrom(...args),
  },
}));

describe("Security Lockdowns & Auth Guards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("throws AccessDenied403Error when non-admin user attempts requireAdmin()", async () => {
    const user = { id: "user-123", email: "random@agency.com" };
    mockGetUser.mockResolvedValue({ data: { user }, error: null });
    mockGetSession.mockResolvedValue({ data: { session: { user } }, error: null });
    mockRpc.mockResolvedValue({ data: false, error: null });

    const { AccessDenied403Error, requireAdmin } = await import("@/lib/auth-guard");
    await expect(requireAdmin()).rejects.toBeInstanceOf(AccessDenied403Error);
  });

  it("redirects unpaid agency user to /plans on requireAgency()", async () => {
    const user = { id: "agency-unpaid-1", email: "owner@unpaid.com" };
    mockGetUser.mockResolvedValue({ data: { user }, error: null });
    mockGetSession.mockResolvedValue({ data: { session: { user } }, error: null });
    mockRpc.mockResolvedValue({ data: false, error: null });
    mockFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: vi.fn().mockResolvedValue({
            data: { paid: false, plan: "founder" },
            error: null,
          }),
        }),
      }),
    });

    const { requireAgency } = await import("@/lib/auth-guard");
    await expect(requireAgency()).rejects.toMatchObject({
      options: { to: "/plans" },
    });
  });

  it("permits settled agency user ($2,500 paid === true) through requireAgency()", async () => {
    const user = { id: "agency-paid-1", email: "owner@paid.com" };
    mockGetUser.mockResolvedValue({ data: { user }, error: null });
    mockGetSession.mockResolvedValue({ data: { session: { user } }, error: null });
    mockRpc.mockResolvedValue({ data: false, error: null });
    mockFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: vi.fn().mockResolvedValue({
            data: { paid: true, plan: "enterprise" },
            error: null,
          }),
        }),
      }),
    });

    const { requireAgency } = await import("@/lib/auth-guard");
    const result = await requireAgency();
    expect(result).toMatchObject({ id: "agency-paid-1", email: "owner@paid.com" });
  });
});

describe("Tiered Volume Pricing & Day-31 Plans", () => {
  it("computes $50, $47.50 ($22k/day block), and $45 ($200k/day block) rates accurately", () => {
    expect(getVolumeTierPricing(10)).toMatchObject({
      tierId: "standard",
      transferRateUsd: 50,
      dailyBlockPriceUsd: null,
      requiresCustomApproval: false,
    });
    expect(getVolumeTierPricing(100)).toMatchObject({
      tierId: "scale_100",
      transferRateUsd: 47.5,
      dailyBlockPriceUsd: 22_000,
      dailyBlockSavingsUsd: 2_000,
      requiresCustomApproval: false,
    });
    expect(getVolumeTierPricing(1000)).toMatchObject({
      tierId: "custom_1000",
      transferRateUsd: 45,
      dailyBlockPriceUsd: 200_000,
      dailyBlockSavingsUsd: 16_000,
      requiresCustomApproval: false,
    });
    expect(getVolumeTierPricing(1250).requiresCustomApproval).toBe(true);

    expect(calculateTransferCharge(21, 100)).toBe(47.5);
    expect(calculateTransferCharge(25, 1000)).toBe(45);
    expect(calculateDepositUnlock(950, 50, 100).unlockedLeads).toBe(20);
    expect(DAY31_PLAN_TIERS.map((p) => p.id)).toEqual(["basic", "enterprise", "custom"]);
    expect(DAY31_PLAN_TIERS[0]).toMatchObject({
      minLines: 10,
      maxLines: 100,
      lineRange: "10–100 Lines",
    });
    expect(DAY31_PLAN_TIERS[1]).toMatchObject({ minLines: 100, maxLines: 1_000 });
  });

  it("renders FundWalletModal with 10-1,000 slider, volume discount readout, and CSV lead cap", () => {
    const { rerender } = render(
      <FundWalletModal
        open={true}
        onOpenChange={vi.fn()}
        agencyId="agency-1"
        agencyName="Apex Insurance"
        lockedCount={12}
        activeLines={100}
        cleanUploadedLeadsCount={35}
        onActiveLinesChange={vi.fn()}
        onSubmitted={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(screen.getByText(/Fund Agency Transfer Wallet & Line Allocation/i)).toBeDefined();
    expect(screen.getByText(/Clean CSV leads available/i)).toBeDefined();
    expect(screen.getByText("35")).toBeDefined();
    expect(screen.getAllByText(/\$47\.50\/xfer/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("button", { name: /Apply \$22,000 Daily Block/i })).toBeDefined();

    const slider = screen.getByRole("slider");
    expect(slider.getAttribute("aria-valuemin")).toBe("10");
    expect(slider.getAttribute("aria-valuemax")).toBe("1000");

    rerender(
      <FundWalletModal
        open={true}
        onOpenChange={vi.fn()}
        agencyId="agency-1"
        agencyName="Apex Insurance"
        lockedCount={12}
        activeLines={1000}
        cleanUploadedLeadsCount={35}
        onActiveLinesChange={vi.fn()}
        onSubmitted={vi.fn().mockResolvedValue(undefined)}
      />,
    );
    expect(screen.getAllByText(/\$45\.00\/xfer/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("button", { name: /Apply \$200,000 Daily Block/i })).toBeDefined();
  });
});
