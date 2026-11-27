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
import {
  buildSuperAdminWhatsAppReportUrl,
  isSuperAdminWhatsAppReportRequest,
} from "@/lib/admin-whatsapp-report";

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

describe("Super-Admin WhatsApp report action", () => {
  it("recognizes report requests for the admin number and creates a prefilled wa.me link", () => {
    expect(
      isSuperAdminWhatsAppReportRequest("Send a WhatsApp report to +94 741 520 966"),
    ).toBe(true);
    expect(isSuperAdminWhatsAppReportRequest("Send an email report to +94741520966")).toBe(false);

    const url = new URL(buildSuperAdminWhatsAppReportUrl("Fleet report: 12 transfers"));
    expect(url.origin + url.pathname).toBe("https://wa.me/94741520966");
    expect(url.searchParams.get("text")).toBe("Fleet report: 12 transfers");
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
