import { useEffect, useState } from "react";
import { MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  NIKO_CHAT_HISTORY_EVENT,
  readNikoChatHistory,
  type NikoChatChannel,
  type NikoChatHistoryEntry,
} from "@/lib/chat-history";

const CHANNEL_LABELS: Record<string, string> = {
  admin_master: "Niko Master Brain",
  growth_subagent: "Growth Sub-Agent",
};

function channelLabel(channel: NikoChatChannel): string {
  return CHANNEL_LABELS[channel] ?? `Client Co-Pilot · ${channel.slice("client_copilot_".length)}`;
}

export function ChatHistoryButton({ channel }: { channel?: NikoChatChannel }) {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<NikoChatHistoryEntry[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const reload = () => {
      try {
        setEntries(readNikoChatHistory());
        setError(null);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Could not read saved chat history.");
      }
    };
    reload();
    window.addEventListener(NIKO_CHAT_HISTORY_EVENT, reload);
    window.addEventListener("storage", reload);
    return () => {
      window.removeEventListener(NIKO_CHAT_HISTORY_EVENT, reload);
      window.removeEventListener("storage", reload);
    };
  }, []);

  const visibleEntries = channel ? entries.filter((entry) => entry.channel === channel) : entries;
  const channels = [...new Set(visibleEntries.map((entry) => entry.channel))];

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-label="[Chat History]"
        onClick={() => setOpen(true)}
        className="gap-1.5 border-[#222222] bg-[#050505] text-xs text-white hover:bg-[#161618]"
      >
        <MessageSquare className="h-3.5 w-3.5" />
        [Chat History]
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-hidden border-[#222222] bg-[#0E0E10] text-white">
          <DialogHeader>
            <DialogTitle>[Chat History]</DialogTitle>
            <DialogDescription className="text-[#A1A1AA]">
              Saved transcripts remain in this browser across reloads.
            </DialogDescription>
          </DialogHeader>
          {error ? (
            <p role="alert" className="text-sm text-red-400">
              {error}
            </p>
          ) : visibleEntries.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#A1A1AA]">No saved chat history yet.</p>
          ) : (
            <div className="max-h-[65vh] space-y-5 overflow-y-auto pr-2">
              {channels.map((itemChannel) => (
                <section key={itemChannel} aria-label={channelLabel(itemChannel)}>
                  <h3 className="sticky top-0 mb-2 border-b border-[#222222] bg-[#0E0E10] py-2 text-sm font-semibold">
                    {channelLabel(itemChannel)}
                  </h3>
                  <div className="space-y-2">
                    {visibleEntries
                      .filter((entry) => entry.channel === itemChannel)
                      .map((entry) => (
                        <article key={entry.id} className="rounded-lg border border-[#222222] p-3">
                          <div className="mb-1 flex justify-between gap-3 text-[10px] text-[#A1A1AA]">
                            <span>{entry.role === "user" ? "You" : "Niko"}</span>
                            <time dateTime={entry.createdAt}>
                              {new Date(entry.createdAt).toLocaleString()}
                            </time>
                          </div>
                          <p className="whitespace-pre-wrap text-xs leading-relaxed">
                            {entry.content}
                          </p>
                        </article>
                      ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
