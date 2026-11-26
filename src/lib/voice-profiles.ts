export const ASSISTANT_VOICE_PROFILES = {
  admin_hermes: { name: "Niko Master Baritone", voice: "onyx", pitch: 0.80, rate: 0.94, scope: "admin" },
  growth_analyst: { name: "Niko Growth & Outreach Director", voice: "echo", pitch: 0.95, rate: 1.05, scope: "admin" },
  growth_director: { name: "Niko Growth & Outreach Director", voice: "echo", pitch: 0.96, rate: 1.04, scope: "admin" },
  demo_roleplay: { name: "Niko Closer Voice", voice: "fable", pitch: 1.02, rate: 1.02, scope: "landing" },
  client_copilot: { name: "Niko Desk Co-Pilot", voice: "nova", pitch: 1, rate: 1, scope: "agency" },
} as const;
export type AssistantVoiceProfile = keyof typeof ASSISTANT_VOICE_PROFILES;

export function canUseAssistantVoice(profile: AssistantVoiceProfile, scope: "admin" | "agency" | "landing") {
  return ASSISTANT_VOICE_PROFILES[profile].scope === scope;
}