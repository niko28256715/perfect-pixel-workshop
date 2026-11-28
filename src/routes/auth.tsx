import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import { FOUNDER_BETA_OFFER_ID } from "@/lib/beta-plan";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { NikoLogo } from "@/components/NikoLogo";
import { isValidAccountPassword } from "@/lib/auth-password";
import { isSuperAdminEmail } from "@/lib/admin-identity";
import { submitWaitlistInquiry } from "@/lib/learning.functions";

export const Route = createFileRoute("/auth")({
  ssr: false,
  validateSearch: (s: Record<string, unknown>) => ({
    redirect: typeof s.redirect === "string" && isSafeInternalPath(s.redirect) ? s.redirect : undefined,
    tier: s.tier === "basic" || s.tier === "pro" || s.tier === "enterprise" ? s.tier : undefined,
    mode: s.mode === "reset" || s.mode === "signup" ? s.mode : undefined,
    ...(s.payment === "received" ? { payment: "received" as const } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Sign in · Niko AI" },
      {
        name: "description",
        content: "Sign in or create your Niko AI agency account with Google or email.",
      },
      { property: "og:title", content: "Sign in · Niko AI" },
      { property: "og:description", content: "Sign in or create your Niko AI agency account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

const GOOGLE_SVG = (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24">
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
    />
  </svg>
);

const POST_AUTH_REDIRECT_KEY = "niko_post_auth_redirect";

function isSafeInternalPath(path: string | null | undefined): path is string {
  if (!path || !path.startsWith("/") || path.startsWith("//") || /[\\\s]/.test(path.slice(0, 3))) return false;
  try {
    return new URL(path, "https://niko.local").origin === "https://niko.local";
  } catch {
    return false;
  }
}

function rememberPostAuthRedirect(path?: string | null) {
  if (typeof window === "undefined") return;
  const candidate =
    path && isSafeInternalPath(path)
      ? path
      : `${window.location.pathname}${window.location.search}${window.location.hash}`;
  try {
    sessionStorage.setItem(POST_AUTH_REDIRECT_KEY, candidate);
  } catch {
    // ignore storage failures
  }
}

function readPostAuthRedirect(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const value = sessionStorage.getItem(POST_AUTH_REDIRECT_KEY);
    return isSafeInternalPath(value) ? value : null;
  } catch {
    return null;
  }
}

function AuthPage() {
  const { tier, mode: searchMode, redirect: searchRedirect, payment } = Route.useSearch();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "signup">(
    tier || searchMode === "signup" ? "signup" : "signin",
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordReset, setPasswordReset] = useState(() => {
    if (typeof window === "undefined") return searchMode === "reset";
    return (
      searchMode === "reset" ||
      new URLSearchParams(window.location.hash.slice(1)).get("type") === "recovery"
    );
  });
  const [busy, setBusy] = useState(false);
  const [checkoutReservation, setCheckoutReservation] = useState<{
    email: string;
    checkoutUrl: string | null;
  } | null>(null);
  const [tcpaWindowAccepted, setTcpaWindowAccepted] = useState(false);
  const [transferPolicyAccepted, setTransferPolicyAccepted] = useState(false);
  const [indemnificationAccepted, setIndemnificationAccepted] = useState(false);

  const allPoliciesAccepted =
    tcpaWindowAccepted && transferPolicyAccepted && indemnificationAccepted;

  useEffect(() => {
    if (tier || searchMode === "signup") {
      setMode("signup");
    }
    if (tier) {
      sessionStorage.setItem("niko-checkout-tier", tier);
      sessionStorage.setItem("niko-checkout-offer", FOUNDER_BETA_OFFER_ID);
    }
  }, [tier, searchMode]);

  const goHome = useCallback(async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) return;
    const preservedRedirect = searchRedirect ?? readPostAuthRedirect();
    const selectedTier = tier || sessionStorage.getItem("niko-checkout-tier");
    if (selectedTier) {
      sessionStorage.setItem("niko-pending-tier-activation", selectedTier);
      sessionStorage.setItem("niko-pending-offer", FOUNDER_BETA_OFFER_ID);
    }

    const isAdminEmail = isSuperAdminEmail(data.user.email);
    if (isAdminEmail) {
      const { data: hasAdminRole } = await supabase.rpc("has_role", {
        _user_id: data.user.id,
        _role: "admin",
      });
      if (hasAdminRole === true) {
        navigate({ to: "/admin", search: { tab: "home" }, replace: true });
        return;
      }
    }

    const { data: profile } = await supabase
      .from("agency_profiles")
      .select("paid")
      .eq("user_id", data.user.id)
      .maybeSingle();

    if (profile?.paid === true) {
      navigate({ to: "/agency/dashboard", replace: true });
      return;
    }

    // Preserve invite/landing route for unauthenticated/demo visitors instead of forcing /plans.
    if (
      isSafeInternalPath(preservedRedirect) &&
      (preservedRedirect === "/" ||
        preservedRedirect.startsWith("/?") ||
        preservedRedirect.includes("invite="))
    ) {
      try {
        sessionStorage.removeItem(POST_AUTH_REDIRECT_KEY);
      } catch {}
      window.location.replace(preservedRedirect);
      return;
    }

    navigate({ to: "/plans", replace: true });
  }, [navigate, tier, searchRedirect]);

  useEffect(() => {
    const redirect = searchRedirect;
    if (redirect) rememberPostAuthRedirect(redirect);
    if (searchMode === "reset") setPasswordReset(true);
    if (!passwordReset && payment !== "received") void goHome();
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        setPasswordReset(true);
      } else if (
        event === "SIGNED_IN" &&
        !passwordReset &&
        searchMode !== "reset" &&
        payment !== "received"
      ) {
        void goHome();
      }
    });
    return () => sub.subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passwordReset, searchMode, payment, goHome]);

  const google = async () => {
    if (mode === "signup" && !allPoliciesAccepted) {
      toast.error(
        "Please accept all three mandatory compliance, transfer policy, and indemnification agreements before creating an account.",
      );
      return;
    }
    const preservedRedirect = searchRedirect ?? readPostAuthRedirect();
    if (!preservedRedirect) {
      rememberPostAuthRedirect();
    } else {
      rememberPostAuthRedirect(preservedRedirect);
    }
    const search = new URLSearchParams();
    if (tier) search.set("tier", tier);
    if (preservedRedirect) search.set("redirect", preservedRedirect);
    const r = await lovable.auth.signInWithOAuth("google", {
      redirect_uri: `${window.location.origin}/auth${search.size ? `?${search}` : ""}`,
    });
    if (r.error) toast.error(r.error.message ?? "Google sign-in failed");
  };

  const readAuthError = (err: unknown, fallback = "Unable to authenticate."): string => {
    if (err instanceof Error && err.message.trim()) return err.message.trim();
    if (
      err &&
      typeof err === "object" &&
      "message" in err &&
      typeof (err as { message?: unknown }).message === "string"
    ) {
      const msg = (err as { message: string }).message.trim();
      if (msg) return msg;
    }
    return fallback;
  };

  const buildDirectCheckoutUrl = (applicantEmail: string): string | null => {
    const rawBase = (
      (import.meta.env["VITE_LEMONSQUEEZY_CHECKOUT_URL"] as string | undefined) || ""
    ).trim();
    if (!rawBase) return null;
    try {
      const url = new URL(rawBase);
      if (url.protocol !== "https:") return null;
      url.searchParams.set("checkout[email]", applicantEmail);
      url.searchParams.set("checkout[custom][email]", applicantEmail);
      url.searchParams.set("checkout[custom][payment_type]", "setup");
      if (typeof window !== "undefined") {
        url.searchParams.set(
          "checkout[success_url]",
          new URL("/plans?payment=received", window.location.origin).toString(),
        );
      }
      return url.toString();
    } catch {
      return null;
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const normalizedEmail = email.trim();
    if (mode === "signup" && !isValidAccountPassword(password)) {
      toast.error(
        "Password must be at least 8 characters and include at least one letter and one number.",
      );
      return;
    }
    if (mode === "signup" && !allPoliciesAccepted) {
      toast.error(
        "You must accept the TCPA Calling Window, Transfer Policy, and Client Indemnification agreements.",
      );
      return;
    }
    setBusy(true);
    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: { emailRedirectTo: window.location.origin + "/auth" },
        });
        if (!error && data.session) {
          toast.success("Account ready! Continuing to $2,500 Enterprise Launch checkout.");
          void goHome();
          return;
        }

        const signInAttempt = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });
        if (!signInAttempt.error && signInAttempt.data.session) {
          toast.success("Signed in! Continuing to $2,500 Enterprise Launch checkout.");
          void goHome();
          return;
        }

        const errMsg = error ? readAuthError(error, "") : "";
        const signInErrMsg = signInAttempt.error ? readAuthError(signInAttempt.error, "") : "";
        const isExisting =
          /already registered|already exists|already been registered/i.test(errMsg) ||
          (!error && Array.isArray(data.user?.identities) && data.user.identities.length === 0);
        if (isExisting && /invalid login credentials/i.test(signInErrMsg)) {
          toast.error(
            "An account with this email already exists. Switch to Sign in with your password.",
          );
          return;
        }

        const localPart =
          normalizedEmail
            .split("@")[0]
            ?.replace(/[._-]+/g, " ")
            .trim() || "Principal";
        const ownerName =
          localPart.length >= 2
            ? localPart.replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 80)
            : "Agency Principal";
        const domain = normalizedEmail.split("@")[1]?.split(".")[0]?.trim() || "Enterprise";
        const agencyName =
          domain && !/^(gmail|yahoo|outlook|hotmail|icloud|proton)$/i.test(domain)
            ? `${domain.charAt(0).toUpperCase()}${domain.slice(1)} Insurance Agency`
            : `${ownerName} Agency`;
        await submitWaitlistInquiry({
          data: {
            ownerName,
            agencyName,
            email: normalizedEmail,
            volumeTier: "1000-5000",
            message: "Agency Sign Up · Founder Enterprise ($2,500 Enterprise Launch)",
          },
        }).catch(() => undefined);

        setCheckoutReservation({
          email: normalizedEmail,
          checkoutUrl: buildDirectCheckoutUrl(normalizedEmail),
        });
        toast.success(
          "Onboarding application reserved! Review $2,500 Checkout & 24-Hour Approval Confirmation.",
        );
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });
        if (error) throw new Error(readAuthError(error, "Invalid email or password."));
      }
    } catch (err) {
      toast.error(readAuthError(err, "Unable to authenticate."));
    } finally {
      setBusy(false);
    }
  };

  const updatePassword = async (event: FormEvent) => {
    event.preventDefault();
    if (!isValidAccountPassword(password)) {
      toast.error(
        "Password must be at least 8 characters and include at least one letter and one number.",
      );
      return;
    }
    if (password !== confirmPassword) {
      toast.error("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const { data, error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      if (!data.user) throw new Error("Password updated, but the account session is unavailable.");
      toast.success("Password updated successfully.");
      const isAdminEmail = isSuperAdminEmail(data.user.email);
      if (isAdminEmail) {
        const { data: hasAdminRole } = await supabase.rpc("has_role", {
          _user_id: data.user.id,
          _role: "admin",
        });
        if (hasAdminRole === true) {
          navigate({ to: "/admin", search: { tab: "home" }, replace: true });
          return;
        }
      }
      const { data: profile } = await supabase
        .from("agency_profiles")
        .select("paid")
        .eq("user_id", data.user.id)
        .maybeSingle();
      if (profile?.paid === true) {
        navigate({ to: "/agency/dashboard", replace: true });
      } else {
        const preservedRedirect = readPostAuthRedirect();
        if (
          isSafeInternalPath(preservedRedirect) &&
          (preservedRedirect === "/" ||
            preservedRedirect.startsWith("/?") ||
            preservedRedirect.includes("invite="))
        ) {
          try {
            sessionStorage.removeItem(POST_AUTH_REDIRECT_KEY);
          } catch {}
          window.location.replace(preservedRedirect);
        } else {
          navigate({ to: "/plans", replace: true });
        }
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to update your password.");
    } finally {
      setBusy(false);
    }
  };

  if (passwordReset) {
    return (
      <div className="flex min-h-[80vh] items-center justify-center">
        <div className="glass-card w-full max-w-sm space-y-5 rounded-2xl p-7">
          <div className="flex flex-col items-center gap-2 text-center">
            <NikoLogo size={40} />
            <h1 className="text-xl font-semibold text-foreground">Set New Password</h1>
            <p className="text-xs text-muted-foreground">
              Choose a password with at least 8 characters, including a letter and a number.
            </p>
          </div>
          <form onSubmit={updatePassword} className="space-y-3">
            <Input
              type="password"
              required
              autoComplete="new-password"
              minLength={8}
              placeholder="New password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              aria-label="New password"
            />
            <Input
              type="password"
              required
              autoComplete="new-password"
              minLength={8}
              placeholder="Confirm new password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              aria-label="Confirm new password"
            />
            <Button type="submit" disabled={busy} className="w-full rounded-full">
              {busy ? "Updating password…" : "Update Password"}
            </Button>
          </form>
        </div>
      </div>
    );
  }

  if (checkoutReservation) {
    return (
      <div className="flex min-h-[80vh] items-center justify-center px-4">
        <div className="glass-card w-full max-w-xl space-y-4 rounded-2xl p-8 text-center">
          <CheckCircle2 className="mx-auto h-9 w-9 text-[#10B981]" />
          <h1 className="text-2xl font-semibold text-foreground">
            $2,500 Checkout &amp; 24-Hour Approval Confirmation
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Agency onboarding reserved for{" "}
            <strong className="text-foreground">{checkoutReservation.email}</strong>. Your dedicated
            isolated enterprise tenant node is provisioned and approved within 24 hours (typically
            under 1 hour), with an instant activation email the exact second it goes live.
          </p>
          {checkoutReservation.checkoutUrl ? (
            <a
              href={checkoutReservation.checkoutUrl}
              className="inline-flex h-10 w-full items-center justify-center rounded-full bg-white px-5 text-sm font-semibold text-[#050505] hover:bg-neutral-200"
            >
              Proceed to $2,500 Enterprise Launch Checkout
            </a>
          ) : (
            <Button type="button" onClick={() => navigate({ to: "/plans" })}>
              Continue to $2,500 Checkout &amp; Onboarding
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setCheckoutReservation(null);
              setMode("signin");
            }}
          >
            Back to Sign In
          </Button>
        </div>
      </div>
    );
  }

  if (payment === "received") {
    return (
      <div className="flex min-h-[80vh] items-center justify-center px-4">
        <div className="glass-card w-full max-w-xl space-y-4 rounded-2xl p-8 text-center">
          <NikoLogo size={40} />
          <h1 className="text-2xl font-semibold text-foreground">
            Payment Received · Dedicated Tenant Provisioning
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Your dedicated isolated production enterprise tenant node is being provisioned and will
            be approved within 24 hours (typically under 1 hour). You will receive an instant
            activation email the exact second your workspace goes live.
          </p>
          <Button type="button" onClick={() => navigate({ to: "/plans" })}>
            Continue to onboarding status
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[80vh] items-center justify-center">
      <div className="glass-card w-full max-w-md rounded-2xl border border-border bg-obsidian-surface/95 p-7 space-y-5">
        <div className="flex flex-col items-center gap-2 text-center">
          <NikoLogo size={40} />
          <h1 className="text-xl font-semibold text-foreground">
            {mode === "signin" ? "Welcome back" : "Create your agency account"}
          </h1>
          <p className="text-xs text-muted-foreground">
            Sign in with Google or your email address.
          </p>
          {tier && (
            <div className="w-full rounded-xl border border-border bg-background/60 p-3 text-left">
              <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                Founder Allocation · 30-Day Beta Access ($2,500)
              </div>
              <div className="mt-1 text-sm font-semibold text-foreground">
                {tier === "basic" ? "Starter" : tier === "pro" ? "Pro" : "Enterprise"}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Your founder allocation will be retained for account activation.
              </p>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={google}
          style={{ background: "#131314", border: "1px solid #8E918F", color: "#E3E3E3" }}
          className="flex w-full items-center justify-center gap-[10px] rounded-full px-3 py-2.5 text-sm font-medium"
        >
          {GOOGLE_SVG}
          <span>{mode === "signup" ? "Sign Up with Google" : "Continue with Google"}</span>
        </button>
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <div className="h-px flex-1 bg-border" /> or <div className="h-px flex-1 bg-border" />
        </div>
        <form onSubmit={submit} className="space-y-3">
          <Input
            type="email"
            required
            placeholder="you@agency.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-label="Email"
          />
          <Input
            type="password"
            required
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-label="Password"
          />
          {mode === "signup" && (
            <div className="space-y-3 rounded-xl border border-[#222222] bg-[#050505] p-3.5 text-xs text-[#A1A1AA]">
              <div className="font-mono text-[10px] uppercase tracking-wider text-white">
                Mandatory Compliance &amp; Billing Agreements
              </div>
              <div className="flex items-start gap-2.5">
                <Checkbox
                  id="signup-tcpa-window"
                  checked={tcpaWindowAccepted}
                  onCheckedChange={(checked) => setTcpaWindowAccepted(checked === true)}
                />
                <label
                  htmlFor="signup-tcpa-window"
                  className="cursor-pointer select-none leading-relaxed"
                >
                  <span className="font-semibold text-white">
                    TCPA &amp; Calling Window Agreement:
                  </span>{" "}
                  Outbound calls operate strictly 8:00 AM–8:00 PM recipient local time, Monday
                  through Saturday (Sundays strictly closed).
                </label>
              </div>
              <div className="flex items-start gap-2.5">
                <Checkbox
                  id="signup-transfer-policy"
                  checked={transferPolicyAccepted}
                  onCheckedChange={(checked) => setTransferPolicyAccepted(checked === true)}
                />
                <label
                  htmlFor="signup-transfer-policy"
                  className="cursor-pointer select-none leading-relaxed"
                >
                  <span className="font-semibold text-[#f8fafc]">Transfer Policy Agreement:</span>{" "}
                  10 free fully qualified transfers (Niko finishes the call, collects the policy
                  details, then hands over the buyer). After the 10th, calling pauses until you pick
                  your lines and turn on Auto-Pay ($50/transfer).
                </label>
              </div>
              <div className="flex items-start gap-2.5">
                <Checkbox
                  id="signup-indemnification"
                  checked={indemnificationAccepted}
                  onCheckedChange={(checked) => setIndemnificationAccepted(checked === true)}
                />
                <label
                  htmlFor="signup-indemnification"
                  className="cursor-pointer select-none leading-relaxed"
                >
                  <span className="font-semibold text-[#f8fafc]">
                    Client Indemnification &amp; Data Policy:
                  </span>{" "}
                  I warrant prior express written consent (PEWC) for all uploaded lead lists and
                  accept full client indemnification terms.
                </label>
              </div>
            </div>
          )}
          <Button
            type="submit"
            disabled={
              busy ||
              (mode === "signup" && (!isValidAccountPassword(password) || !allPoliciesAccepted))
            }
            className="w-full rounded-full"
          >
            {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Continue with Work Email"}
          </Button>
        </form>
        <p className="text-center text-xs text-muted-foreground">
          {mode === "signin" ? "New to Niko?" : "Already have an account?"}{" "}
          <button
            type="button"
            className="text-primary underline"
            onClick={() => setMode(mode === "signin" ? "signup" : "signin")}
          >
            {mode === "signin" ? "Create an account" : "Sign in"}
          </button>
        </p>
      </div>
    </div>
  );
}
