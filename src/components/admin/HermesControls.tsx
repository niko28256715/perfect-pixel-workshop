import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Section } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  loadHermesSettings,
  loadPlaybook,
  saveConversionBaseline,
  saveObjection,
  type PlaybookEntry,
} from "@/lib/hermes/settings";

export function HermesControls({ refreshKey }: { refreshKey: number }) {
  const [baseline, setBaseline] = useState("8.0");
  const [lift, setLift] = useState(0.0015);
  const [playbook, setPlaybook] = useState<PlaybookEntry[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [newCat, setNewCat] = useState("");
  const [newResp, setNewResp] = useState("");

  const reload = async () => {
    try {
      const s = await loadHermesSettings();
      setBaseline((s.baseline * 100).toFixed(1));
      setLift(s.lift);
      const p = await loadPlaybook();
      setPlaybook(p);
      setDrafts(Object.fromEntries(p.map((e) => [e.id, e.response])));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not load Hermes settings");
    }
  };
  useEffect(() => void reload(), [refreshKey]);

  const run = async (fn: () => Promise<void>, ok: string) => {
    try {
      await fn();
      toast.success(ok);
      await reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
      <Section
        title="Conversion baseline"
        desc={`Compounds +${(lift * 100).toFixed(2)}% per active calling day.`}
      >
        <div className="flex gap-2">
          <Input
            type="number"
            step="0.1"
            min={1}
            max={50}
            value={baseline}
            onChange={(e) => setBaseline(e.target.value)}
            aria-label="Baseline percent"
          />
          <Button
            onClick={() =>
              run(() => saveConversionBaseline(parseFloat(baseline) / 100), "Baseline saved")
            }
          >
            Save
          </Button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Current: {baseline}%</p>
      </Section>
      <Section
        title="Objection playbook"
        desc="What every calling voice says when a prospect raises this objection."
      >
        <div className="space-y-4">
          {playbook.map((e) => (
            <div key={e.id} className="space-y-2 rounded-xl border border-border p-3">
              <div className="text-sm font-semibold text-foreground">{e.category}</div>
              <Textarea
                value={drafts[e.id] ?? ""}
                onChange={(ev) => setDrafts({ ...drafts, [e.id]: ev.target.value })}
                rows={2}
              />
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  run(() => saveObjection(e.category, drafts[e.id] ?? ""), "Response saved")
                }
              >
                Save response
              </Button>
            </div>
          ))}
          <div className="space-y-2 rounded-xl border border-dashed border-border p-3">
            <Input
              placeholder="New objection (e.g. Spouse decides)"
              value={newCat}
              onChange={(e) => setNewCat(e.target.value)}
            />
            <Textarea
              placeholder="How the voice should respond"
              rows={2}
              value={newResp}
              onChange={(e) => setNewResp(e.target.value)}
            />
            <Button
              size="sm"
              onClick={() =>
                run(async () => {
                  await saveObjection(newCat, newResp);
                  setNewCat("");
                  setNewResp("");
                }, "Objection added")
              }
            >
              Add objection
            </Button>
          </div>
        </div>
      </Section>
    </div>
  );
}
