import { useCallback, useEffect, useState, type FormEvent } from "react";
import { BellRing, Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ALERT_CHANNEL_OPTIONS,
  getAdminAlertPreferences,
  getAgencyAlertPreferences,
  saveAdminAlertPreferences,
  saveAgencyAlertPreferences,
  type AlertChannelOption,
} from "@/lib/alert-preferences.functions";
import { cn } from "@/lib/utils";

interface NotificationChannelsSelectorProps {
  mode: "admin" | "agency";
  agencyId?: string;
  title?: string;
  description?: string;
  onSaved?: (payload: { destination: string; channels: AlertChannelOption[] }) => void;
}

export function NotificationChannelsSelector({
  mode,
  agencyId,
  title,
  description,
  onSaved,
}: NotificationChannelsSelectorProps) {
  const [destination, setDestination] = useState(mode === "admin" ? "+94741520966" : "");
  const [channels, setChannels] = useState<AlertChannelOption[]>(["WhatsApp Message", "SMS"]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);

  const loadPreferences = useCallback(async () => {
    setLoading(true);
    try {
      const prefs =
        mode === "admin"
          ? await getAdminAlertPreferences()
          : await getAgencyAlertPreferences({ data: agencyId ? { agencyId } : {} });
      if (prefs) {
        if (typeof prefs.destination === "string") {
          setDestination(mode === "admin" ? "+94741520966" : prefs.destination);
        }
        if (Array.isArray(prefs.channels) && prefs.channels.length > 0) {
          setChannels(prefs.channels);
        }
        if (prefs.updated_at) setLastSavedAt(prefs.updated_at);
      }
    } catch {
      // Keep defaults cleanly if session/storage isn't hydrated yet
    } finally {
      setLoading(false);
    }
  }, [agencyId, mode]);

  useEffect(() => {
    void loadPreferences();
  }, [loadPreferences]);

  const toggleChannel = (channel: AlertChannelOption) => {
    setChannels((prev) => {
      if (prev.includes(channel)) {
        if (prev.length === 1) {
          toast.error("Select at least one dispatch channel.");
          return prev;
        }
        return prev.filter((item) => item !== channel);
      }
      return [...prev, channel];
    });
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    const cleanedDest = mode === "admin" ? "+94741520966" : destination.trim();
    if (cleanedDest.length < 2) {
      toast.error("Enter a valid phone number, WhatsApp number, or social handle.");
      return;
    }
    if (channels.length === 0) {
      toast.error("Select at least one dispatch channel.");
      return;
    }
    setSaving(true);
    try {
      const saved =
        mode === "admin"
          ? await saveAdminAlertPreferences({
              data: { destination: cleanedDest, channels },
            })
          : await saveAgencyAlertPreferences({
              data: {
                ...(agencyId ? { agencyId } : {}),
                destination: cleanedDest,
                channels,
              },
            });
      setDestination(saved.destination);
      setChannels(saved.channels);
      setLastSavedAt(saved.updated_at ?? new Date().toISOString());
      toast.success(
        mode === "admin"
          ? "Super-Admin alert routing saved."
          : "Closer alert dispatch preferences saved.",
      );
      onSaved?.({ destination: saved.destination, channels: saved.channels });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save alert preferences.");
    } finally {
      setSaving(false);
    }
  };

  const heading =
    title ??
    (mode === "admin"
      ? "Multi-Channel Alert Dispatch (Super-Admin)"
      : "Multi-Channel Closer Alert Dispatch");
  const subtitle =
    description ??
    "Zero API key lock-in: pick your primary contact destination and active notification channels for instant transfers, settlements, and escalations.";
  const channelLabels: Record<AlertChannelOption, string> = {
    "WhatsApp Message": "WhatsApp Message",
    "WhatsApp Call": "WhatsApp Call",
    "Direct Phone Call": "Direct Call",
    SMS: "SMS",
    Telegram: "Telegram",
    "Instagram DM": "IG DM",
    "Facebook Messenger": "Messenger",
  };

  return (
    <section
      aria-label={heading}
      className="rounded-2xl border border-[#27272A] bg-[#0E0E10] p-5 text-white"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <BellRing className="h-4 w-4 text-white" />
            <h3 className="text-sm font-semibold text-white">{heading}</h3>
          </div>
          <p className="text-xs text-[#A1A1AA]">{subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin text-[#A1A1AA]" /> : null}
          {lastSavedAt ? (
            <span className="rounded-md border border-[#27272A] bg-[#050505] px-2 py-0.5 font-mono text-[10px] text-[#A1A1AA]">
              Saved {new Date(lastSavedAt).toLocaleDateString()}
            </span>
          ) : null}
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-4">
        <div>
          <label
            htmlFor={`alert-destination-${mode}`}
            className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-[#A1A1AA]"
          >
            Primary Dispatch Destination
          </label>
          <Input
            id={`alert-destination-${mode}`}
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
            readOnly={mode === "admin"}
            placeholder="+94741520966, @telegram_handle, @ig_handle"
            maxLength={250}
            className="border-[#27272A] bg-[#050505] font-mono text-xs text-white placeholder:text-[#A1A1AA]/60"
          />
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="font-mono text-[11px] uppercase tracking-wider text-[#A1A1AA]">
              Active Dispatch Channels ({channels.length} selected)
            </span>
            <span className="font-mono text-[10px] text-[#A1A1AA]">
              Multi-select enabled · Zero Meta API blocker
            </span>
          </div>
          <div
            role="group"
            aria-label="Notification dispatch channels"
            className="flex flex-wrap gap-2"
          >
            {ALERT_CHANNEL_OPTIONS.map((channel) => {
              const selected = channels.includes(channel);
              return (
                <button
                  key={channel}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => toggleChannel(channel)}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                    selected
                      ? "border-white bg-white font-semibold text-[#050505]"
                      : "border-[#27272A] bg-[#050505] text-[#A1A1AA] hover:border-white/50 hover:text-white",
                  )}
                >
                  {selected ? <Check className="h-3 w-3 shrink-0" /> : null}
                  <span>{channelLabels[channel]}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#27272A] pt-3">
          <p className="text-[11px] text-[#A1A1AA]">
            Routing active to{" "}
            <span className="font-mono text-white">{destination.trim() || "unassigned"}</span> via{" "}
            <span className="text-white">{channels.join(", ")}</span>
          </p>
          <Button
            type="submit"
            size="sm"
            disabled={saving}
            className="bg-white px-4 text-xs font-semibold text-[#050505] hover:bg-neutral-200"
          >
            {saving ? "Saving…" : "Save Alert Preferences"}
          </Button>
        </div>
      </form>
    </section>
  );
}
