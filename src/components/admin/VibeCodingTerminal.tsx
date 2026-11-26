import { useState } from "react";
import { Section } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { runHermesAgentLoop, type HermesThoughtStep } from "@/lib/hermes/agent";
import { Bot, Play, ShieldCheck, Terminal } from "lucide-react";
import { toast } from "sonner";
import { HermesControls } from "./HermesControls";

export function VibeCodingTerminal() {
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<HermesThoughtStep[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);

  const handleExecute = async (e: React.FormEvent) => {
    e.preventDefault();
    const prompt = instruction.trim();
    if (!prompt) return;

    setBusy(true);
    try {
      const step = await runHermesAgentLoop(prompt);
      setHistory((prev) => [step, ...prev]);
      setInstruction("");
      setRefreshKey((k) => k + 1);
      toast.success("Hermes executed autonomous vibe-coding instruction successfully.");
    } catch (err) {
      toast.error(
        `Hermes execution error: ${err instanceof Error ? err.message : "Unknown error"}`,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <HermesControls refreshKey={refreshKey} />
      <Section
        title="Nous Hermes Agent & Vibe-Coding Harness"
        desc="Type natural-language instructions to inspect telemetry, modify runtime parameters, tune sub-agent voices, or patch UI themes live."
      >
        <form onSubmit={handleExecute} className="space-y-4">
          <div className="flex gap-3">
            <div className="relative flex-1">
              <Terminal className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="e.g. 'Set baseline to 8%'  or  'objection Price: Remind them the renewal rate is locked...'"
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                className="pl-10 font-mono text-xs"
              />
            </div>
            <Button type="submit" disabled={busy} className="gap-2 shrink-0">
              <Play className="h-4 w-4" />
              {busy ? "Hermes Reasoning…" : "Execute Hermes Agent"}
            </Button>
          </div>
        </form>

        <div className="mt-6 space-y-4">
          <div className="flex items-center justify-between text-xs font-mono text-muted-foreground border-b pb-2">
            <span>AUDIT LEDGER &amp; REASONING TRACE</span>
            <span className="flex items-center gap-1.5 text-[#A1A1AA]">
              <span className="h-2 w-2 rounded-full bg-[#10B981]" />
              <ShieldCheck className="h-3.5 w-3.5 text-white" /> Hermes-3 Autonomous Engine Active
            </span>
          </div>

          {history.length === 0 ? (
            <div className="rounded-xl border border-dashed p-8 text-center text-xs text-muted-foreground">
              <Bot className="mx-auto h-8 w-8 text-primary/40 mb-2" />
              No instructions executed in this session yet. Type a natural language command above to
              start vibe-coding.
            </div>
          ) : (
            <div className="space-y-4 max-h-[500px] overflow-y-auto pr-2">
              {history.map((step, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border bg-card/70 p-4 space-y-3 font-mono text-xs"
                >
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span className="font-bold text-primary">
                      THOUGHT STEP #{history.length - idx}
                    </span>
                    <span>{new Date().toLocaleTimeString()}</span>
                  </div>
                  <p className="text-foreground/90">{step.thought}</p>

                  {step.action && (
                    <div className="rounded-lg bg-background/80 p-3 border border-border space-y-1">
                      <div className="text-[10px] text-primary uppercase font-bold">
                        Tool Invocation: {step.action.name}
                      </div>
                      <pre className="text-[11px] text-muted-foreground overflow-x-auto">
                        {JSON.stringify(step.action.args, null, 2)}
                      </pre>
                    </div>
                  )}

                  {step.observation && (
                    <div className="rounded-lg bg-[#050505] p-3 border border-[#222222] space-y-1">
                      <div className="text-[10px] text-[#A1A1AA] uppercase font-bold">
                        Observation &amp; Result
                      </div>
                      <p className="text-white text-[11px] whitespace-pre-wrap">
                        {step.observation}
                      </p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </Section>
    </div>
  );
}
