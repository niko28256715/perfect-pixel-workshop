import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Edit3, Loader2, Mail, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { getGmailPool, manageGmailInbox } from "@/lib/gmail-pool.functions";
import { summarizeGmailPool, type GmailInboxView } from "@/lib/gmail-pool";

export function GmailRotationPool() {
  const [inboxes, setInboxes] = useState<GmailInboxView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [dailyLimit, setDailyLimit] = useState(50);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      setInboxes(await getGmailPool());
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load inboxes.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 60_000);
    return () => clearInterval(timer);
  }, [load]);

  const summary = summarizeGmailPool(inboxes);

  const run = async (data: { kind: "test" | "toggle" | "remove"; id: string }) => {
    if (data.kind === "remove" && !window.confirm("Remove this inbox from the rotation pool?")) {
      return;
    }
    setBusy(data.id);
    try {
      const result = await manageGmailInbox({ data });
      if (data.kind === "test") {
        setTestResults((previous) => ({ ...previous, [data.id]: result.message }));
      }
      if (result.ok) toast.success(result.message);
      else toast.error(result.message);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Inbox action failed.");
    } finally {
      setBusy(null);
    }
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy("save");
    try {
      const result = await manageGmailInbox({
        data: {
          kind: "save",
          ...(editingId ? { id: editingId } : {}),
          email,
          password,
          dailyLimit,
        },
      });
      toast.success(result.message);
      setEmail("");
      setPassword("");
      setEditingId(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save inbox.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-label="Gmail rotation pool" className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h4 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Mail className="h-4 w-4" />
          Multi-Inbox 11-Gmail Rotation Pool
        </h4>
        <span className="font-mono text-xs text-muted-foreground">{summary.total} / 11 inboxes</span>
      </div>
      <dl className="grid grid-cols-3 gap-3 border-y border-border py-3 text-xs">
        <div>
          <dt className="text-muted-foreground">Active inboxes</dt>
          <dd className="mt-1 font-mono text-lg text-foreground">{summary.active}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Sent today · UTC</dt>
          <dd className="mt-1 font-mono text-lg text-foreground">{summary.sent}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Daily capacity</dt>
          <dd className="mt-1 font-mono text-lg text-foreground">{summary.capacity}</dd>
        </div>
      </dl>

      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Loading inboxes" /> : null}
      {error ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
          {error}
          <Button variant="outline" size="sm" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      ) : null}
      {!loading && !error && !inboxes.length ? (
        <p className="text-xs text-muted-foreground">No inboxes connected.</p>
      ) : null}

      <div className="divide-y divide-border">
        {inboxes.map((inbox) => (
          <div key={inbox.id} className="space-y-2 py-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="break-all font-mono text-xs font-semibold text-foreground">
                  {inbox.email}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {inbox.sentToday} / {inbox.dailyLimit} sent today · SMTP {inbox.smtpStatus}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Switch
                  aria-label={`Active inbox ${inbox.email}`}
                  checked={inbox.status === "active"}
                  disabled={busy !== null}
                  onCheckedChange={() => void run({ kind: "toggle", id: inbox.id })}
                />
                <span className="w-12 text-xs text-muted-foreground">
                  {inbox.status === "active" ? "Active" : "Paused"}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy !== null || !inbox.hasPassword}
                  onClick={() => void run({ kind: "test", id: inbox.id })}
                >
                  {busy === inbox.id ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
                  Test SMTP
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Edit ${inbox.email}`}
                  title="Edit inbox"
                  onClick={() => {
                    setEditingId(inbox.id);
                    setEmail(inbox.email);
                    setPassword("");
                    setDailyLimit(inbox.dailyLimit);
                  }}
                >
                  <Edit3 className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${inbox.email}`}
                  title="Remove inbox"
                  disabled={busy !== null}
                  onClick={() => void run({ kind: "remove", id: inbox.id })}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
            {testResults[inbox.id] ? (
              <p role="status" className="text-xs text-muted-foreground">
                {testResults[inbox.id]}
              </p>
            ) : null}
          </div>
        ))}
      </div>

      <form onSubmit={save} className="space-y-3 border-t border-border pt-4">
        <h5 className="text-xs font-semibold">
          {editingId ? "Edit inbox" : "Add aged Gmail inbox"}
        </h5>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs text-muted-foreground">
            Email address
            <Input
              type="email"
              aria-label="Gmail inbox email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              autoComplete="off"
              className="mt-1 h-9 text-xs"
            />
          </label>
          <label className="space-y-1 text-xs text-muted-foreground">
            Google App Password
            <Input
              type="password"
              aria-label="Gmail inbox App Password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required={!editingId}
              autoComplete="new-password"
              placeholder={editingId ? "Leave blank to keep saved password" : "16-character App Password"}
              className="mt-1 h-9 text-xs"
            />
          </label>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <label className="text-xs text-muted-foreground">
            Daily send limit
            <Input
              type="number"
              aria-label="Gmail daily send limit"
              min={50}
              max={75}
              value={dailyLimit}
              onChange={(event) => setDailyLimit(Number(event.target.value))}
              required
              className="mt-1 h-9 w-24 text-xs"
            />
          </label>
          <div className="flex gap-2">
            {editingId ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setEditingId(null);
                  setEmail("");
                  setPassword("");
                }}
              >
                Cancel
              </Button>
            ) : null}
            <Button
              type="submit"
              size="sm"
              disabled={
                busy !== null ||
                loading ||
                Boolean(error) ||
                (!editingId && inboxes.length >= 11)
              }
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              {busy === "save" ? "Saving…" : editingId ? "Save Inbox" : "Add Inbox"}
            </Button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          11 inboxes × 50–75 = 550–825 daily capacity.
        </p>
      </form>
    </section>
  );
}
