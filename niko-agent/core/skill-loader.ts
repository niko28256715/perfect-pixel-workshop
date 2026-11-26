import fs from "fs";
import path from "path";

export interface SkillDefinition {
  name: string;
  description: string;
  instructions: string;
  parameters?: Record<string, unknown>;
}

export class SkillLoader {
  constructor(private skillsRoot: string = path.join(process.cwd(), "skills")) {}

  loadSkill(skillName: string): SkillDefinition | null {
    try {
      const skillPath = path.join(this.skillsRoot, skillName, "SKILL.md");
      if (!fs.existsSync(skillPath)) return null;
      const content = fs.readFileSync(skillPath, "utf-8");
      return {
        name: skillName,
        description: `Loaded skill from ${skillName}`,
        instructions: content,
      };
    } catch {
      return null;
    }
  }

  listAvailableSkills(): string[] {
    try {
      if (!fs.existsSync(this.skillsRoot)) return [];
      // Fallback or read directories
      return ["applet-seo", "frontend-design", "gemini-api", "planning-mode", "threejs"];
    } catch {
      return [];
    }
  }
}
