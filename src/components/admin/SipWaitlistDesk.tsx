import { useCallback, useEffect, useState } from "react";
import { MessageCircle, Phone, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  getSipWaitlistEntries,
  SIP_WAITLIST_STATUSES,
  updateSipWaitlistStatus,
  type SipWaitlistEntry,
  type SipWaitlistStatus,
} from "@/lib/sip-waitlist.functions";
import { cn } from "@/lib/utils";

function formatWhatsappHref(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 7) return null;
  return `https://wa.me/${digits}`;
}

function formatTelHref(phone: string): string | null {
  const cleaned = phone.replace(/[^\d+]/g, "");
  if (cleaned.replace(/\D/g, "").length < 7) return null;
  return `tel:${cleaned}`;
}

const STATUS_BADGE_CLASS: Record<string, string> = {
  pending: "border-[#27272A] bg-[#050505] text-white",
  contacted: "border-white/40 bg-[#050505] text-white",
  provisioned: "border-white bg-white font-semibold text-[#050505]",
  archived: "border-[#27272A] bg-[#050505] text-[#A1A1AA]",
};

export function SipWaitlistDesk() {
  const [entries, setEntries] = useState<SipWaitlistEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await getSipWaitlistEntries();
      setEntries(Array.isArray(res?.entries) ? res.entries : []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not load SIP waitlist.";
      setLoadError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleStatusChange = async (id: string, status: SipWaitlistStatus) => {
    setUpdatingId(id);
    try {
      const res = await updateSipWaitlistStatus({ data: { id, status } });
      if (res?.entry) {
        setEntries((prev) => prev.map((item) => (item.id === id ? res.entry : item)));
      }
      toast.success(`SIP waitlist status updated to ${status}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update status.");
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <section
      aria-label="SIP Lending Waitlist Desk"
      className="rounded-2xl border border-[#27272A] bg-[#0E0E10] p-5 text-white"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-white">
              SIP Lending Waitlist · {entries.length}
            </h3>
            <span className="rounded-md border border-[#27272A] bg-[#050505] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]">
              Managed SIP Queue
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#A1A1AA]">
            Agencies requesting managed SIP lending &amp; priority launch discount notifications.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={loading}
          onClick={() => void load()}
          className="h-8 gap-1.5 border-[#27272A] bg-[#050505] text-xs text-white hover:bg-[#161618]"
        >
          <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
          Refresh
        </Button>
      </div>

      {loadError && entries.length === 0 ? (
        <p className="rounded-xl border border-[#27272A] bg-[#050505] p-3 text-xs text-[#A1A1AA]">
          {loadError}
        </p>
      ) : entries.length === 0 ? (
        <p className="rounded-xl border border-[#27272A] bg-[#050505] p-4 text-xs text-[#A1A1AA]">
          No agencies queued on the SIP Lending Waitlist yet.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#27272A] bg-[#050505]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#27272A] font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]">
              <tr>
                <th className="p-3">Agency Name</th>
                <th className="p-3">Contact Info</th>
                <th className="p-3">Desired Lines</th>
                <th className="p-3">Provider</th>
                <th className="p-3">Submitted</th>
                <th className="p-3">Status</th>
                <th className="p-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#27272A]">
              {entries.map((entry) => {
                const waHref = formatWhatsappHref(entry.phone);
                const telHref = formatTelHref(entry.phone);
                return (
                  <tr key={entry.id} className="hover:bg-[#0E0E10]/70">
                    <td className="p-3 align-top">
                      <div className="font-semibold text-white">{entry.agency_name}</div>
                      {entry.contact_name ? (
                        <div className="mt-0.5 text-[11px] text-[#A1A1AA]">
                          {entry.contact_name}
                        </div>
                      ) : null}
                    </td>
                    <td className="p-3 align-top font-mono text-[11px]">
                      <div className="text-white">{entry.email}</div>
                      <div className="mt-0.5 text-[#A1A1AA]">{entry.phone}</div>
                    </td>
                    <td className="p-3 align-top font-mono tabular-nums text-white">
                      {entry.desired_lines.toLocaleString()} lines
                    </td>
                    <td className="p-3 align-top text-[#A1A1AA]">
                      {entry.current_telephony_provider || "None specified"}
                    </td>
                    <td className="p-3 align-top font-mono text-[11px] text-[#A1A1AA]">
                      {new Date(entry.created_at).toLocaleDateString()}
                    </td>
                    <td className="p-3 align-top">
                      <div className="flex flex-col gap-1.5">
                        <span
                          className={cn(
                            "inline-flex w-fit items-center rounded-md border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider",
                            STATUS_BADGE_CLASS[entry.status] ?? STATUS_BADGE_CLASS["pending"],
                          )}
                        >
                          {entry.status}
                        </span>
                        <select
                          aria-label={`Status for ${entry.agency_name}`}
                          value={entry.status}
                          disabled={updatingId === entry.id}
                          onChange={(e) =>
                            void handleStatusChange(entry.id, e.target.value as SipWaitlistStatus)
                          }
                          className="h-7 rounded-md border border-[#27272A] bg-[#0E0E10] px-2 font-mono text-[10px] text-white"
                        >
                          {SIP_WAITLIST_STATUSES.map((statusOption) => (
                            <option key={statusOption} value={statusOption}>
                              {statusOption}
                            </option>
                          ))}
                        </select>
                      </div>
                    </td>
                    <td className="p-3 align-top">
                      <div className="flex flex-wrap gap-1.5">
                        {waHref ? (
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-[#27272A] bg-[#0E0E10] px-2.5 py-1.5 text-[11px] font-medium text-white hover:border-white/50 hover:bg-[#161618] whitespace-nowrap"
                          >
                            <MessageCircle className="h-3 w-3" />
                            Contact via WhatsApp
                          </a>
                        ) : null}
                        {telHref ? (
                          <a
                            href={telHref}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#27272A] bg-[#0E0E10] px-2.5 py-1.5 text-[11px] font-medium text-[#A1A1AA] hover:border-white/50 hover:text-white whitespace-nowrap"
                          >
                            <Phone className="h-3 w-3" />
                            Phone
                          </a>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
