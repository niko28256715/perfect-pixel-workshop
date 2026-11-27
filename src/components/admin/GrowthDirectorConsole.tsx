import { Megaphone, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { speakNikoReply } from "@/lib/niko-brain-client";
import { PushToTalk } from "@/components/agency/PushToTalk";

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
          <span className="text-foreground">$2,500 &amp; Batches -&gt; WhatsApp +94759700966</span>
        </div>
      </div>

      <PushToTalk
        agentName="Growth Director"
        agencyName="Niko"
        voiceMode="growth_director"
        stats={JSON.stringify({ accountsCount, prospectsCount, unreadReplies })}
      />
    </section>
  );
}
