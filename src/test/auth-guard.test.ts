import { beforeEach, describe, expect, it, vi } from "vitest";

const getUser = vi.fn();
const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getUser: () => getUser() }, rpc: (...a: unknown[]) => rpc(...a) },
}));

import { requireAdmin } from "@/lib/auth-guard";

describe("requireAdmin", () => {
  beforeEach(() => {
    getUser.mockReset();
    rpc.mockReset();
  });

  it("checks the database 'admin' role (the only admin role that exists)", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "u1", email: "niko.supportt@gmail.com" } } });
    rpc.mockResolvedValue({ data: true, error: null });
    await expect(requireAdmin()).resolves.toMatchObject({ id: "u1" });
    expect(rpc).toHaveBeenCalledWith("has_role", { _user_id: "u1", _role: "admin" });
  });

  it("denies the Super-Admin email when the database role is missing", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "u1", email: "niko.supportt@gmail.com" } } });
    rpc.mockResolvedValue({ data: false, error: null });
    await expect(requireAdmin()).rejects.toMatchObject({ status: 403 });
  });

  it("denies any other email without asking the database", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "u2", email: "someone@agency.com" } } });
    await expect(requireAdmin()).rejects.toMatchObject({ status: 403 });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("denies the superseded admin identity even with an admin role", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "old", email: "nkawindu0729@gmail.com" } } });
    rpc.mockResolvedValue({ data: true, error: null });
    await expect(requireAdmin()).rejects.toMatchObject({ status: 403 });
    expect(rpc).not.toHaveBeenCalled();
  });
});
