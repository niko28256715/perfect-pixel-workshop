import { useState, type FormEvent } from "react";
import { CheckCircle2, LifeBuoy, Loader2, Send, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { invokeNikoBrain } from "@/lib/niko-brain-client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export function SupportWidget({
  agencyName,
  userId,
  stats,
}: {
  agencyName?: string | undefined;
  userId?: string | undefined;
  stats?: string | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<"problem" | "question" | "idea">("question");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [conciergeReply, setConciergeReply] = useState<string | null>(null);
  const [savedTicketId, setSavedTicketId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmedMessage = message.trim();
    const trimmedSubject =
      subject.trim() || `${category.charAt(0).toUpperCase() + category.slice(1)} Inquiry`;
    if (!trimmedMessage) {
      setErrorMsg("Enter a message before submitting.");
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    try {
      const resolvedUserId = userId || (await supabase.auth.getUser()).data.user?.id || undefined;
      const resolvedAgency = agencyName?.trim() || "Agency Workspace";

      if (resolvedUserId) {
        const { data, error } = await supabase
          .from("agency_feedback")
          .insert({
            user_id: resolvedUserId,
            agency_name: resolvedAgency,
            category,
            subject: trimmedSubject,
            content: trimmedMessage,
            status: "pending_review",
          })
          .select("id")
          .single();

        if (error) {
          throw new Error(error.message);
        }
        setSavedTicketId(data?.id ?? "logged");
      } else {
        setSavedTicketId("session");
      }

      try {
        const { reply } = await invokeNikoBrain({
          mode: "client_copilot",
          context: `Agency support request from ${resolvedAgency}. Visible workspace context: ${stats || "Agency workspace online"}.`,
          messages: [{ role: "user", content: `${trimmedSubject}: ${trimmedMessage}` }],
        });
        setConciergeReply(reply);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "AI support response is unavailable.");
      }

      toast.success("Support ticket saved to executive queue.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not submit support request.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const resetForm = () => {
    setSubject("");
    setMessage("");
    setConciergeReply(null);
    setSavedTicketId(null);
    setErrorMsg(null);
  };

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => setOpen(true)}
        className="h-9 border-[#222222] bg-[#0E0E10] px-3.5 text-xs font-medium text-white hover:bg-[#161618] whitespace-nowrap"
        aria-label="Ask My Agent"
      >
        <LifeBuoy className="mr-1.5 h-3.5 w-3.5 text-white" />
        <span>Ask My Agent</span>
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          aria-label="Agency support and AI concierge"
          className="max-w-md border-[#222222] bg-[#0E0E10] p-6 text-white"
        >
          <DialogHeader>
            <DialogTitle className="text-base font-semibold text-white">
              Agency Support &amp; Desk
            </DialogTitle>
            <DialogDescription className="text-xs text-[#A1A1AA]">
              Instant Niko guidance · Synced to Super-Admin Feedback Desk
            </DialogDescription>
          </DialogHeader>

          {conciergeReply ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-[#222222] bg-[#050505] p-3 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-white">
                  <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                  <span>Ticket Logged ({savedTicketId?.slice(0, 8) || "queued"})</span>
                </div>
                <p className="mt-1 text-[11px] text-[#A1A1AA]">
                  Visible in Super-Admin Feedback Desk for follow-up.
                </p>
              </div>

              <div className="space-y-1.5 rounded-xl border border-[#222222] bg-[#050505] p-3 text-xs">
                <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]">
                  <Sparkles className="h-3 w-3 text-white" />
                  Niko Instant Guidance
                </div>
                <p className="leading-relaxed text-white">{conciergeReply}</p>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={resetForm}
                className="w-full border-[#222222] bg-[#050505] text-xs text-white hover:bg-[#161618]"
              >
                Ask Another Question
              </Button>
            </div>
          ) : (
            <form onSubmit={(e) => void submit(e)} className="space-y-3">
              <label className="block text-xs text-[#A1A1AA]">
                Category
                <select
                  value={category}
                  onChange={(event) => setCategory(event.target.value as typeof category)}
                  className="mt-1 h-9 w-full rounded-md border border-[#222222] bg-[#050505] px-3 text-xs text-white"
                >
                  <option value="question">Question</option>
                  <option value="problem">Technical Issue</option>
                  <option value="idea">Feature / Playbook Idea</option>
                </select>
              </label>
              <Input
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
                placeholder="Subject (e.g. SIP Caller ID or 10-Transfer Quota)"
                maxLength={120}
                className="border-[#222222] bg-[#050505] text-xs text-white"
              />
              <Textarea
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                placeholder="Ask Niko a setup question or report an issue…"
                rows={4}
                maxLength={2000}
                className="border-[#222222] bg-[#050505] text-xs text-white"
              />
              {errorMsg && (
                <p role="alert" className="text-[11px] text-[#EF4444]">
                  {errorMsg}
                </p>
              )}
              <Button
                type="submit"
                disabled={busy}
                className="w-full gap-2 bg-white font-semibold text-[#050505] hover:bg-neutral-200"
                size="sm"
              >
                {busy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                {busy ? "Routing Request…" : "Send & Get Instant Answer"}
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
