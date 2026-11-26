import { describe, expect, it } from "vitest";
import { isValidAccountPassword } from "@/lib/auth-password";

describe("account password policy", () => {
  it("requires eight characters with at least one letter and one number", () => {
    expect(isValidAccountPassword("NikoPass1")).toBe(true);
    expect(isValidAccountPassword("short1")).toBe(false);
    expect(isValidAccountPassword("onlyletters")).toBe(false);
    expect(isValidAccountPassword("12345678")).toBe(false);
  });
});
