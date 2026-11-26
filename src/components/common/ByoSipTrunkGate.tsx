import { useState, type FormEvent, type ReactNode } from "react";
import { CheckCircle2, Clock, Radio, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { joinSipWaitlist, saveAgencySipConfig } from "@/lib/sip-waitlist.functions";
import { cn } from "@/lib/utils";

export type SipChoice = "unset" | "yes" | "no";

export interface VerifiedSipTrunk {
  sip_trunk_uri: string;
  sip_trunk_host: string;
  sip_trunk_port: number;
  sip_trunk_username: string;
  sip_trunk_password: string;
}

interface ByoSipTrunkGateProps {
  defaultAgencyName?: string;
  defaultContactName?: string;
  defaultEmail?: string;
  defaultPhone?: string;
  defaultLines?: number;
  persistSipOnServer?: boolean;
  compact?: boolean;
  onSipChoiceChange?: (choice: SipChoice) => void;
  onSipVerified?: (config: VerifiedSipTrunk) => void;
  renderCheckoutAction: (ctx: {
    sipVerified: boolean;
    sipConfig: VerifiedSipTrunk | null;
  }) => ReactNode;
}

function isPublicHostValid(hostOrUri: string): boolean {
  const cleaned = hostOrUri.trim().toLowerCase();
  if (!cleaned) return false;
  const withoutProto =
    cleaned
      .replace(/^sips?:(\/\/)?/i, "")
      .split(";")[0]
      ?.split("/")[0] ?? "";
  const host =
    (withoutProto.includes("@") ? withoutProto.split("@").pop() : withoutProto)?.split(":")[0] ??
    "";
  if (!host || host.length < 3 || !host.includes(".")) return false;
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    /^(?:127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host)
  ) {
    return false;
  }
  return true;
}

export function ByoSipTrunkGate({
  defaultAgencyName = "",
  defaultContactName = "",
  defaultEmail = "",
  defaultPhone = "",
  defaultLines = 100,
  persistSipOnServer = true,
  compact = false,
  onSipChoiceChange,
  onSipVerified,
  renderCheckoutAction,
}: ByoSipTrunkGateProps) {
  const [sipChoice, setSipChoice] = useState<SipChoice>("unset");
  const [sipUri, setSipUri] = useState("");
  const [sipHost, setSipHost] = useState("");
  const [sipPort, setSipPort] = useState("5060");
  const [sipUsername, setSipUsername] = useState("");
  const [sipPassword, setSipPassword] = useState("");
  const [sipSaving, setSipSaving] = useState(false);
  const [verifiedConfig, setVerifiedConfig] = useState<VerifiedSipTrunk | null>(null);

  const [waitlistAgency, setWaitlistAgency] = useState(defaultAgencyName);
  const [waitlistContact, setWaitlistContact] = useState(defaultContactName);
  const [waitlistEmail, setWaitlistEmail] = useState(defaultEmail);
  const [waitlistPhone, setWaitlistPhone] = useState(defaultPhone);
  const [waitlistLines, setWaitlistLines] = useState(String(defaultLines || 100));
  const [waitlistProvider, setWaitlistProvider] = useState("");
  const [waitlistBusy, setWaitlistBusy] = useState(false);
  const [waitlistSubmitted, setWaitlistSubmitted] = useState(false);

  const selectChoice = (choice: SipChoice) => {
    setSipChoice(choice);
    onSipChoiceChange?.(choice);
    if (choice !== "yes") {
      setVerifiedConfig(null);
    }
  };

  const handleVerifySip = async () => {
    const uri = sipUri.trim();
    const host = sipHost.trim();
    const portNum = Number(sipPort) || 5060;
    if (!uri && !host) {
      toast.error("Enter a Carrier SIP URI or SIP Gateway Host.");
      return;
    }
    if (uri && !/^sips?:[^\s]+$/i.test(uri)) {
      toast.error("Carrier SIP URI must start with sip: or sips:.");
      return;
    }
    if (!isPublicHostValid(uri || host)) {
      toast.error("Enter a valid public carrier SIP host (e.g. sip.telnyx.com).");
      return;
    }
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65_535) {
      toast.error("SIP Port must be between 1 and 65535.");
      return;
    }

    const parsedHost =
      host ||
      uri
        .replace(/^sips?:(\/\/)?/i, "")
        .split(";")[0]
        ?.split("/")[0]
        ?.split("@")
        .pop()
        ?.split(":")[0] ||
      "";
    const normalizedUri = uri || `sip:${parsedHost}:${portNum}`;

    setSipSaving(true);
    try {
      if (persistSipOnServer) {
        await saveAgencySipConfig({
          data: {
            agency_name: defaultAgencyName || undefined,
            sip_trunk_uri: normalizedUri,
            sip_trunk_host: parsedHost,
            sip_trunk_port: portNum,
            sip_trunk_username: sipUsername.trim(),
            sip_trunk_password: sipPassword,
          },
        });
      }
      const verified: VerifiedSipTrunk = {
        sip_trunk_uri: normalizedUri,
        sip_trunk_host: parsedHost,
        sip_trunk_port: portNum,
        sip_trunk_username: sipUsername.trim(),
        sip_trunk_password: sipPassword,
      };
      setVerifiedConfig(verified);
      onSipVerified?.(verified);
      toast.success("BYO SIP Trunk validated. $2,500 Enterprise Launch unlocked.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not validate SIP Trunk.");
    } finally {
      setSipSaving(false);
    }
  };

  const handleJoinWaitlist = async (event?: FormEvent) => {
    event?.preventDefault();
    const agencyName = (waitlistAgency || defaultAgencyName).trim();
    const email = (waitlistEmail || defaultEmail).trim();
    const phone = (waitlistPhone || defaultPhone).trim();
    const lines = Number(waitlistLines) || 100;

    if (agencyName.length < 2) {
      toast.error("Enter your agency name.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error("Enter a valid work email address.");
      return;
    }
    if (phone.replace(/\D/g, "").length < 7) {
      toast.error("Enter a valid WhatsApp or phone number.");
      return;
    }

    setWaitlistBusy(true);
    try {
      await joinSipWaitlist({
        data: {
          agency_name: agencyName,
          contact_name: (waitlistContact || defaultContactName).trim(),
          email,
          phone,
          desired_lines: lines,
          current_telephony_provider: waitlistProvider.trim(),
        },
      });
      setWaitlistSubmitted(true);
      toast.success("Added to the Priority SIP Lending Waitlist.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not join SIP waitlist.");
    } finally {
      setWaitlistBusy(false);
    }
  };

  return (
    <div className="space-y-4 rounded-xl border border-[#27272A] bg-[#050505] p-4 text-white">
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <Radio className="h-4 w-4 text-white" />
          <p className="text-xs font-semibold uppercase tracking-wider text-white">
            Pre-Registration Telephony Check
          </p>
        </div>
        <p className="text-sm font-medium text-white">Do you currently have an active SIP Trunk?</p>
        <p className="text-xs text-[#A1A1AA]">
          Agencies bring their own carrier SIP trunk (Telnyx, Twilio, Bandwidth, Voximplant) for
          live dialing.
        </p>
      </div>

      <div className="grid gap-2 sm:grid-cols-2" role="group" aria-label="SIP Trunk availability">
        <button
          type="button"
          onClick={() => selectChoice("yes")}
          aria-pressed={sipChoice === "yes"}
          className={cn(
            "cursor-pointer rounded-xl border px-3 py-2.5 text-left text-xs transition-colors",
            sipChoice === "yes"
              ? "border-white bg-white font-semibold text-[#050505]"
              : "border-[#27272A] bg-[#0E0E10] text-white hover:border-white/50",
          )}
        >
          Yes — I have a SIP Trunk (BYO Carrier)
        </button>
        <button
          type="button"
          onClick={() => selectChoice("no")}
          aria-pressed={sipChoice === "no"}
          className={cn(
            "cursor-pointer rounded-xl border px-3 py-2.5 text-left text-xs transition-colors",
            sipChoice === "no"
              ? "border-white bg-white font-semibold text-[#050505]"
              : "border-[#27272A] bg-[#0E0E10] text-white hover:border-white/50",
          )}
        >
          No — I need a SIP Trunk
        </button>
      </div>

      {sipChoice === "yes" && (
        <div className="space-y-3 rounded-xl border border-[#27272A] bg-[#0E0E10] p-4">
          <div className={cn("grid gap-3", compact ? "sm:grid-cols-2" : "sm:grid-cols-2")}>
            <div className="sm:col-span-2">
              <label
                htmlFor="byo-sip-uri"
                className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]"
              >
                Carrier SIP URI
              </label>
              <Input
                id="byo-sip-uri"
                placeholder="sip:trunk.telnyx.com:5060"
                value={sipUri}
                onChange={(e) => {
                  setSipUri(e.target.value);
                  setVerifiedConfig(null);
                }}
                className="border-[#27272A] bg-[#050505] font-mono text-xs text-white"
              />
            </div>
            <div>
              <label
                htmlFor="byo-sip-host"
                className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]"
              >
                Gateway Host
              </label>
              <Input
                id="byo-sip-host"
                placeholder="sip.telnyx.com"
                value={sipHost}
                onChange={(e) => {
                  setSipHost(e.target.value);
                  setVerifiedConfig(null);
                }}
                className="border-[#27272A] bg-[#050505] font-mono text-xs text-white"
              />
            </div>
            <div>
              <label
                htmlFor="byo-sip-port"
                className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]"
              >
                Port
              </label>
              <Input
                id="byo-sip-port"
                type="number"
                min={1}
                max={65535}
                value={sipPort}
                onChange={(e) => {
                  setSipPort(e.target.value);
                  setVerifiedConfig(null);
                }}
                className="border-[#27272A] bg-[#050505] font-mono text-xs text-white"
              />
            </div>
            <div>
              <label
                htmlFor="byo-sip-username"
                className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]"
              >
                SIP Username
              </label>
              <Input
                id="byo-sip-username"
                placeholder="carrier_trunk_user"
                value={sipUsername}
                onChange={(e) => {
                  setSipUsername(e.target.value);
                  setVerifiedConfig(null);
                }}
                className="border-[#27272A] bg-[#050505] font-mono text-xs text-white"
              />
            </div>
            <div>
              <label
                htmlFor="byo-sip-password"
                className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]"
              >
                SIP Password
              </label>
              <Input
                id="byo-sip-password"
                type="password"
                placeholder="••••••••••••"
                value={sipPassword}
                onChange={(e) => {
                  setSipPassword(e.target.value);
                  setVerifiedConfig(null);
                }}
                className="border-[#27272A] bg-[#050505] font-mono text-xs text-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            {verifiedConfig ? (
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-white">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#10B981]" />
                Verified: {verifiedConfig.sip_trunk_uri}
              </span>
            ) : (
              <span className="text-[11px] text-[#A1A1AA]">
                Validate your carrier trunk to unlock $2,500 Enterprise Launch checkout.
              </span>
            )}
            <Button
              type="button"
              size="sm"
              disabled={sipSaving}
              onClick={() => void handleVerifySip()}
              className="bg-white text-xs font-semibold text-[#050505] hover:bg-neutral-200"
            >
              {sipSaving
                ? "Validating SIP…"
                : verifiedConfig
                  ? "Re-Verify SIP Trunk"
                  : "Verify & Save SIP Trunk"}
            </Button>
          </div>
        </div>
      )}

      {sipChoice === "no" && (
        <div className="space-y-4 rounded-xl border border-[#27272A] bg-[#0E0E10] p-4">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-white" />
            <div className="space-y-1">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-white">
                Priority SIP Lending Waitlist
              </h4>
              <p className="text-xs leading-relaxed text-[#A1A1AA]">
                Currently we do not lend SIP trunks, as agencies connect their own carrier trunk. We
                are rolling out managed SIP lending soon — you have been added to our Priority SIP
                Waitlist and we will notify you with an exclusive launch discount as soon as it goes
                live.
              </p>
            </div>
          </div>

          {waitlistSubmitted ? (
            <div className="flex items-center gap-2 rounded-xl border border-[#27272A] bg-[#050505] p-3 text-xs text-white">
              <Clock className="h-4 w-4 shrink-0 text-[#10B981]" />
              <span>
                You are queued on the Priority SIP Lending Waitlist. Our provisioning desk will
                message you with your launch discount once managed SIP lending goes live.
              </span>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                aria-label="Waitlist Agency Name"
                placeholder="Agency Name *"
                value={waitlistAgency}
                onChange={(e) => setWaitlistAgency(e.target.value)}
                className="border-[#27272A] bg-[#050505] text-xs text-white"
              />
              <Input
                aria-label="Waitlist Contact Name"
                placeholder="Your Name (optional)"
                value={waitlistContact}
                onChange={(e) => setWaitlistContact(e.target.value)}
                className="border-[#27272A] bg-[#050505] text-xs text-white"
              />
              <Input
                aria-label="Waitlist Email"
                type="email"
                placeholder="Work Email *"
                value={waitlistEmail}
                onChange={(e) => setWaitlistEmail(e.target.value)}
                className="border-[#27272A] bg-[#050505] text-xs text-white"
              />
              <Input
                aria-label="Waitlist Phone or WhatsApp"
                placeholder="Phone / WhatsApp (+1 555 123 4567) *"
                value={waitlistPhone}
                onChange={(e) => setWaitlistPhone(e.target.value)}
                className="border-[#27272A] bg-[#050505] font-mono text-xs text-white"
              />
              <Input
                aria-label="Desired Dialing Lines"
                type="number"
                min={1}
                max={10000}
                placeholder="Desired Lines (e.g. 100)"
                value={waitlistLines}
                onChange={(e) => setWaitlistLines(e.target.value)}
                className="border-[#27272A] bg-[#050505] font-mono text-xs text-white"
              />
              <Input
                aria-label="Current Telephony Provider"
                placeholder="Current Provider (optional, e.g. RingCentral)"
                value={waitlistProvider}
                onChange={(e) => setWaitlistProvider(e.target.value)}
                className="border-[#27272A] bg-[#050505] text-xs text-white"
              />
              <div className="sm:col-span-2">
                <Button
                  type="button"
                  disabled={waitlistBusy}
                  onClick={() => void handleJoinWaitlist()}
                  className="w-full bg-white py-2.5 text-xs font-semibold text-[#050505] hover:bg-neutral-200"
                >
                  {waitlistBusy
                    ? "Joining Priority SIP Waitlist…"
                    : "Join Priority SIP Lending Waitlist (Lock Launch Discount)"}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {sipChoice !== "no" &&
        renderCheckoutAction({ sipVerified: Boolean(verifiedConfig), sipConfig: verifiedConfig })}
    </div>
  );
}
