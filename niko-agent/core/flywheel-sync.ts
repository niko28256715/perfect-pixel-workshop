import fs from "fs";
import path from "path";

export interface FlywheelSyncPayload {
  agencyId: string;
  winningTranscript: string;
  objectionCategory: string;
  rebuttalUsed: string;
  conversionVector: number;
}

interface MemoryStore {
  globalScriptWeights: Record<string, number>;
  sessions: Array<{
    at: string;
    agencyId: string;
    objectionCategory: string;
    rebuttal: string;
  }>;
  lastEvaluatedAt?: string;
}

export class FlywheelSyncEngine {
  private memoryPath = path.join(process.cwd(), "niko-agent", "memories", "core-memory.json");

  syncWinningPlaybook(payload: FlywheelSyncPayload): void {
    try {
      let memory: MemoryStore = { globalScriptWeights: {}, sessions: [] };
      if (fs.existsSync(this.memoryPath)) {
        memory = JSON.parse(fs.readFileSync(this.memoryPath, "utf-8")) as MemoryStore;
      }

      if (!memory.globalScriptWeights[payload.objectionCategory]) {
        memory.globalScriptWeights[payload.objectionCategory] = 1.0;
      }
      memory.globalScriptWeights[payload.objectionCategory] += payload.conversionVector * 0.1;

      memory.sessions.push({
        at: new Date().toISOString(),
        agencyId: payload.agencyId,
        objectionCategory: payload.objectionCategory,
        rebuttal: payload.rebuttalUsed,
      });

      fs.writeFileSync(this.memoryPath, JSON.stringify(memory, null, 2), "utf-8");
    } catch (err) {
      console.warn("Flywheel sync warning:", err);
    }
  }
}
