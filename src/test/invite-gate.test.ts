import { describe, expect, it } from "vitest";
import { getValidInviteCodes, isValidInviteCode } from "@/lib/invite-codes";

describe("partner invite codes", () => {
  it("accepts the built-in codes case-insensitively", () => {
    const codes = getValidInviteCodes("");
    expect(isValidInviteCode("niko2026", "")).toBe(true);
    expect(codes.has("VIP-PILOT")).toBe(true);
    expect(isValidInviteCode("fmo-access", "")).toBe(true);
  });

  it("adds comma-separated VITE_INVITE_CODES values", () => {
    const codes = getValidInviteCodes(" gold-partner ,regional-2026,,");
    expect(isValidInviteCode("gold-partner", " gold-partner ,regional-2026,,")).toBe(true);
    expect(isValidInviteCode("REGIONAL-2026", " gold-partner ,regional-2026,,")).toBe(true);
    expect(codes.has("")).toBe(false);
  });
});
