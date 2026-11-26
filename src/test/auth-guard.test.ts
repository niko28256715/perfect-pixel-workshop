import { beforeEach, describe, expect, it, vi } from "vitest";

const getUser = vi.fn();
const rpc = vi.fn();
const from = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: () => getUser() },
    rpc: (...a: unknown[]) => rpc(...a),
    from: (...a: unknown[]) => from(...a),
  },
}));

import {
  SUPER_ADMIN_EMAILS,
  isSuperAdminEmail,
  requireAdmin,
  requireAgency,
} from "@/lib/auth-guard";

describe("requireAdmin & Dual Super-Admin Whitelist", () => {
  beforeEach(() => {
    getUser.mockReset();
    rpc.mockReset();
    from.mockReset();
  });

  it("whitelists both primary and secondary Super-Admin emails", () => {
    expect(SUPER_ADMIN_EMAILS).toEqual(["niko.supportt@gmail.com", "nkawindu0729@gmail.com"]);
    expect(isSuperAdminEmail("niko.supportt@gmail.com")).toBe(true);
    expect(isSuperAdminEmail("NIKO.SUPPORTT@GMAIL.COM")).toBe(true);
    expect(isSuperAdminEmail("nkawindu0729@gmail.com")).toBe(true);
    expect(isSuperAdminEmail("attacker@agency.com")).toBe(false);
  });

  it("authorizes niko.supportt@gmail.com (with provisioned UUID) when DB admin role is verified", async () => {
    const uid = "b66d6f49-339d-47b4-b111-7d5ac019c62b";
    getUser.mockResolvedValue({ data: { user: { id: uid, email: "niko.supportt@gmail.com" } } });
    rpc.mockResolvedValue({ data: true, error: null });
    await expect(requireAdmin()).resolves.toMatchObject({
      id: uid,
      email: "niko.supportt@gmail.com",
    });
    expect(rpc).toHaveBeenCalledWith("has_role", { _user_id: uid, _role: "admin" });
  });

  it("authorizes nkawindu0729@gmail.com when DB admin role is verified", async () => {
    getUser.mockResolvedValue({
      data: { user: { id: "u-secondary", email: "nkawindu0729@gmail.com" } },
    });
    rpc.mockResolvedValue({ data: true, error: null });
    await expect(requireAdmin()).resolves.toMatchObject({
      id: "u-secondary",
      email: "nkawindu0729@gmail.com",
    });
    expect(rpc).toHaveBeenCalledWith("has_role", { _user_id: "u-secondary", _role: "admin" });
  });

  it("denies any Super-Admin email when the database role is missing", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "u1", email: "niko.supportt@gmail.com" } } });
    rpc.mockResolvedValue({ data: false, error: null });
    await expect(requireAdmin()).rejects.toMatchObject({ status: 403 });

    getUser.mockResolvedValue({ data: { user: { id: "u2", email: "nkawindu0729@gmail.com" } } });
    rpc.mockResolvedValue({ data: false, error: null });
    await expect(requireAdmin()).rejects.toMatchObject({ status: 403 });
  });

  it("denies any non-whitelisted email without asking the database", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "u3", email: "someone@agency.com" } } });
    await expect(requireAdmin()).rejects.toMatchObject({ status: 403 });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("grants requireAgency access to both verified Super-Admins", async () => {
    for (const email of SUPER_ADMIN_EMAILS) {
      getUser.mockResolvedValue({ data: { user: { id: `id-${email}`, email } } });
      rpc.mockResolvedValue({ data: true, error: null });
      await expect(requireAgency()).resolves.toMatchObject({ email });
    }
  });
});
