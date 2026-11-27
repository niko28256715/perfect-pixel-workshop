import { describe, expect, it } from "vitest";
import {
  extractEmailCommand,
  parseDiscoveryCommand,
} from "@/components/admin/GrowthDirectorConsole";
import {
  createEmailUnsubscribeToken,
  emailSuppressionKey,
  verifyEmailUnsubscribeToken,
} from "@/lib/gmail-smtp.server";

describe("Growth Director command parsing", () => {
  it("normalizes voice-transcribed email addresses before sending", () => {
    expect(
      extractEmailCommand("Send an email to d k a w i n d u 4 at gmail dot com"),
    ).toBe("dkawindu4@gmail.com");
    expect(extractEmailCommand("Email to name @ agency . com please")).toBe(
      "name@agency.com",
    );
    expect(extractEmailCommand("Email me about my account")).toBeNull();
  });

  it("bounds and scopes prospect discovery commands", () => {
    expect(parseDiscoveryCommand("Find 25 Texas life agencies")).toEqual({
      query: "Texas life insurance agencies",
      limit: 25,
    });
    expect(parseDiscoveryCommand("Hunt 100 agencies in Florida")).toEqual({
      query: "in Florida insurance agencies",
      limit: 25,
    });
    expect(parseDiscoveryCommand("What is the outreach status?")).toBeNull();
  });
});

describe("email unsubscribe tokens", () => {
  it("signs normalized recipient addresses and rejects tampered tokens", () => {
    const token = createEmailUnsubscribeToken("Lead@Example.com", "test-secret");
    expect(verifyEmailUnsubscribeToken("lead@example.com", token, "test-secret")).toBe(true);
    expect(verifyEmailUnsubscribeToken("other@example.com", token, "test-secret")).toBe(false);
    expect(verifyEmailUnsubscribeToken("lead@example.com", `${token.slice(1)}0`, "test-secret")).toBe(
      false,
    );
    expect(emailSuppressionKey("Lead@Example.com")).toBe(
      emailSuppressionKey("lead@example.com"),
    );
  });
});
