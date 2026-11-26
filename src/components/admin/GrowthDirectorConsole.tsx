import { useState, type FormEvent } from "react";
import { Megaphone, Send, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { invokeNikoBrain, speakNikoReply } from "@/lib/niko-brain-client";

export function GrowthDirectorConsole({
  accountsCount,
  prospectsCount,
  unreadReplies,
}: {
  accountsCount: number;
  prospectsCount: number;
  unreadReplies: number;
}) {
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  const [messages, setMessages] = useState<Array<{ role: "user" | "assistant"; content: string }>>([
    {
      role: "assistant",
      content: `Niko Growth & Outreach Director online (Hermes Executive Analyst voice). Managing ${accountsCount} sender account(s), ${prospectsCount} tracked prospect(s), and ${unreadReplies} unread reply(s). Ask to adjust Gmail/LinkedIn send caps, strip scraped lead noise, tag price_waitlist, or escalate $2,500 conversions.`,
    },
  ]);

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    const text = prompt.trim();
    if (!text || busy) return;
    setPrompt("");
    setBusy(true);
    const nextHistory = [...messages, { role: "user" as const, content: text }];
    setMessages(nextHistory);
    try {
      const res = await invokeNikoBrain({
        mode: "admin_hermes",
        persona: "admin",
        history: messages,
        userMessage: `[Growth & Outreach Director] ${text}`,
        context: `Outreach Accounts: ${accountsCount}, Prospects: ${prospectsCount}, Unread Replies: ${unreadReplies}. Escalate $2,500 conversions to SUPER_ADMIN_WHATSAPP (+94741520966).`,
      });
      setMessages((prev) => [...prev, { role: "assistant", content: res.reply }]);
      if (voiceOn) {
        void speakNikoReply(res.reply, "growth_analyst");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-xl border border-[#222222] bg-[#0E0E10] p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Megaphone className="h-4 w-4 text-white" />
          <h3 className="text-sm font-semibold text-white">Niko Growth &amp; Outreach Director</h3>
          <span className="rounded border border-[#222222] bg-[#050505] px-2 py-0.5 font-mono text-[10px] text-[#A1A1AA]">
            Hermes Executive Analyst Voice
          </span>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setVoiceOn((v) => !v)}
          className="h-7 border-[#222222] bg-[#050505] text-[11px] text-white"
        >
          <Volume2 className="mr-1.5 h-3.5 w-3.5" />
          {voiceOn ? "Voice On" : "Voice Muted"}
        </Button>
      </div>

      <div className="max-h-44 space-y-2 overflow-y-auto rounded-lg border border-[#222222] bg-[#050505] p-3 text-xs">
        {messages.map((m, idx) => (
          <p key={idx} className={m.role === "user" ? "text-[#A1A1AA]" : "text-white"}>
            <span className="font-semibold text-white">
              {m.role === "user" ? "Super-Admin:" : "Growth Director:"}
            </span>{" "}
            {m.content}
          </p>
        ))}
      </div>

      <form onSubmit={handleSend} className="flex items-center gap-2">
        <Input
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Direct Growth Sub-Agent (e.g. 'Audit Gmail pool bounce rate & LinkedIn DM velocity')..."
          disabled={busy}
          className="h-9 border-[#222222] bg-[#050505] text-xs text-white placeholder:text-neutral-600"
        />
        <Button
          type="submit"
          size="sm"
          disabled={busy || !prompt.trim()}
          className="h-9 bg-white px-3 text-xs font-semibold text-[#050505] hover:bg-neutral-200"
        >
          <Send className="h-3.5 w-3.5" />
        </Button>
      </form>
    </section>
  );
}