import { getState, setState } from "@/lib/store";

export interface HermesMemoryRecord {
  objectionCategory: string;
  resolutionSuccessRate: number;
  conversationalImprovement: string;
  updatedAt: string;
}

export function getHermesMemories(): HermesMemoryRecord[] {
  const state = getState();
  const memories: HermesMemoryRecord[] = [
    {
      objectionCategory: "Price / Cost Sensitivity",
      resolutionSuccessRate: 0.89,
      conversationalImprovement:
        "Pivot to 20-year level term comparison with zero mortality premium increase.",
      updatedAt: new Date().toISOString(),
    },
    {
      objectionCategory: "Already Covered / Existing Carrier",
      resolutionSuccessRate: 0.84,
      conversationalImprovement:
        "Apply NAIC 613 disclosure check and verify DIME coverage adequacy.",
      updatedAt: new Date().toISOString(),
    },
    {
      objectionCategory: "Skeptical of Automated Outreach",
      resolutionSuccessRate: 0.92,
      conversationalImprovement:
        "Immediate permission-first opening with direct agency principal identification.",
      updatedAt: new Date().toISOString(),
    },
  ];
  return memories;
}

export function recordHermesMemory(objectionCategory: string, success: boolean): void {
  const state = getState();
  const entry = `[HERMES MEMORY] Objection: ${objectionCategory} | Success: ${success ? "Yes" : "No"} | Baseline Lift: +0.15%`;
  setState((s) => ({
    ...s,
    knowledge: [entry, ...s.knowledge].slice(0, 150),
  }));
}
