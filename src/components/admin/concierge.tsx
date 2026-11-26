import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  HelpCircle,
  MessageCircle,
  MessageSquare,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserCheck,
  Volume2,
  VolumeX,
  X,
  Zap,
} from "lucide-react";
import React, { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { getState, stats, useStore } from "@/lib/store";
import { invokeNikoBrain } from "@/lib/niko-brain-client";
import { cn } from "@/lib/utils";
import { speakTextWithNikoVoice, stopSpeaking } from "@/lib/voices";
import { supabase } from "@/integrations/supabase/client";

interface ConciergeMessage {
  id: string;
  sender: "concierge" | "user" | "admin";
  text: string;
  timestamp: string;
  actionPayload?: {
    type: "status" | "compliance" | "roi" | "second_chance";
    details?: string;
  };
}

export function NikoConciergeWidget() {
  const [isOpen, setIsOpen] = useState(false);
  const [isPlayingAudio, setIsPlayingAudio] = useState<string | null>(null);
  const [messages, setMessages] = useState<ConciergeMessage[]>([
    {
      id: "msg-welcome",
      sender: "concierge",
      text: "Niko Executive Co-Pilot online. I monitor your closer line routing, BYO-SIP latency, NAIC Model 570/613 regulatory firewalls, and EOD performance debits. Select a diagnosis or ask anything.",
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    },
  ]);
  const [inputValue, setInputValue] = useState("");
  const [isSuperAdminTakeover, setIsSuperAdminTakeover] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [mode, setMode] = useState<"chat" | "strategy">("chat");
  const [strategyCategory, setStrategyCategory] = useState<
    "rebuttal_suggestion" | "feature_request" | "niche_update" | "bug_report"
  >("rebuttal_suggestion");
  const [strategySubject, setStrategySubject] = useState("");
  const [strategyContent, setStrategyContent] = useState("");
  const [submittingStrategy, setSubmittingStrategy] = useState(false);

  const activeTenantId = useStore((s) => s.activeTenantId);
  const tenants = useStore((s) => s.tenants) || [];
  const secondChanceQueue = useStore((s) => s.secondChanceQueue) || [];
  const viewMode = useStore((s) => s.viewMode);

  const currentTenant = tenants.find((t) => t.id === activeTenantId) || tenants[0];
  const isLocked = currentTenant?.status === "locked_free_cap";

  const playVoiceResponse = async (msgId: string, text: string) => {
    if (isPlayingAudio === msgId) {
      stopSpeaking();
      setIsPlayingAudio(null);
      return;
    }
    stopSpeaking();
    setIsPlayingAudio(msgId);
    try {
      const spoken = text
        .replace(/[*_#•`]/g, "")
        .replace(/\[.*?\]/g, "")
        .replace(/\p{Extended_Pictographic}/gu, "");
      await speakTextWithNikoVoice(spoken);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to play the voice response.");
    } finally {
      setIsPlayingAudio(null);
    }
  };

  const handleSend = async (userText: string) => {
    if (!userText.trim()) return;
    const nowStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

    const newMsgList: ConciergeMessage[] = [
      ...messages,
      { id: `user-${Date.now()}`, sender: "user", text: userText.trim(), timestamp: nowStr },
    ];
    setMessages(newMsgList);
    setInputValue("");
    setIsThinking(true);

    try {
      const currentState = getState();
      const currentStats = stats(currentState);
      const tenantTransfers = currentState.agencyHandoffs.filter(
        (handoff) =>
          handoff.tenantId === currentTenant?.id || handoff.agencyId === currentTenant?.agencyId,
      ).length;
      const response = await invokeNikoBrain({
        mode: "client_copilot",
        context: `Agency: ${currentTenant?.name || "your agency"}. Calls on this device: ${currentStats.total}. Closed calls: ${currentStats.closed}. Agency handoffs associated with this tenant: ${tenantTransfers}. Approved knowledge: ${currentState.knowledge.slice(0, 100).join("\n")}`,
        messages: newMsgList.slice(-20).map((message) => ({
          role: message.sender === "user" ? "user" : "assistant",
          content: message.text,
        })),
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `concierge-${Date.now()}`,
          sender: "concierge",
          text: response.reply,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Niko could not answer right now.");
    } finally {
      setIsThinking(false);
    }
  };

  const handleStrategySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!strategySubject.trim() || !strategyContent.trim()) {
      toast.error("Subject and requirements are required.");
      return;
    }
    setSubmittingStrategy(true);
    try {
      const user = (await supabase.auth.getUser()).data.user;
      if (!user) throw new Error("Not signed in");
      const { error } = await supabase.from("agency_feedback").insert({
        user_id: user.id,
        agency_name: currentTenant?.name || "Agency Client",
        category: strategyCategory,
        subject: strategySubject.trim(),
        content: strategyContent.trim(),
        status: "pending_review",
      });
      if (error) throw error;
      toast.success("Logged into Master Brain queue for Admin review.");
      setStrategySubject("");
      setStrategyContent("");
      setMode("chat");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to submit strategy requirement.");
    } finally {
      setSubmittingStrategy(false);
    }
  };

  return (
    <>
      {!isOpen && (
        <div className="fixed bottom-5 right-5 z-40">
          <Button
            onClick={() => setIsOpen(true)}
            className="h-12 gap-2 rounded-full px-4 shadow-2xl bg-[#0E0E10] hover:bg-[#161618] text-white font-semibold border border-[#222222] transition-all cursor-pointer"
          >
            <Bot className="h-5 w-5 text-white animate-pulse" />
            <span className="text-xs tracking-wide">Niko Co-Pilot</span>
            <span className="h-2 w-2 rounded-full bg-[#10B981] animate-ping" />
          </Button>
        </div>
      )}

      {isOpen && (
        <div className="fixed bottom-5 right-5 z-50 w-[380px] sm:w-[440px] max-h-[620px] h-[560px] rounded-2xl border border-[#222222] bg-[#050505] shadow-2xl flex flex-col overflow-hidden animate-in fade-in slide-in-from-bottom-6 duration-200">
          <div className="p-3.5 border-b border-[#222222] bg-[#0E0E10] flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-lg bg-[#161618] border border-[#222222] text-white flex items-center justify-center">
                <Bot className="h-4 w-4" />
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <h4 className="text-xs font-bold text-white tracking-wide">Niko Co-Pilot 2.0</h4>
                  <Badge
                    variant="outline"
                    className="inline-flex items-center gap-1 text-[9px] bg-[#161618] text-white border-[#222222] font-mono py-0 px-1.5"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                    Active Telemetry
                  </Badge>
                </div>
                <p className="text-[10px] text-[#A1A1AA]">
                  Autonomous Operations, ROI &amp; WhatsApp Triage
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <div className="flex rounded-lg bg-[#050505] border border-[#222222] p-0.5 text-[10px] mr-1">
                <button
                  type="button"
                  onClick={() => setMode("chat")}
                  className={cn(
                    "px-2 py-1 rounded transition-colors",
                    mode === "chat"
                      ? "bg-white text-[#050505] font-semibold"
                      : "text-[#A1A1AA] hover:text-white",
                  )}
                >
                  Live Co-Pilot
                </button>
                <button
                  type="button"
                  onClick={() => setMode("strategy")}
                  className={cn(
                    "px-2 py-1 rounded transition-colors",
                    mode === "strategy"
                      ? "bg-white text-[#050505] font-semibold"
                      : "text-[#A1A1AA] hover:text-white",
                  )}
                >
                  Submit Strategy
                </button>
              </div>

              {viewMode === "super_admin" && (
                <Button
                  size="sm"
                  variant={isSuperAdminTakeover ? "destructive" : "outline"}
                  onClick={() => {
                    setIsSuperAdminTakeover(!isSuperAdminTakeover);
                    toast.info(
                      isSuperAdminTakeover
                        ? "Exited Super-Admin Takeover mode."
                        : "Super-Admin Takeover active: chatting live as Dilshan.",
                    );
                  }}
                  className="h-6 text-[9px] px-2 border-[#222222] text-white"
                >
                  <UserCheck className="h-3 w-3 mr-1" />
                  {isSuperAdminTakeover ? "Release" : "Takeover"}
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  stopSpeaking();
                  setIsOpen(false);
                }}
                className="h-7 w-7 p-0 text-[#A1A1AA] hover:text-white"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {mode === "chat" ? (
            <>
              <div className="p-2 border-b border-[#222222] bg-[#0E0E10] flex items-center gap-1.5 overflow-x-auto text-[10px] whitespace-nowrap scrollbar-none">
                {isLocked && (
                  <button
                    type="button"
                    onClick={() =>
                      handleSend("How do I add a corporate card to unlock waiting leads?")
                    }
                    className="px-2 py-1 rounded bg-[#050505] hover:bg-[#161618] text-[#EF4444] border border-[#222222] transition-colors shrink-0 font-medium"
                  >
                    🔒 Add Card to Unlock Leads
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    void handleSend(
                      "Summarize my current agency status using the visible telemetry.",
                    )
                  }
                  className="px-2 py-1 rounded bg-[#050505] hover:bg-[#161618] border border-[#222222] text-[#A1A1AA] hover:text-white transition-colors shrink-0"
                >
                  📊 Check Account Status
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleSend("Review the compliance safeguards visible in this workspace.")
                  }
                  className="px-2 py-1 rounded bg-[#050505] hover:bg-[#161618] border border-[#222222] text-[#A1A1AA] hover:text-white transition-colors shrink-0"
                >
                  🛡️ Audit NAIC Compliance
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleSend(
                      "Explain the winback performance and ROI using only visible, verified counters.",
                    )
                  }
                  className="px-2 py-1 rounded bg-[#050505] hover:bg-[#161618] border border-[#222222] text-[#A1A1AA] hover:text-white transition-colors shrink-0"
                >
                  💵 Calculate Agency ROI
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleSend(
                      `Explain the second-chance queue. ${secondChanceQueue.length} entries are visible.`,
                    )
                  }
                  className="px-2 py-1 rounded bg-[#050505] hover:bg-[#161618] border border-[#222222] text-[#A1A1AA] hover:text-white transition-colors shrink-0"
                >
                  ⏳ Explain 48h Elena Queue
                </button>
              </div>

              <div className="flex-1 p-3 space-y-2.5 overflow-y-auto text-xs bg-[#050505]">
                {messages.map((m) => {
                  const isPlayingThis = isPlayingAudio === m.id;
                  return (
                    <div
                      key={m.id}
                      className={cn(
                        "flex flex-col max-w-[88%] rounded-xl p-3 space-y-1.5 transition-all",
                        m.sender === "user"
                          ? "ml-auto bg-white text-[#050505] font-medium rounded-br-none"
                          : m.sender === "admin"
                            ? "mr-auto bg-[#161618] border border-[#222222] text-white rounded-bl-none"
                            : "mr-auto bg-[#0E0E10] border border-[#222222] text-white rounded-bl-none shadow-sm",
                      )}
                    >
                      <div
                        className={cn(
                          "flex items-center justify-between text-[9px] font-mono",
                          m.sender === "user" ? "text-[#050505]/70" : "text-[#A1A1AA]",
                        )}
                      >
                        <span>
                          {m.sender === "user"
                            ? "You"
                            : m.sender === "admin"
                              ? "Dilshan (Super-Admin)"
                              : "Niko Co-Pilot"}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span>{m.timestamp}</span>
                          {m.sender === "concierge" && (
                            <button
                              type="button"
                              onClick={() => playVoiceResponse(m.id, m.text)}
                              className={cn(
                                "flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] border transition-colors",
                                isPlayingThis
                                  ? "bg-white text-[#050505] border-white font-bold"
                                  : "bg-[#161618] text-[#A1A1AA] border-[#222222] hover:text-white",
                              )}
                              title="Listen in Niko's executive baritone voice"
                            >
                              {isPlayingThis ? (
                                <>
                                  <VolumeX className="h-2.5 w-2.5 animate-pulse" />
                                  <span>Stop</span>
                                </>
                              ) : (
                                <>
                                  <Volume2 className="h-2.5 w-2.5 text-white" />
                                  <span>Listen</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="leading-relaxed whitespace-pre-line text-[11px]">{m.text}</p>
                    </div>
                  );
                })}
                {isThinking && (
                  <p role="status" className="text-[11px] text-[#A1A1AA]">
                    Niko is reviewing the agency context…
                  </p>
                )}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSend(inputValue);
                }}
                className="p-2.5 border-t border-[#222222] bg-[#0E0E10] flex items-center gap-2"
              >
                <Input
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  disabled={isThinking}
                  placeholder={
                    isSuperAdminTakeover
                      ? "Chatting live as Super-Admin Dilshan…"
                      : "Ask Niko Co-Pilot or request enterprise pricing…"
                  }
                  className="h-8 text-xs bg-[#050505] border-[#222222] text-white placeholder:text-[#A1A1AA]"
                />
                <Button
                  type="submit"
                  size="sm"
                  disabled={isThinking || !inputValue.trim()}
                  className="h-8 w-8 p-0 shrink-0 bg-white hover:bg-neutral-200 text-[#050505] font-bold"
                >
                  <Send className="h-3.5 w-3.5" />
                </Button>
              </form>
            </>
          ) : (
            <form onSubmit={handleStrategySubmit} className="flex-1 p-4 space-y-3 overflow-y-auto bg-[#050505]">
              <div>
                <h3 className="text-xs font-bold text-white uppercase tracking-wider">
                  Submit Strategy or Requirement
                </h3>
                <p className="text-[11px] text-[#A1A1AA]">
                  Send carrier notes, rebuttal suggestions, or feature requests directly to the
                  Master Super-Admin review queue.
                </p>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-medium text-[#A1A1AA]">Category</label>
                <select
                  value={strategyCategory}
                  onChange={(e) =>
                    setStrategyCategory(
                      e.target.value as
                        "rebuttal_suggestion" | "feature_request" | "niche_update" | "bug_report",
                    )
                  }
                  className="w-full h-8 rounded-md bg-[#0E0E10] border border-[#222222] text-xs text-white px-2"
                >
                  <option value="rebuttal_suggestion">Rebuttal Suggestion</option>
                  <option value="feature_request">Feature Request</option>
                  <option value="niche_update">Niche Update</option>
                  <option value="bug_report">Bug Report</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-medium text-[#A1A1AA]">Subject</label>
                <Input
                  required
                  placeholder="e.g. Mutual of Omaha Term Rate Exception"
                  value={strategySubject}
                  onChange={(e) => setStrategySubject(e.target.value)}
                  className="h-8 text-xs bg-[#0E0E10] border-[#222222] text-white placeholder:text-[#A1A1AA]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-medium text-[#A1A1AA]">
                  Detailed Requirements
                </label>
                <Textarea
                  required
                  placeholder="Provide objection nuance, carrier parameters, or workflow notes..."
                  value={strategyContent}
                  onChange={(e) => setStrategyContent(e.target.value)}
                  className="text-xs bg-[#0E0E10] border-[#222222] text-white placeholder:text-[#A1A1AA] h-28"
                />
              </div>

              <Button
                type="submit"
                disabled={submittingStrategy}
                className="w-full h-9 rounded-full bg-white hover:bg-neutral-200 text-[#050505] font-semibold text-xs"
              >
                {submittingStrategy ? "Submitting to Queue…" : "Submit Requirement to Admin"}
              </Button>
            </form>
          )}
        </div>
      )}
    </>
  );
}
