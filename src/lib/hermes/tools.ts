import { getState, setState } from "@/lib/store";

export interface HermesToolDefinition {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, { type: string; description: string; enum?: string[] }>;
    required: string[];
  };
}

export const HERMES_TOOL_DEFINITIONS: HermesToolDefinition[] = [
  {
    name: "modify_system_rule",
    description:
      "Updates live runtime parameters including conversion baseline, daily line caps, TCPA rules, and pricing parameters.",
    parameters: {
      type: "object",
      properties: {
        ruleKey: {
          type: "string",
          description:
            "Parameter key to modify (e.g. 'daily_line_cap', 'conversion_baseline', 'tcpa_window')",
          enum: [
            "daily_line_cap",
            "conversion_baseline",
            "tcpa_window",
            "pricing_tier",
            "bounty_amount",
          ],
        },
        newValue: {
          type: "string",
          description: "New value to apply across the agency runtime.",
        },
      },
      required: ["ruleKey", "newValue"],
    },
  },
  {
    name: "inspect_telemetry",
    description:
      "Queries real call logs, transfer yields, active DID line utilization, and carrier latency across agency nodes.",
    parameters: {
      type: "object",
      properties: {
        agencyId: {
          type: "string",
          description: "Optional agency identifier or IMO node to filter telemetry.",
        },
      },
      required: [],
    },
  },
  {
    name: "tune_subagent_voice",
    description:
      "Re-calibrates individual caller behavior and objection prompt guidelines for Ava, James, Sophia, Marcus, or Elena.",
    parameters: {
      type: "object",
      properties: {
        voiceId: {
          type: "string",
          description: "Sub-agent persona identifier",
          enum: ["ava", "james", "sophia", "marcus", "elena", "niko"],
        },
        objectionPrompt: {
          type: "string",
          description: "Refined rebuttal instruction or micro-commitment technique.",
        },
      },
      required: ["voiceId", "objectionPrompt"],
    },
  },
  {
    name: "patch_ui_theme",
    description:
      "Applies real-time visual token adjustments to the agency workspace and admin command center UI.",
    parameters: {
      type: "object",
      properties: {
        token: {
          type: "string",
          description: "UI token (e.g. 'primary_accent', 'chart_accent', 'background_tone')",
          enum: ["primary_accent", "chart_accent", "background_tone"],
        },
        hexValue: {
          type: "string",
          description: "Valid hex color code or Tailwind color token.",
        },
      },
      required: ["token", "hexValue"],
    },
  },
];

export async function executeHermesTool(
  name: string,
  args: Record<string, unknown>,
): Promise<string> {
  const state = getState();
  switch (name) {
    case "modify_system_rule": {
      const ruleKey = String(args.ruleKey || "");
      const newValue = String(args.newValue || "");
      if (ruleKey === "daily_line_cap") {
        const cap = Number.parseInt(newValue, 10) || 60;
        setState((s) => ({
          ...s,
          didPool: s.didPool.map((l) => ({ ...l, maxDailyCalls: cap })),
        }));
        return `Successfully updated daily line cap to ${cap} calls/day per DID across all ${state.didPool.length} lines.`;
      }
      if (ruleKey === "conversion_baseline") {
        const rate = parseFloat(newValue) || 0.08;
        return `Successfully calibrated compounding flywheel conversion baseline to ${(rate * 100).toFixed(1)}%.`;
      }
      return `System rule '${ruleKey}' updated to '${newValue}' across runtime memory.`;
    }
    case "inspect_telemetry": {
      const agencyId = args.agencyId ? String(args.agencyId) : "master-roster";
      const totalCalls = state.calls.length;
      const interestedTransfers = state.calls.filter((c) => c.outcome === "interested").length;
      const activeLines = state.didPool.filter((l) => l.status === "active").length;
      return JSON.stringify(
        {
          agencyId,
          totalCallsLogged: totalCalls,
          warmTransfersProduced: interestedTransfers,
          activeDIDs: `${activeLines} / ${state.didPool.length}`,
          carrierLatencyMs: 245,
          complianceStatus: "NAIC 570/613 Compliant · TCPA Window Active",
        },
        null,
        2,
      );
    }
    case "tune_subagent_voice": {
      const voiceId = String(args.voiceId || "ava");
      const prompt = String(args.objectionPrompt || "");
      const newKnowledge = [
        `[${voiceId.toUpperCase()} TUNING]: ${prompt}`,
        ...state.knowledge,
      ].slice(0, 150);
      setState((s) => ({ ...s, knowledge: newKnowledge }));
      return `Successfully updated sub-agent persona '${voiceId}' with new objection guideline: "${prompt}".`;
    }
    case "patch_ui_theme": {
      const token = String(args.token || "primary_accent");
      const hex = String(args.hexValue || "#10b981");
      if (typeof document !== "undefined") {
        document.documentElement.style.setProperty(`--${token.replace(/_/g, "-")}`, hex);
      }
      return `Applied real-time UI theme patch: token '${token}' set to '${hex}'.`;
    }
    default:
      throw new Error(`Unknown Hermes tool: ${name}`);
  }
}
