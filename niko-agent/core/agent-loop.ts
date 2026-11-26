import fs from "fs";
import path from "path";
import { SkillLoader } from "./skill-loader";
import { FlywheelSyncEngine } from "./flywheel-sync";

export class NikoCoreAgentLoop {
  private skillLoader = new SkillLoader();
  private flywheel = new FlywheelSyncEngine();
  private isRunning = false;
  private cronInterval: NodeJS.Timeout | null = null;

  startAutonomousLoop(intervalMs = 60_000): void {
    if (this.isRunning) return;
    this.isRunning = true;

    this.cronInterval = setInterval(() => {
      this.executeCronCycle();
    }, intervalMs);
  }

  stopAutonomousLoop(): void {
    if (this.cronInterval) clearInterval(this.cronInterval);
    this.isRunning = false;
  }

  private executeCronCycle(): void {
    try {
      // Periodic autonomous evaluation of compliance, telemetry, and lead reclamation
      const memoryPath = path.join(process.cwd(), "niko-agent", "memories", "core-memory.json");
      if (fs.existsSync(memoryPath)) {
        const memory = JSON.parse(fs.readFileSync(memoryPath, "utf-8"));
        memory.lastEvaluatedAt = new Date().toISOString();
        fs.writeFileSync(memoryPath, JSON.stringify(memory, null, 2), "utf-8");
      }
    } catch (err) {
      console.warn("Core agent loop cycle warning:", err);
    }
  }

  recordAgentLearning(payload: Parameters<FlywheelSyncEngine["syncWinningPlaybook"]>[0]): void {
    this.flywheel.syncWinningPlaybook(payload);
  }
}

export const nikoCoreAgent = new NikoCoreAgentLoop();
