import { beforeEach, describe, expect, it } from "vitest";
import {
  appendNikoChatMessage,
  NIKO_CHAT_HISTORY_KEY,
  readNikoChannelTurns,
  readNikoChatHistory,
} from "@/lib/chat-history";

describe("Niko chat history", () => {
  beforeEach(() => {
    window.localStorage.removeItem(NIKO_CHAT_HISTORY_KEY);
  });

  it("persists turns independently by channel", () => {
    appendNikoChatMessage("admin_master", "user", "Review today's numbers.");
    appendNikoChatMessage("growth_subagent", "assistant", "Batch summary is ready.");
    appendNikoChatMessage("client_copilot_tenant-1", "user", "Show my call count.");

    expect(readNikoChannelTurns("admin_master")).toEqual([
      { role: "user", content: "Review today's numbers." },
    ]);
    expect(readNikoChannelTurns("growth_subagent")).toEqual([
      { role: "assistant", content: "Batch summary is ready." },
    ]);
    expect(readNikoChannelTurns("client_copilot_tenant-1")).toHaveLength(1);
    expect(readNikoChatHistory()).toHaveLength(3);
  });

  it("reports invalid stored JSON instead of silently discarding it", () => {
    window.localStorage.setItem(NIKO_CHAT_HISTORY_KEY, "{");

    expect(() => readNikoChatHistory()).toThrow("Saved Niko chat history is unreadable");
  });
});
