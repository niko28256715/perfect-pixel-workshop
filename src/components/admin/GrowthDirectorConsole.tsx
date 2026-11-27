import { Megaphone, Volume2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { adminOutreachAction } from "@/lib/platform.functions";
import { invokeNikoBrain, speakNikoReply } from "@/lib/niko-brain-client";
import { sendGrowthDirectorEmail } from "@/lib/growth-email.functions";
import { PushToTalk } from "@/components/agency/PushToTalk";

export function extractEmailCommand(message: string): string | null {
  const isExplicitEmailCommand =
    /^\s*(?:please\s+)?send\b/i.test(message) || /^\s*(?:please\s+)?email\s+to\b/i.test(message);
  if (!isExplicitEmailCommand || !/\bemail\b/i.test(message)) return null;
  const recipientClause = message.match(
    /\b(?:send\s+(?:an?\s+)?email\s+to|send\s+to|email\s+to)\s+([\s\S]+)/i,
  )?.[1];
  if (!recipientClause) return null;
  const candidate = recipientClause
    .split(/\b(?:about|saying|subject|with message|with the message)\b/i)[0]
    ?.replace(/\s+(?:please|now|thanks)[.!?]*$/i, "")
    .replace(/\b(?:at|at sign)\b/gi, "@")
    .replace(/\b(?:dot|period)\b/gi, ".")
    .replace(/\s*@\s*/g, "@")
    .replace(/\s*\.\s*/g, ".")
    .replace(/\s+/g, "")
    .replace(/[;,!?]+$/g, "");
  const match = candidate?.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i);
  return match?.[0]?.toLowerCase() ?? null;
}

function isEmailSendIntent(message: string): boolean {
  return /^\s*(?:please\s+)?(?:send|email)\b/i.test(message) && /\bemail\b/i.test(message);
}

export function parseDiscoveryCommand(message: string): { query: string; limit: number } | null {
  const match = message.match(/^\s*(?:please\s+)?(?:find|discover|hunt|scrape)\b([\s\S]*)$/i);
  if (!match) return null;
  const request = match[1]?.trim() ?? "";
  const requestedLimit = Number(request.match(/\b(\d{1,3})\b/)?.[1] ?? 6);
  const limit = Math.max(1, Math.min(25, requestedLimit));
  const query = request
    .replace(/\b\d{1,3}\b/, "")
    .replace(/\b(?:insurance\s+)?agencies\b/gi, "")
    .replace(/\bprospects?\b/gi, "")
    .replace(/^(?:in|for|near)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();
  return { query: `${query || "U.S. insurance"} insurance agencies`, limit };
}

export function GrowthDirectorConsole({
  accountsCount,
  prospectsCount,
  unreadReplies,
}: {
  accountsCount: number;
  prospectsCount: number;
  unreadReplies: number;
}) {
  return (
    <section className="border-b border-border py-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Megaphone className="h-4 w-4 text-foreground" />
          <h3 className="text-sm font-semibold text-foreground">
            Niko Growth &amp; Outreach Director
          </h3>
          <span className="font-mono text-[10px] text-muted-foreground">
            Dedicated Marketing Brain · Distinct from Niko Master Core
          </span>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() =>
            void speakNikoReply(
              "Growth and Outreach Director online. Segmenting Solo Brokers, Small Agencies, and Large IMOs across our 11 aged Gmail accounts and escalating conversions to Master Brain.",
              "growth_director",
            )
          }
          className="h-7 text-[11px]"
        >
          <Volume2 className="mr-1.5 h-3.5 w-3.5" />
          Preview Voice
        </Button>
      </div>

      <div className="grid gap-2 sm:grid-cols-3 text-[11px] font-mono">
        <div className="rounded-lg border border-border bg-background/60 px-3 py-2 text-muted-foreground">
          Segments:{" "}
          <span className="text-foreground">Solo Brokers · Small Agencies · Large IMOs</span>
        </div>
        <div className="rounded-lg border border-border bg-background/60 px-3 py-2 text-muted-foreground">
          Outreach Pool:{" "}
          <span className="text-foreground">
            Up to 11 configured Gmail · LinkedIn / IG / TikTok
          </span>
        </div>
        <div className="rounded-lg border border-border bg-background/60 px-3 py-2 text-muted-foreground">
          Escalation:{" "}
          <span className="text-foreground">
            $2,500 &amp; Batches -&gt; Admin WhatsApp +94741520966 · Niko SIM +94759700966
          </span>
        </div>
      </div>

      <PushToTalk
        agentName="Growth Director"
        agencyName="Niko"
        voiceMode="growth_director"
        stats={JSON.stringify({ accountsCount, prospectsCount, unreadReplies })}
        inputPlaceholder="Command Growth Director (e.g. 'Find 25 Texas life agencies' or 'Send email to name@agency.com')..."
        onRespond={async (transcript) => {
          const recipient = extractEmailCommand(transcript);
          if (recipient || isEmailSendIntent(transcript)) {
            if (!recipient) {
              toast.error(
                "Provide a valid recipient email address (e.g. send email to name@agency.com).",
              );
              return "Email not sent: I couldn't identify a valid recipient address. Try “send email to name@agency.com.”";
            }
            try {
              const result = await sendGrowthDirectorEmail({ data: { recipient } });
              if (result.alertDelivered) {
                toast.success(
                  `Email dispatched to ${recipient} & WhatsApp alert sent to Super-Admin.`,
                );
              } else {
                toast.success(
                  `Email dispatched to ${recipient} via ${result.sender} (${result.provider}).`,
                );
              }
              return result.alertDelivered
                ? `Sent via Gmail pool to ${recipient} — escalated to Master Brain.`
                : `Sent via Gmail pool to ${recipient}, but WhatsApp escalation failed; notify the Super-Admin from the Outreach panel.`;
            } catch (error) {
              const msg = error instanceof Error ? error.message : "Gmail dispatch failed.";
              toast.error(`Email not sent to ${recipient}: ${msg}`);
              return `Email not sent to ${recipient}: ${msg}`;
            }
          }

          const discovery = parseDiscoveryCommand(transcript);
          if (discovery) {
            const result = await adminOutreachAction({
              data: {
                kind: "discover_agencies",
                query: discovery.query,
                limit: discovery.limit,
              },
            });
            if (!("summary" in result)) {
              throw new Error("Prospect discovery did not return a completion summary.");
            }
            toast.success(result.summary);
            return result.summary;
          }

          const { reply } = await invokeNikoBrain({
            mode: "growth_director",
            context: `Connected Gmail senders: ${accountsCount}. Known prospects: ${prospectsCount}. Unread replies: ${unreadReplies}.`,
            userMessage: transcript,
          });
          return reply;
        }}
      />
    </section>
  );
}
