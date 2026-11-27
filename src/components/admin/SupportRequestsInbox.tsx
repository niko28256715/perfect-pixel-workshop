import { useCallback, useEffect, useState } from "react";
import { LifeBuoy, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { adminListAgencySupportTickets } from "@/lib/platform.functions";

type SupportTicket = Awaited<ReturnType<typeof adminListAgencySupportTickets>>[number];

export function SupportRequestsInbox() {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadTickets = useCallback(async () => {
    try {
      const nextTickets = await adminListAgencySupportTickets();
      setTickets(nextTickets);
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load support requests.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTickets();
    const intervalId = window.setInterval(() => void loadTickets(), 10_000);
    return () => window.clearInterval(intervalId);
  }, [loadTickets]);

  return (
    <section className="bento-tile space-y-3 p-4" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <LifeBuoy className="h-4 w-4" />
            Support &amp; Custom Requests
          </h2>
          <p className="text-[11px] text-[#A1A1AA]">
            Agency issue reports and feature requests · refreshes every 10 seconds
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={loading}
          onClick={() => void loadTickets()}
          className="border-[#222222] bg-[#050505] text-white"
        >
          <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-[#7F1D1D] bg-[#1C0B0B] p-3 text-xs text-[#FCA5A5]"
        >
          {error}
        </p>
      ) : tickets.length === 0 ? (
        <p className="rounded-lg border border-[#222222] bg-[#050505] p-3 text-xs text-[#A1A1AA]">
          {loading ? "Loading support requests…" : "No support requests have been submitted."}
        </p>
      ) : (
        <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
          {tickets.map((ticket) => (
            <article
              key={ticket.id}
              className="rounded-lg border border-[#222222] bg-[#050505] p-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-white">{ticket.subject}</h3>
                  <p className="mt-0.5 text-[10px] text-[#A1A1AA]">
                    {ticket.agency_name} · {ticket.category.replace(/_/g, " ")}
                  </p>
                </div>
                <span className="font-mono text-[10px] text-[#A1A1AA]">
                  {new Date(ticket.created_at).toLocaleString()}
                </span>
              </div>
              <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed text-[#D4D4D8]">
                {ticket.content}
              </p>
              <p className="mt-2 font-mono text-[10px] uppercase tracking-wide text-[#A1A1AA]">
                {ticket.status.replace(/_/g, " ")}
              </p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
