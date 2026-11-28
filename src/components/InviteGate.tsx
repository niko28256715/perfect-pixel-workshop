import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { verifyInviteCode } from "@/lib/invite.functions";
import { submitWaitlistInquiry } from "@/lib/learning.functions";

export function InviteGate({ children }: { children: ReactNode }) {
  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [enteredCode, setEnteredCode] = useState("");
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setAuthenticated(Boolean(session?.user));
    });

    const query = new URLSearchParams(window.location.search);
    const queryCode = query.get("invite")?.trim().toUpperCase() ?? "";
    let storedCode = "";
    try {
      storedCode = window.localStorage.getItem("niko_invite_code")?.trim().toUpperCase() ?? "";
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `Could not read saved invite code: ${error.message}`
          : "Could not read saved invite code.",
      );
    }

    const candidates = [queryCode, storedCode].filter(Boolean);
    void (async () => {
      for (const candidate of candidates) {
        try {
          const { valid } = await verifyInviteCode({ data: { code: candidate } });
          if (!active) return;
          if (!valid) continue;
          setInviteCode(candidate);
          if (candidate === queryCode) {
            try {
              window.localStorage.setItem("niko_invite_code", candidate);
            } catch {
              // storage unavailable; invite still applies for this visit
            }
            query.delete("invite");
            const remainingQuery = query.toString();
            window.history.replaceState(
              window.history.state,
              "",
              `${window.location.pathname}${remainingQuery ? `?${remainingQuery}` : ""}${window.location.hash}`,
            );
          }
          return;
        } catch {
          // try next candidate
        }
      }
      if (storedCode) {
        try {
          window.localStorage.removeItem("niko_invite_code");
        } catch {}
      }
    })();

    void supabase.auth
      .getSession()
      .then(({ data: sessionData, error }) => {
        if (!active) return;
        if (error) toast.error(`Could not verify sign-in status: ${error.message}`);
        setAuthenticated(Boolean(sessionData.session?.user));
        setAuthChecked(true);
      })
      .catch((error: unknown) => {
        if (!active) return;
        toast.error(
          error instanceof Error
            ? `Could not verify sign-in status: ${error.message}`
            : "Could not verify sign-in status.",
        );
        setAuthChecked(true);
      });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const requestInvite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const requestedEmail = email.trim();
    if (!requestedEmail) return;

    setSubmitting(true);
    try {
      await submitWaitlistInquiry({
        data: {
          ownerName: "Priority Invite Applicant",
          agencyName: "Private Enterprise Access",
          email: requestedEmail,
          phone: "",
          volumeTier: "1000-5000",
          message: "Priority partner invite request submitted through the private access gate.",
        },
      });
      toast.success("Priority invite request received.");
      setEmail("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not submit the invite request.");
    } finally {
      setSubmitting(false);
    }
  };

  if (!authChecked) {
    return <div className="min-h-screen bg-[#050505]" aria-busy="true" />;
  }

  if (authenticated) return children;

  if (inviteCode) {
    return (
      <>
        <div className="sticky top-0 z-50 border-b border-[#222222] bg-[#0E0E10] px-4 py-3 text-center font-mono text-xs font-bold tracking-[0.12em] text-white sm:text-sm">
          <span className="mr-2 inline-block h-2 w-2 rounded-full bg-[#10B981]" />
          Niko Enterprise — Invite-Only Partner Sandbox (Partner Code: {inviteCode})
        </div>
        {children}
      </>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#050505] px-4 py-12 text-white">
      <section className="w-full max-w-lg rounded-3xl border border-[#222222] bg-[#0E0E10] p-7 sm:p-10">
        <div className="mb-3 font-mono text-xs font-semibold uppercase tracking-[0.2em] text-[#A1A1AA]">
          Niko Enterprise — Invite-Only Partner Sandbox
        </div>
        <h1 className="text-2xl font-bold leading-tight text-white sm:text-3xl">
          Private Enterprise Access — Enter Partner Invite Code
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[#A1A1AA]">
          This Invite-Only Partner Sandbox (e.g. Partner Code: NIKO2026) is backed by 10 Free
          Qualified Warm Transfers (&gt;20s closer talk time) in the $2,500 Month-1 Enterprise
          Launch and our Full Beta Performance &amp; Refund Guarantee.
        </p>
        <form
          className="mt-6 flex flex-col gap-3 sm:flex-row"
          onSubmit={async (event) => {
            event.preventDefault();
            const code = enteredCode.trim().toUpperCase();
            let valid = false;
            try {
              ({ valid } = await verifyInviteCode({ data: { code } }));
            } catch {
              valid = false;
            }
            if (!valid) {
              toast.error("That partner invite code is not valid.");
              return;
            }
            try {
              window.localStorage.setItem("niko_invite_code", code);
            } catch (error) {
              toast.error(
                error instanceof Error
                  ? `Invite verified, but could not save it in this browser: ${error.message}`
                  : "Invite verified, but could not save it in this browser.",
              );
            }
            setInviteCode(code);
          }}
        >
          <Input
            name="inviteCode"
            autoComplete="off"
            value={enteredCode}
            onChange={(event) => setEnteredCode(event.target.value)}
            aria-label="Partner invite code"
            placeholder="Partner invite code"
            className="border-[#222222] bg-[#050505] text-white placeholder:text-[#A1A1AA]"
          />
          <Button
            type="submit"
            className="shrink-0 bg-white font-semibold text-[#050505] hover:bg-neutral-200"
          >
            Unlock Access
          </Button>
        </form>

        <div className="my-7 border-t border-[#222222]" />

        <h2 className="text-sm font-semibold text-white">Request Priority Invite</h2>
        <p className="mt-1 text-xs text-[#A1A1AA]">
          Share your work email and the partner team will review your request.
        </p>
        <form className="mt-3 flex flex-col gap-3 sm:flex-row" onSubmit={requestInvite}>
          <Input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-label="Work email for priority invite"
            placeholder="you@agency.com"
            className="border-[#222222] bg-[#050505] text-white placeholder:text-[#A1A1AA]"
          />
          <Button
            type="submit"
            disabled={submitting}
            variant="outline"
            className="shrink-0 border-[#222222] bg-[#050505] text-white hover:bg-[#161618]"
          >
            {submitting ? "Sending…" : "Request Priority Invite"}
          </Button>
        </form>
      </section>
    </main>
  );
}
