import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Section } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { mask, useStore } from "@/lib/store";
import { speak, VOICES } from "@/lib/voices";

export const Route = createFileRoute("/verification")({
  head: () => ({
    meta: [
      { title: "Verification Ledger · Niko Insurance AI" },
      { name: "description", content: "Masked, tamper-evident ledger of closed win-back deals." },
      { property: "og:title", content: "Verification Ledger · Niko Insurance AI" },
      {
        property: "og:description",
        content: "Masked, tamper-evident ledger of closed win-back deals.",
      },
    ],
  }),
  component: Verification,
});

function Verification() {
  const calls = useStore((s) => s.calls.filter((c) => c.outcome === "interested"));
  const [shown, setShown] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setShown((s) => {
      const n = new Set(s);
      if (n.has(id)) {
        n.delete(id);
      } else {
        n.add(id);
      }
      return n;
    });
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Closed Verification Ledger</h1>
        <p className="text-sm text-muted-foreground">
          Personal data is shielded by default. Reveal one row at a time.
        </p>
      </div>
      <Section title={`${calls.length} verified closes`}>
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="py-2">Name</th>
              <th>Number</th>
              <th>Dialed from</th>
              <th>What they said</th>
              <th>Recording</th>
              <th>Hash</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {calls.length === 0 && (
              <tr>
                <td colSpan={7} className="py-10 text-center text-muted-foreground">
                  No closed deals yet.
                </td>
              </tr>
            )}
            {calls.map((c) => {
              const v = shown.has(c.id);
              return (
                <tr key={c.id} className="border-t align-top">
                  <td className="py-2">{v ? c.name : mask(c.name, 1)}</td>
                  <td className="font-mono text-xs">{v ? c.phone : mask(c.phone)}</td>
                  <td className="font-mono text-xs">{v ? c.fromNumber : mask(c.fromNumber)}</td>
                  <td className="max-w-sm">
                    {v ? c.summary : <span className="select-none blur-sm">{c.summary}</span>}
                  </td>
                  <td>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={!v}
                      onClick={() =>
                        speak(c.voice, c.transcript.replace(/^(Agent|Customer):\s*/gm, ""))
                      }
                    >
                      ▶ {VOICES[c.voice].name}
                    </Button>
                  </td>
                  <td className="font-mono text-xs text-muted-foreground">{c.hash}</td>
                  <td>
                    <Button size="sm" variant="outline" onClick={() => toggle(c.id)}>
                      {v ? "Hide" : "Reveal"}
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Section>
    </div>
  );
}
