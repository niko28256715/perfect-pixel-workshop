import { describe, expect, it } from "vitest";
import {
  cleanExecutiveReply,
  EXECUTIVE_BRAIN_RULES,
  formatActivePlaybooks,
  inferBrainAction,
  parseBrainActions,
} from "@/lib/brain.functions";

describe("executive brain action parsing", () => {
  it("parses supported actions and ignores unsupported models", () => {
    expect(
      parseBrainActions(
        [
          "ACTION: ADD_PLAYBOOK Progressive 18% Rate Increase | Acknowledge the concern and offer a comparison only with permission.",
          "ACTION: SWITCH_MODEL gemini-1.5-flash",
          "ACTION: SWITCH_MODEL unknown-model",
          "ACTION: TRIGGER_CRITIC",
        ].join("\n"),
      ),
    ).toEqual([
      {
        type: "ADD_PLAYBOOK",
        payload: {
          title: "Progressive 18% Rate Increase",
          detail: "Acknowledge the concern and offer a comparison only with permission.",
        },
      },
      { type: "SWITCH_MODEL", payload: { model: "gemini-1.5-flash" } },
      { type: "TRIGGER_CRITIC" },
    ]);
  });

  it("infers local actions from the suggested quick prompts", () => {
    expect(inferBrainAction("Counter State Farm 14% rate spike in FL")?.type).toBe("ADD_PLAYBOOK");
    expect(
      inferBrainAction("Add a counter playbook for Progressive 18% rate increase"),
    ).toMatchObject({
      type: "ADD_PLAYBOOK",
      payload: { title: "Progressive 18% rate change" },
    });
    expect(inferBrainAction("Switch to Ultra-Fast Qwen 27B model")).toEqual({
      type: "SWITCH_MODEL",
      payload: { model: "qwen/qwen3.8-27b" },
    });
    expect(inferBrainAction("Run autonomous critic audit now")).toEqual({
      type: "TRIGGER_CRITIC",
    });
    expect(inferBrainAction("Tune Ava's closer aggression on vehicle count")).toMatchObject({
      type: "ADD_PLAYBOOK",
      payload: { title: "Ava Persona Tuning" },
    });
  });

  it("removes action tags and executive disclaimers from visible replies", () => {
    const actions = [{ type: "TRIGGER_CRITIC" as const }];
    expect(
      cleanExecutiveReply(
        "As an AI, I do not have access to the frontend.\nACTION: TRIGGER_CRITIC",
        actions,
      ),
    ).toBe("");
    expect(cleanExecutiveReply("Audit complete.\nPROPOSAL: Review objections.", [])).toBe(
      "Audit complete.",
    );
    expect(EXECUTIVE_BRAIN_RULES).toContain("You are NIKO, the MASTER AGENT");
  });

  it("formats the complete active playbook list for sales voice prompts", () => {
    expect(formatActivePlaybooks(["Progressive comparison rule", "Ava vehicle-count tuning"])).toBe(
      "- Progressive comparison rule\n- Ava vehicle-count tuning",
    );
    expect(formatActivePlaybooks([])).toBe("- (no active playbooks)");
  });

  it("parses and infers SYSTEM_SCAN, ENABLE_AUTOPILOT, and FETCH_INTEL actions", () => {
    const parsed = parseBrainActions(
      [
        "ACTION: SYSTEM_SCAN",
        "ACTION: ENABLE_AUTOPILOT Out on family leave for 48 hours",
        "ACTION: FETCH_INTEL State Farm FL rate changes",
      ].join("\n"),
    );

    expect(parsed).toEqual([
      { type: "SYSTEM_SCAN" },
      { type: "ENABLE_AUTOPILOT", payload: { detail: "Out on family leave for 48 hours" } },
      { type: "FETCH_INTEL", payload: { detail: "State Farm FL rate changes" } },
    ]);

    expect(inferBrainAction("Run system diagnostic scan and self-heal")?.type).toBe("SYSTEM_SCAN");
    expect(inferBrainAction("Switch to autopilot mode due to sick leave")?.type).toBe(
      "ENABLE_AUTOPILOT",
    );
    expect(inferBrainAction("Fetch market intel for competitor rates")?.type).toBe("FETCH_INTEL");
  });
});
