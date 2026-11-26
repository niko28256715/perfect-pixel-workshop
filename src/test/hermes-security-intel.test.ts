import { describe, expect, it } from "vitest";
import {
  fetchMarketInsuranceIntel,
  runHermesSystemScan,
  scrubCustomerPII,
} from "@/lib/brain.functions";
import { getState, setAutopilotMode } from "@/lib/store";

describe("Outbound Privacy Barrier & PII Sanitizer", () => {
  it("strictly scrubs phone numbers, emails, VINs, policy numbers, SSNs, credit cards, and addresses", () => {
    const raw = `
Customer: Marcus Vance
Phone: +1 (555) 234-5678
Email: marcus.vance@example.com
Policy: POL-9823412-A
VIN: 1HGCR2F83HA001294
SSN: 123-45-6789
Card: 4111 2222 3333 4444
Address: 742 Evergreen Terrace, Springfield
Please check if Progressive or State Farm has lower rates in FL.
    `;

    const sanitized = scrubCustomerPII(raw);

    // Customer PII must be completely air-gapped
    expect(sanitized).not.toContain("+1 (555) 234-5678");
    expect(sanitized).not.toContain("marcus.vance@example.com");
    expect(sanitized).not.toContain("POL-9823412-A");
    expect(sanitized).not.toContain("1HGCR2F83HA001294");
    expect(sanitized).not.toContain("123-45-6789");
    expect(sanitized).not.toContain("4111 2222 3333 4444");
    expect(sanitized).not.toContain("742 Evergreen Terrace");

    // Redaction tokens must be present
    expect(sanitized).toContain("[REDACTED_PHONE]");
    expect(sanitized).toContain("[REDACTED_EMAIL]");
    expect(sanitized).toContain("[REDACTED_POLICY]");
    expect(sanitized).toContain("[REDACTED_VIN]");
    expect(sanitized).toContain("[REDACTED_FINANCIAL]");
    expect(sanitized).toContain("[REDACTED_ADDRESS]");

    // Market query topics must be preserved
    expect(sanitized).toContain("Progressive");
    expect(sanitized).toContain("State Farm");
    expect(sanitized).toContain("FL");
  });

  it("fetches market insurance intel with verified zero customer data leakage", async () => {
    const result = await fetchMarketInsuranceIntel(
      "Customer John Doe with phone 305-555-0199 asks about State Farm FL rate changes",
    );

    expect(result.sanitizedQuery).not.toContain("305-555-0199");
    expect(result.sanitizedQuery).toContain("[REDACTED_PHONE]");
    expect(result.dataPoints.length).toBeGreaterThan(0);
    expect(result.dataPoints[0]?.carrier).toBe("State Farm");
    expect(result.sourceReferences.length).toBeGreaterThanOrEqual(2);
  });
});

describe("Hermes Autonomous System Scanner & Self-Healing", () => {
  it("scans all 5 critical subsystems and self-heals routine issues", async () => {
    const scan = await runHermesSystemScan({ autoHeal: true });

    expect(scan.subsystems.length).toBe(5);

    const categories = scan.subsystems.map((s) => s.category);
    expect(categories).toContain("ai_engine");
    expect(categories).toContain("speech_tts");
    expect(categories).toContain("tcpa_firewall");
    expect(categories).toContain("storage_sync");
    expect(categories).toContain("sip_trunk");

    // Litigation firewall must be nominal with zero bypass
    const tcpa = scan.subsystems.find((s) => s.category === "tcpa_firewall");
    expect(tcpa?.status).toBe("nominal");
    expect(tcpa?.message).toContain("Litigation firewall secure");

    // Overall status is either healthy or healed
    expect(scan.overallStatus).not.toBe("critical");
  });
});

describe("Autopilot Guard Mode & Out of Office Protection", () => {
  it("engages autopilot mode, records log entry, and preserves away reason", () => {
    setAutopilotMode(true, 48, "Sick leave");

    const state = getState();
    expect(state.isAutopilotActive).toBe(true);
    expect(state.autopilotReason).toBe("Sick leave");
    expect(state.autopilotUntil).toBeDefined();
    expect(state.autopilotLogs.length).toBeGreaterThan(0);

    const latest = state.autopilotLogs[0];
    expect(latest?.event).toContain("Autopilot Guard Mode Activated");

    // Deactivate
    setAutopilotMode(false);
    expect(getState().isAutopilotActive).toBe(false);
  });
});
