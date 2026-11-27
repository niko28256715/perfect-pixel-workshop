import { useEffect, useRef, useState, type FormEvent } from "react";
import { Bot, Send, Volume2, Lightbulb } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { playAssistantVoice } from "@/lib/play-voice";
import { setState } from "@/lib/store";
import { invokeNikoBrain } from "@/lib/niko-brain-client";
import { ChatHistoryButton } from "@/components/admin/ChatHistoryButton";
import { appendNikoChatMessage, readNikoChannelTurns } from "@/lib/chat-history";

type Message = { role: "user" | "assistant"; text: string };
const initialClientGreeting = (agencyName: string) =>
  `Hello, I'm the neutral Niko Desk Co-Pilot for ${agencyName}. I can help review campaign pacing, TCPA/DNC diagnostics, closer coverage, and the 3-second transfer-whisper workflow.`;

export function ClientCompanion({
  agencyName,
  tenantId,
  calls,
  transfers,
  queued,
  script,
  activeLines,
  campaignStatus,
}: {
  agencyName: string;
  tenantId: string;
  calls: number;
  transfers: number;
  queued?: number;
  script: string;
  activeLines: number;
  campaignStatus: string;
}) {
  const channel = `client_copilot_${tenantId}` as const;
  const transcriptRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"chat" | "strategy">("chat");
  const [messages, setMessages] = useState<Message[]>([
    {
      role: "assistant",
      text: initialClientGreeting(agencyName),
    },
  ]);
  const [draft, setDraft] = useState("");
  const [propTitle, setPropTitle] = useState("");
  const [propDetail, setPropDetail] = useState("");
  const [propCategory, setPropCategory] = useState<
    "rate_creep" | "deductible_opt" | "mileage_bridge" | "compliance_audit" | "general"
  >("general");

  const [thinking, setThinking] = useState(false);

  useEffect(() => {
    const transcript = transcriptRef.current;
    if (transcript) transcript.scrollTop = transcript.scrollHeight;
  }, [messages]);

  useEffect(() => {
    try {
      const saved = readNikoChannelTurns(channel);
      if (saved.length > 0) {
        setMessages(saved.slice(-60).map(({ role, content }) => ({ role, text: content })));
      } else {
        appendNikoChatMessage(channel, "assistant", initialClientGreeting(agencyName));
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load saved chat history.");
    }
  }, [agencyName, channel]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const question = draft.trim();
    if (!question || thinking) return;
    const next: Message[] = [...messages, { role: "user", text: question }];
    setMessages(next);
    try {
      appendNikoChatMessage(channel, "user", question);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save this chat message.");
    }
    setDraft("");
    setThinking(true);
    try {
      const { reply } = await invokeNikoBrain({
        mode: "client_copilot",
        context: `Agency: ${agencyName}. Active lines: ${activeLines}. Campaign status: ${campaignStatus}. Calls: ${calls}. Transfers: ${transfers}. Queued leads: ${queued ?? "unknown"}. Approved opener: ${script}. Help the manager review eligible lead diagnostics, campaign pacing, closer staffing, and the pre-transfer whisper process. When asked to launch, assess readiness and point to the campaign launch control; never treat missing consent or unverified DNC status as cleared, or claim a wave started without confirmation.`,
        messages: next.slice(-20).map((m) => ({ role: m.role, content: m.text })),
      });
      setMessages((current) => [...current, { role: "assistant", text: reply }]);
      try {
        appendNikoChatMessage(channel, "assistant", reply);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not save the assistant reply.");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The assistant is unavailable right now.");
    } finally {
      setThinking(false);
    }
  };

  const submitStrategy = (event: FormEvent) => {
    event.preventDefault();
    if (!propTitle.trim() || !propDetail.trim()) {
      toast.error("Strategy title and detail are required.");
      return;
    }
    setState((s) => ({
      ...s,
      proposals: [
        {
          id: `prop-${Date.now()}`,
          title: `[${agencyName}] ${propTitle.trim()}`,
          detail: propDetail.trim(),
          category: propCategory,
          status: "pending",
          at: new Date().toISOString(),
        },
        ...s.proposals,
      ],
    }));
    toast.success("Strategy requirement submitted to Master Super-Admin review queue.");
    setPropTitle("");
    setPropDetail("");
    setMode("chat");
  };

  return (
    <section
      className="rounded-xl border border-[#222222] bg-[#0E0E10] p-4 text-white"
      aria-label="Client companion"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#222222] pb-3">
        <div className="flex items-center gap-2">
          <div className="rounded-lg border border-[#222222] bg-[#050505] p-2 text-white">
            <Bot className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-white">
              Niko Desk Co-Pilot (Manager Assistant)
            </h2>
            <p className="text-[10px] text-[#A1A1AA]">
              Neutral workspace guide &amp; strategy intake
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-md border border-[#222222] bg-[#050505] p-0.5 text-[10px]">
            <button
              type="button"
              onClick={() => setMode("chat")}
              className={`rounded px-2 py-1 font-medium transition-colors ${
                mode === "chat" ? "bg-white text-[#050505]" : "text-[#A1A1AA] hover:text-white"
              }`}
            >
              Chat
            </button>
            <button
              type="button"
              onClick={() => setMode("strategy")}
              className={`rounded px-2 py-1 font-medium transition-colors ${
                mode === "strategy" ? "bg-white text-[#050505]" : "text-[#A1A1AA] hover:text-white"
              }`}
            >
              Submit Strategy
            </button>
          </div>
          <span className="rounded-md border border-[#222222] bg-[#050505] px-2 py-1 font-mono text-[9px] text-[#A1A1AA]">
            Neutral assistant voice
          </span>
          <ChatHistoryButton channel={channel} />
        </div>
      </div>

      {mode === "chat" ? (
        <>
          <div
            ref={transcriptRef}
            className="max-h-56 space-y-2 overflow-y-auto pr-1"
            aria-live="polite"
          >
            {messages.map((message, index) => (
              <div
                key={`${message.role}-${index}`}
                className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[90%] rounded-xl px-3 py-2 text-xs leading-relaxed ${
                    message.role === "user"
                      ? "border border-[#222222] bg-[#161618] text-white"
                      : "border border-[#222222] bg-[#050505] text-[#A1A1AA]"
                  }`}
                >
                  {message.text}
                  {message.role === "assistant" && (
                    <button
                      type="button"
                      aria-label="Play companion response"
                      onClick={() => void playAssistantVoice(message.text)}
                      className="ml-2 inline-flex align-middle text-white hover:text-[#A1A1AA]"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          <form onSubmit={submit} className="mt-3 flex gap-2">
            <Input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Ask about stats or the script…"
              aria-label="Ask the companion"
              className="h-9 border-[#222222] bg-[#050505] text-xs text-white placeholder:text-[#A1A1AA]"
            />
            <Button
              type="submit"
              size="icon"
              className="h-9 w-9 shrink-0 bg-white text-[#050505] hover:bg-neutral-200"
              aria-label="Send message"
            >
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </>
      ) : (
        <form onSubmit={submitStrategy} className="space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-medium text-white">
            <Lightbulb className="h-3.5 w-3.5 text-white" />
            Submit Carrier Note or Strategy Requirement to Super-Admin
          </div>
          <Input
            required
            placeholder="Strategy Title (e.g. Mutual of Omaha Term Rate Exception)"
            value={propTitle}
            onChange={(e) => setPropTitle(e.target.value)}
            className="border-[#222222] bg-[#050505] text-xs text-white placeholder:text-[#A1A1AA]"
          />
          <Textarea
            required
            placeholder="Detail / Carrier Notes / Objection Strategy..."
            value={propDetail}
            onChange={(e) => setPropDetail(e.target.value)}
            className="h-20 border-[#222222] bg-[#050505] text-xs text-white placeholder:text-[#A1A1AA]"
          />
          <div className="flex items-center justify-between gap-2">
            <select
              value={propCategory}
              onChange={(e) =>
                setPropCategory(
                  e.target.value as
                    | "rate_creep"
                    | "deductible_opt"
                    | "mileage_bridge"
                    | "compliance_audit"
                    | "general",
                )
              }
              className="rounded-md border border-[#222222] bg-[#050505] px-2 py-1.5 text-xs text-white"
            >
              <option value="general">General Strategy</option>
              <option value="rate_creep">Rate Creep & Renewal</option>
              <option value="deductible_opt">Deductible Optimization</option>
              <option value="mileage_bridge">Mileage & Usage Bridge</option>
              <option value="compliance_audit">Compliance Audit Note</option>
            </select>
            <Button
              type="submit"
              size="sm"
              className="bg-white text-xs font-semibold text-[#050505] hover:bg-neutral-200"
            >
              Send to Admin Queue
            </Button>
          </div>
        </form>
      )}

      <p className="mt-2 text-[10px] text-[#A1A1AA]">
        Submitted strategies are reviewed live by Master Super-Admin.
      </p>
    </section>
  );
}
