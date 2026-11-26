import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { isValidElevateSignature } from "@/lib/webhook-signature";

const secret = "test-secret";
const body = JSON.stringify({ event: "founder.activated", data: { user_id: "x" } });
const good = createHmac("sha256", secret).update(body).digest("hex");

describe("payment webhook signature", () => {
  it("accepts a correct signature of the exact body", async () => {
    expect(await isValidElevateSignature(body, good, secret)).toBe(true);
    expect(await isValidElevateSignature(body, `sha256=${good}`, secret)).toBe(true);
  });
  it("rejects a forged or replayed-on-different-body signature", async () => {
    expect(await isValidElevateSignature(body, "deadbeef", secret)).toBe(false);
    expect(await isValidElevateSignature(body + " ", good, secret)).toBe(false);
  });
  it("rejects sending the raw secret as the signature", async () => {
    expect(await isValidElevateSignature(body, secret, secret)).toBe(false);
  });
});
