/** Natural neural voices for client sub-agents. The master Niko voice is never listed here. */
export const CLIENT_NEURAL_VOICES = {
  ava: "Zephyr",
  james: "Charon",
  sophia: "Aoede",
  marcus: "Orus",
  elena: "Leda",
} as const;
export type ClientNeuralVoice = keyof typeof CLIENT_NEURAL_VOICES;
/** Dedicated neutral in-app assistant profile; never used for outbound calls or admin speech. */
export const ASSISTANT_NEURAL_VOICE = "Kore";
/** Reserved for the Super-Admin master suite only. */
export const MASTER_NEURAL_VOICE = "Fenrir";
