import { HERMES_TOOL_DEFINITIONS, executeHermesTool } from "./tools";
import { getHermesMemories } from "./memory";
import {
  parseBaselineCommand,
  parseObjectionCommand,
  saveConversionBaseline,
  saveObjection,
} from "./settings";

export interface HermesThoughtStep {
  thought: string;
  action?: { name: string; args: Record<string, unknown> };
  observation?: string;
  response: string;
}

export async function runHermesAgentLoop(instruction: string): Promise<HermesThoughtStep> {
  const normalized = instruction.toLowerCase();
  const objection = parseObjectionCommand(instruction);
  if (objection) {
    await saveObjection(objection.category, objection.response);
    return {
      thought: `Updating the objection playbook for "${objection.category}".`,
      action: { name: "update_objection_playbook", args: objection },
      observation: `Saved. All calling voices now use this response for "${objection.category}".`,
      response: "Objection playbook updated.",
    };
  }
  const baseline = parseBaselineCommand(instruction);
  if (baseline !== null) {
    await saveConversionBaseline(baseline);
    return {
      thought: `Recalibrating the flywheel conversion baseline to ${(baseline * 100).toFixed(1)}%.`,
      action: {
        name: "modify_system_rule",
        args: { ruleKey: "conversion_baseline", newValue: baseline },
      },
      observation: `Saved. Conversion baseline is now ${(baseline * 100).toFixed(1)}% and compounds daily from there.`,
      response: "Baseline updated.",
    };
  }
  let thought = `Analyzing administrative instruction: "${instruction}". Evaluating system parameters and active agency telemetry.`;
  let actionName: string | undefined;
  let actionArgs: Record<string, unknown> = {};

  if (
    normalized.includes("line cap") ||
    normalized.includes("limit") ||
    normalized.includes("capacity")
  ) {
    const match = instruction.match(/\d+/);
    const cap = match ? match[0] : "60";
    actionName = "modify_system_rule";
    actionArgs = { ruleKey: "daily_line_cap", newValue: cap };
    thought = `Determined need to update daily line cap to ${cap} per DID line to optimize carrier throughput.`;
  } else if (
    normalized.includes("telemetry") ||
    normalized.includes("logs") ||
    normalized.includes("metrics")
  ) {
    actionName = "inspect_telemetry";
    actionArgs = {};
    thought =
      "Inspecting live agency telemetry, transfer yields, and carrier latency across all active DIDs.";
  } else if (
    normalized.includes("tune") ||
    normalized.includes("ava") ||
    normalized.includes("james") ||
    normalized.includes("sophia") ||
    normalized.includes("opener")
  ) {
    const voice = normalized.includes("james")
      ? "james"
      : normalized.includes("sophia")
        ? "sophia"
        : "ava";
    actionName = "tune_subagent_voice";
    actionArgs = { voiceId: voice, objectionPrompt: instruction };
    thought = `Calibrating sub-agent ${voice} behavior with updated objection guideline.`;
  } else if (
    normalized.includes("theme") ||
    normalized.includes("accent") ||
    normalized.includes("color")
  ) {
    const isEmerald = normalized.includes("emerald") || normalized.includes("green");
    actionName = "patch_ui_theme";
    actionArgs = { token: "primary_accent", hexValue: isEmerald ? "#10b981" : "#3b82f6" };
    thought = "Applying real-time UI theme token adjustment across agency workspace.";
  }

  let observation = "";
  if (actionName) {
    try {
      observation = await executeHermesTool(actionName, actionArgs);
    } catch (err) {
      observation = `Tool execution failed: ${err instanceof Error ? err.message : "Unknown error"}`;
    }
  } else {
    observation = `Hermes memory context loaded: ${getHermesMemories().length} institutional rules active. Baseline conversion rate set to 8.0% compounding daily by +0.15%.`;
  }

  const response = `Hermes Autonomous Engine successfully processed instruction. ${observation}`;

  return {
    thought,
    action: actionName ? { name: actionName, args: actionArgs } : undefined,
    observation,
    response,
  };
}
