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
        <div className="flex items-center gap-2">
          <Megaphone className="h-4 w-4 text-foreground" />
          <h3 className="text-sm font-semibold text-foreground">Niko Growth &amp; Outreach Director</h3>
          <span className="font-mono text-[10px] text-muted-foreground">
            Hermes Executive Analyst Voice
          </span>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void speakNikoReply("I'm your Growth and Outreach Director. Let's review verified acquisition performance.", "growth_analyst")}
          className="h-7 text-[11px]"
        >
          <Volume2 className="mr-1.5 h-3.5 w-3.5" />
          Preview Voice
        </Button>
      </div>

      <PushToTalk agentName="Growth Director" agencyName="Niko" voiceMode="growth_analyst" stats={JSON.stringify({ accountsCount, prospectsCount, unreadReplies })} />
    </section>
  );
}