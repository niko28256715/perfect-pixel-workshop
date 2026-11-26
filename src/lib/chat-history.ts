export type NikoChatChannel = "admin_master" | "growth_subagent" | `client_copilot_${string}`;

export type NikoChatRole = "user" | "assistant";

export interface NikoChatHistoryEntry {
  id: string;
  channel: NikoChatChannel;
  role: NikoChatRole;
  content: string;
  createdAt: string;
}

export const NIKO_CHAT_HISTORY_KEY = "niko_chat_history";
export const NIKO_CHAT_HISTORY_EVENT = "niko:chat-history-updated";

export function readNikoChatHistory(): NikoChatHistoryEntry[] {
  if (typeof window === "undefined") return [];
  const raw = window.localStorage.getItem(NIKO_CHAT_HISTORY_KEY);
  if (!raw) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(
      "Saved Niko chat history is unreadable. Clear its local storage entry to continue.",
    );
  }
  if (!Array.isArray(parsed)) {
    throw new Error("Saved Niko chat history has an invalid format.");
  }

  return parsed.filter(
    (entry): entry is NikoChatHistoryEntry =>
      typeof entry === "object" &&
      entry !== null &&
      typeof entry.id === "string" &&
      typeof entry.channel === "string" &&
      (entry.channel === "admin_master" ||
        entry.channel === "growth_subagent" ||
        entry.channel.startsWith("client_copilot_")) &&
      (entry.role === "user" || entry.role === "assistant") &&
      typeof entry.content === "string" &&
      typeof entry.createdAt === "string",
  );
}

export function appendNikoChatMessage(
  channel: NikoChatChannel,
  role: NikoChatRole,
  content: string,
): NikoChatHistoryEntry {
  if (typeof window === "undefined") {
    throw new Error("Chat history can only be saved in a browser.");
  }
  const entry: NikoChatHistoryEntry = {
    id: crypto.randomUUID(),
    channel,
    role,
    content,
    createdAt: new Date().toISOString(),
  };
  const next = [...readNikoChatHistory(), entry];
  window.localStorage.setItem(NIKO_CHAT_HISTORY_KEY, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent(NIKO_CHAT_HISTORY_EVENT));
  return entry;
}

export function readNikoChannelTurns(
  channel: NikoChatChannel,
): Array<{ role: NikoChatRole; content: string }> {
  return readNikoChatHistory()
    .filter((entry) => entry.channel === channel)
    .map(({ role, content }) => ({ role, content }));
}
