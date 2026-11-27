import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { OutreachAccountRecord } from "@/lib/niko-platform.types";
import { adminOutreachAction, testGmailSmtp } from "@/lib/platform.functions";

const PASSWORDS_KEY = "niko_gmail_rotation_passwords_v1";

function readPasswords(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(PASSWORDS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

export function GmailRotationPool({
  accounts,
  onReload,
}: {
  accounts: OutreachAccountRecord[];
  onReload: () => Promise<void>;
}) {
  const [email, setEmail] = useState("");
  const [appPassword, setAppPassword] = useState("");
  const [dailyLimit, setDailyLimit] = useState("50");
  const [passwords, setPasswords] = useState<Record<string, string>>(readPasswords);
  const [limits, setLimits] = useState<Record<string, string>>({});
  const [tests, setTests] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const gmailAccounts = accounts.filter((account) => account.channel === "gmail");

  useEffect(() => {
    setPasswords(readPasswords());
  }, []);

  const savePassword = (accountId: string, value: string) => {
    const next = { ...passwords, [accountId]: value };
    window.localStorage.setItem(PASSWORDS_KEY, JSON.stringify(next));
    setPasswords(next);
  };

  const addInbox = async (event: FormEvent) => {
    event.preventDefault();
    const normalizedEmail = email.trim().toLowerCase();
    const password = appPassword.replace(/\s+/g, "");
    const limit = Number(dailyLimit);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      toast.error("Enter a valid Gmail or Workspace address.");
      return;
    }
    if (!/^[A-Za-z0-9]{16}$/.test(password)) {
      toast.error("Google App Password must contain 16 letters or numbers.");
      return;
    }
    if (gmailAccounts.length >= 11) {
      toast.error("The Gmail rotation pool is limited to 11 inboxes.");
      return;
    }
    if (!Number.isInteger(limit) || limit < 50 || limit > 75) {
      toast.error("Set the per-inbox send limit between 50 and 75 per day.");
      return;
    }
    setBusy("add");
    try {
      const result = await adminOutreachAction({
        data: {
          kind: "add_account",
          channel: "gmail",
          identifier: normalizedEmail,
          dailyLimit: limit,
          notes: "Aged Gmail App-Password rotation inbox",
        },
      });
      if (!result.account) throw new Error("The Gmail account was not returned after saving.");
      window.localStorage.setItem(
        PASSWORDS_KEY,
        JSON.stringify({ ...passwords, [result.account.id]: password }),
      );
      setPasswords((current) => ({ ...current, [result.account.id]: password }));
      setEmail("");
      setAppPassword("");
      toast.success(`${normalizedEmail} added to the Gmail rotation pool.`);
      await onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not add Gmail inbox.");
    } finally {
      setBusy(null);
    }
  };

  const testInbox = async (account: OutreachAccountRecord) => {
    const password = (passwords[account.id] || "").replace(/\s+/g, "");
    if (!/^[A-Za-z0-9]{16}$/.test(password)) {
      setTests((current) => ({
        ...current,
        [account.id]: { ok: false, text: "Save a valid 16-character App Password first." },
      }));
      return;
    }
    setBusy(`test:${account.id}`);
    try {
      const result = await testGmailSmtp({ data: { email: account.identifier, appPassword: password } });
      setTests((current) => ({
        ...current,
        [account.id]: { ok: result.ok, text: result.message },
      }));
    } catch (error) {
      setTests((current) => ({
        ...current,
        [account.id]: {
          ok: false,
          text: error instanceof Error ? error.message : "SMTP authentication failed.",
        },
      }));
    } finally {
      setBusy(null);
    }
  };

  const updateLimit = async (account: OutreachAccountRecord) => {
    const limit = Number(limits[account.id] ?? account.daily_limit);
    if (!Number.isInteger(limit) || limit < 50 || limit > 75) {
      toast.error("Set the per-inbox send limit between 50 and 75 per day.");
      return;
    }
    setBusy(`limit:${account.id}`);
    try {
      await adminOutreachAction({
        data: { kind: "update_account", accountId: account.id, dailyLimit: limit },
      });
      await onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update Gmail daily limit.");
    } finally {
      setBusy(null);
    }
  };

  const toggleInbox = async (account: OutreachAccountRecord) => {
    setBusy(`toggle:${account.id}`);
    try {
      await adminOutreachAction({ data: { kind: "toggle_account", accountId: account.id } });
      await onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update Gmail inbox status.");
    } finally {
      setBusy(null);
    }
  };

  const activeCount = gmailAccounts.filter((account) => account.status === "active").length;
  const dailyCapacity = gmailAccounts
    .filter((account) => account.status === "active")
    .reduce((sum, account) => sum + account.daily_limit, 0);

  return (
    <div className="rounded-lg border border-[#222222] bg-[#050505] p-3 space-y-2">
      <h4 className="text-xs font-semibold text-white">11-Account Aged Gmail Rotation Pool</h4>
      <p className="text-[10px] text-[#A1A1AA]">
        50–75 emails per inbox/day · App Passwords stay in this browser and are used only for SMTP verification.
      </p>
      <div className="rounded border border-[#222222] p-2 text-[10px] text-white">
        {gmailAccounts.length}/11 inboxes · {activeCount} active · {dailyCapacity.toLocaleString()} daily capacity
      </div>

      <form onSubmit={addInbox} className="space-y-2 rounded border border-[#222222] p-2">
        <Input
          type="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="Aged Gmail / Workspace address"
          aria-label="New Gmail inbox address"
          className="h-8 border-[#222222] bg-[#0E0E10] text-xs text-white"
        />
        <Input
          type="password"
          required
          value={appPassword}
          onChange={(event) => setAppPassword(event.target.value)}
          placeholder="16-character Google App Password"
          aria-label="New Gmail App Password"
          className="h-8 border-[#222222] bg-[#0E0E10] text-xs text-white"
        />
        <div className="flex items-center gap-2">
          <label className="text-[10px] text-[#A1A1AA]" htmlFor="gmail-daily-limit">
            Emails/day
          </label>
          <Input
            id="gmail-daily-limit"
            type="number"
            min={50}
            max={75}
            value={dailyLimit}
            onChange={(event) => setDailyLimit(event.target.value)}
            className="h-8 w-20 border-[#222222] bg-[#0E0E10] text-xs text-white"
          />
          <Button
            type="submit"
            size="sm"
            disabled={busy === "add" || gmailAccounts.length >= 11}
            className="h-8 bg-white text-xs text-[#050505]"
          >
            {busy === "add" ? "Adding…" : "Add Gmail"}
          </Button>
        </div>
      </form>

      <div className="max-h-72 space-y-2 overflow-y-auto">
        {gmailAccounts.map((account) => (
          <div key={account.id} className="space-y-2 rounded border border-[#222222] p-2">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="min-w-0 truncate font-mono text-white">{account.identifier}</span>
              <span className="shrink-0 text-[#A1A1AA]">
                {account.sent_today}/{account.daily_limit} today
              </span>
            </div>
            <Input
              type="password"
              value={passwords[account.id] || ""}
              onChange={(event) => savePassword(account.id, event.target.value)}
              placeholder="16-character Google App Password"
              aria-label={`App Password for ${account.identifier}`}
              className="h-8 border-[#222222] bg-[#0E0E10] text-xs text-white"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <Input
                  type="number"
                  min={50}
                  max={75}
                  value={limits[account.id] ?? String(account.daily_limit)}
                  onChange={(event) =>
                    setLimits((current) => ({ ...current, [account.id]: event.target.value }))
                  }
                  aria-label={`Daily send limit for ${account.identifier}`}
                  className="h-7 w-16 border-[#222222] bg-[#0E0E10] px-2 text-[10px] text-white"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy === `limit:${account.id}`}
                  onClick={() => void updateLimit(account)}
                  className="h-7 border-[#222222] px-2 text-[10px]"
                >
                  Save cap
                </Button>
              </div>
              <div className="flex gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy === `test:${account.id}`}
                  onClick={() => void testInbox(account)}
                  className="h-7 border-[#222222] px-2 text-[10px]"
                >
                  {busy === `test:${account.id}` ? "Testing…" : "Test SMTP"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy === `toggle:${account.id}`}
                  onClick={() => void toggleInbox(account)}
                  className="h-7 border-[#222222] px-2 text-[10px]"
                >
                  {account.status === "active" ? "Pause" : "Activate"}
                </Button>
              </div>
            </div>
            {tests[account.id]?.text ? (
              <p
                className={cn(
                  "text-[10px]",
                  tests[account.id]?.ok ? "text-emerald-400" : "text-red-400",
                )}
              >
                {tests[account.id]?.text}
              </p>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
