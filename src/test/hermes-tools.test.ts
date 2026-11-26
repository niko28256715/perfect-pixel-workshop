import { describe, expect, it } from "vitest";
import { executeHermesTool } from "@/lib/brain.functions";

describe("Niko Hermes tool execution", () => {
  it("maps playbook directives and persona tuning to structured admin actions", () => {
    expect(
      executeHermesTool(
        "update_playbook",
        JSON.stringify({
          category: "winback",
          rule: "Ask permission before comparing coverage.",
        }),
        "calls=12",
        3,
      ).action,
    ).toEqual({
      type: "ADD_PLAYBOOK",
      payload: {
        title: "winback playbook update",
        detail: "Ask permission before comparing coverage.",
      },
    });

    expect(
      executeHermesTool(
        "tune_caller_persona",
        JSON.stringify({ voiceId: "ava", style: "calm", objectionHook: "policy history" }),
        "calls=12",
        3,
      ).action,
    ).toEqual({
      type: "TUNE_CALLER_PERSONA",
      payload: { personaId: "ava", tone: "calm", focus: "policy history" },
    });
  });

  it("audits current agency objection telemetry", () => {
    const audit = executeHermesTool(
      "audit_objection_telemetry",
      JSON.stringify({ agencyId: "agency-1", timeRange: "24h" }),
      "calls=12",
      3,
    );
    expect(audit.result).toContain("calls=12");
    expect(audit.action).toEqual({
      type: "TRIGGER_CRITIC",
      payload: { agencyId: "agency-1", timeRange: "24h" },
    });
  });

  it("rejects malformed or unknown tool requests", () => {
    expect(() =>
      executeHermesTool(
        "tune_caller_persona",
        JSON.stringify({ personaId: "marcus", tone: "calm", focus: "policy history" }),
        "",
        0,
      ),
    ).toThrow();
    expect(() => executeHermesTool("unknown", "{}", "", 0)).toThrow(
      "Niko requested an unsupported operation: unknown.",
    );
  });
});
