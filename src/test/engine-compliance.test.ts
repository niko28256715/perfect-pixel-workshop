import { afterEach, describe, expect, it, vi } from "vitest";
import type { DIDLine, Lead } from "@/lib/store";
import { resetAll, setState } from "@/lib/store";

vi.mock("@/lib/brain.functions", () => ({
  simulateCall: vi.fn(),
}));

import { simulateCall } from "@/lib/brain.functions";
import { placeCall, selectBestDIDLine } from "@/lib/engine";

afterEach(() => {
  resetAll();
  vi.clearAllMocks();
});

const lead: Lead = {
  id: "tcpa-test-lead",
  name: "Test Prospect",
  phone: "+1 (305) 555-0101",
  email: "",
  group: "Test",
  notes: "",
  voice: "james",
  attempts: 0,
  status: "queued",
  nextCallAt: null,
  createdAt: new Date().toISOString(),
};

const did: DIDLine = {
  id: "did-test",
  number: "+1 (305) 555-0199",
  areaCode: "305",
  state: "FL",
  stateName: "Florida",
  dailyCallsCount: 50,
  maxDailyCalls: 50,
  lastUsedAt: new Date().toISOString(),
  status: "active",
};

describe("engine statutory call guards", () => {
  it("aborts before simulation after three calls in the last 24 hours", async () => {
    const now = Date.now();
    setState((state) => ({
      ...state,
      systemOn: true,
      leads: [lead],
      calls: [1, 2, 3].map((index) => ({
        id: `call-${index}`,
        leadId: lead.id,
        name: lead.name,
        phone: lead.phone,
        fromNumber: did.number,
        voice: "james",
        outcome: "no_answer",
        transcript: "",
        summary: "",
        rejectionReason: "",
        plan: "",
        at: new Date(now - index * 60_000).toISOString(),
        hash: `hash-${index}`,
        linkSent: false,
      })),
    }));

    await expect(placeCall(lead, true)).rejects.toThrow("3-call / 24-hour legal limit");
    expect(simulateCall).not.toHaveBeenCalled();
  });

  it("strictly excludes a DID at the carrier safety cap", () => {
    expect(() => selectBestDIDLine([did], lead.phone)).toThrow(
      "No healthy agency lines are available below the 50-call DID daily cap",
    );
  });
});
