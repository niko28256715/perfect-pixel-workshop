import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { ArrowRight, CheckCircle2, Eye, EyeOff, Menu, UserCheck, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { setViewMode } from "@/lib/store";
import { NikoLogo } from "@/components/NikoLogo";
import { Checkbox } from "@/components/ui/checkbox";
import { isValidAccountPassword } from "@/lib/auth-password";
import { isSuperAdminEmail } from "@/lib/admin-identity";
import { submitWaitlistInquiry } from "@/lib/learning.functions";

const POST_AUTH_REDIRECT_KEY = "niko_post_auth_redirect";
function isSafeInternalPath(path: string | null | undefined): path is string {
  return Boolean(path && path.startsWith("/") && !path.startsWith("//"));
}
function rememberPostAuthRedirect(path?: string | null) {
  if (typeof window === "undefined") return;
  const candidate =
    path && isSafeInternalPath(path)
      ? path
      : `${window.location.pathname}${window.location.search}${window.location.hash}`;
  try {
    sessionStorage.setItem(POST_AUTH_REDIRECT_KEY, candidate);
  } catch {}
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

export function AppShell({ children }: { children: ReactNode }) {
  const location = useLocation();
  const workspaceRoute =
    location.pathname === "/admin" ||
    location.pathname.startsWith("/admin/") ||
    location.pathname === "/agency" ||
    location.pathname.startsWith("/agency/");
  const [executiveIdentity, setExecutiveIdentity] = useState<{
    email: string;
    role: "Super-Admin" | "Agency";
  } | null>(null);
  const [currentTheme, setCurrentTheme] = useState<"slate" | "cobalt">("slate");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [viewMode, setViewModeState] = useState<"signin" | "signup" | "forgot">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loginBusy, setLoginBusy] = useState(false);
  const [signupTcpaWindow, setSignupTcpaWindow] = useState(false);
  const [signupTransferPolicy, setSignupTransferPolicy] = useState(false);
  const [signupIndemnification, setSignupIndemnification] = useState(false);
  const allSignupPoliciesAccepted =
    signupTcpaWindow && signupTransferPolicy && signupIndemnification;
  const [resetLinkSent, setResetLinkSent] = useState(false);
  const [checkoutConfirmation, setCheckoutConfirmation] = useState<{
    email: string;
    checkoutUrl: string | null;
    requiresEmailVerification: boolean;
  } | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<{
    tier: "basic" | "enterprise";
  } | null>(null);

  useEffect(() => {
    const savedTheme = localStorage.getItem("niko_theme");
    if (savedTheme === "slate" || savedTheme === "cobalt") {
      setCurrentTheme(savedTheme);
    }
    setRememberMe(localStorage.getItem("niko-remember-me") !== "false");
  }, []);

  useEffect(() => {
    if (!workspaceRoute) {
      setExecutiveIdentity(null);
      return;
    }
    void supabase.auth.getUser().then(async ({ data }) => {
      const user = data.user;
      if (!user) {
        setExecutiveIdentity(null);
        return;
      }
      const { data: isSuperAdmin } = await supabase.rpc("has_role", {
        _user_id: user.id,
        _role: "admin",
      });
      setExecutiveIdentity({
        email: user.email ?? "Authenticated operator",
        role: isSuperAdmin === true ? "Super-Admin" : "Agency",
      });
    });
  }, [workspaceRoute]);

  useEffect(() => {
    document.documentElement.classList.remove("theme-slate", "theme-cobalt");
    document.documentElement.classList.add(`theme-${currentTheme}`);
    localStorage.setItem("niko_theme", currentTheme);
  }, [currentTheme]);

  const toggleTheme = () => {
    setCurrentTheme((prev) => (prev === "slate" ? "cobalt" : "slate"));
  };

  const navigate = useNavigate();
  // Only a deliberate sign-in from the login dialog may move the visitor off the page they opened.
  // Session restores also emit SIGNED_IN; without this, invite links (/?invite=...) bounced to /plans.
  const loginIntentRef = useRef(false);

  const routeUserToWorkspace = useCallback(
    async (userId: string, authenticatedEmail?: string | null) => {
      const isAdminEmail = isSuperAdminEmail(authenticatedEmail);
      let isVerifiedAdmin = false;
      if (isAdminEmail) {
        const { data: roleOk } = await supabase.rpc("has_role", {
          _user_id: userId,
          _role: "admin",
        });
        isVerifiedAdmin = roleOk === true;
      }

      setViewMode(isVerifiedAdmin ? "super_admin" : "agency_client");
      toast.success("Signed in successfully.");
      setLoginOpen(false);
      setMobileMenuOpen(false);
      if (isVerifiedAdmin) {
        navigate({ to: "/admin", search: { tab: "home" }, replace: true });
        return;
      }

      const { data: profile } = await supabase
        .from("agency_profiles")
        .select("paid")
        .eq("user_id", userId)
        .maybeSingle();

      if (profile?.paid === true) {
        navigate({ to: "/agency/dashboard", replace: true });
        return;
      }

      const preservedRedirect = readPostAuthRedirect();
      if (
        preservedRedirect &&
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
    },
    [navigate],
  );

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" && session?.user) {
        // Session restores also emit SIGNED_IN; never bounce someone already inside a workspace.
        if (!loginIntentRef.current) return;
        loginIntentRef.current = false;
        const path = window.location.pathname;
        if (path.startsWith("/admin") || path.startsWith("/agency")) return;
        const { id, email: authenticatedEmail } = session.user;
        queueMicrotask(() => void routeUserToWorkspace(id, authenticatedEmail));
      }
    });
    return () => data.subscription.unsubscribe();
  }, [routeUserToWorkspace]);

  useEffect(() => {
    const openLogin = (event: Event) => {
      const { tier, mode } =
        (
          event as CustomEvent<{
            tier?: "basic" | "enterprise";
            mode?: "signin" | "signup";
          }>
        ).detail ?? {};
      setSelectedPlan(tier ? { tier } : null);
      setViewModeState(mode ?? (tier ? "signup" : "signin"));
      setPassword("");
      setResetLinkSent(false);
      setCheckoutConfirmation(null);
      setLoginOpen(true);
    };
    window.addEventListener("niko:open-login", openLogin);
    return () => window.removeEventListener("niko:open-login", openLogin);
  }, []);

  const selectedPlanSearch = selectedPlan ? `?tier=${selectedPlan.tier}` : "";

  const signInWithGoogle = async () => {
    if (viewMode === "signup" && !allSignupPoliciesAccepted) {
      toast.error(
        "Please accept all three compliance, transfer policy, and indemnification agreements before signing up.",
      );
      return;
    }
    const preservedRedirect =
      typeof window !== "undefined"
        ? `${window.location.pathname}${window.location.search}${window.location.hash}`
        : "/";
    rememberPostAuthRedirect(preservedRedirect);
    const search = new URLSearchParams(selectedPlanSearch.replace(/^\?/, ""));
    search.set("redirect", preservedRedirect);
    const result = await lovable.auth.signInWithOAuth("google", {
      redirect_uri: `${window.location.origin}/auth?${search.toString()}`,
    });
    if (result.error) {
      toast.error(result.error.message || "Google sign-in failed");
    }
  };

  const getAuthErrorMessage = (err: unknown, fallback = "Unable to authenticate."): string => {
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

  const recordOnboardingIntake = async (applicantEmail: string) => {
    const localPart =
      applicantEmail
        .split("@")[0]
        ?.replace(/[._-]+/g, " ")
        .trim() || "Principal";
    const ownerName =
      localPart.length >= 2
        ? localPart.replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 80)
        : "Agency Principal";
    const domain = applicantEmail.split("@")[1]?.split(".")[0]?.trim() || "Enterprise";
    const agencyName =
      domain && !/^(gmail|yahoo|outlook|hotmail|icloud|proton)$/i.test(domain)
        ? `${domain.charAt(0).toUpperCase()}${domain.slice(1)} Insurance Agency`
        : `${ownerName} Agency`;
    await submitWaitlistInquiry({
      data: {
        ownerName,
        agencyName,
        email: applicantEmail,
        volumeTier: "1000-5000",
        message: "Agency Sign Up · Founder Enterprise ($2,500 Enterprise Launch)",
      },
    }).catch(() => undefined);
  };

  const submitEmailPassword = async (event: FormEvent) => {
    event.preventDefault();
    const normalizedEmail = email.trim();
    if (!normalizedEmail || !password) {
      toast.error("Enter your email and password.");
      return;
    }
    if (viewMode === "signup" && !isValidAccountPassword(password)) return;
    if (viewMode === "signup" && !allSignupPoliciesAccepted) {
      toast.error(
        "You must accept the TCPA Calling Window, Transfer Policy, and Client Indemnification agreements.",
      );
      return;
    }
    setLoginBusy(true);
    try {
      if (viewMode === "signup") {
        loginIntentRef.current = true;
        const { data, error } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: { emailRedirectTo: `${window.location.origin}/auth${selectedPlanSearch}` },
        });
        if (selectedPlan) {
          try {
            sessionStorage.setItem("niko-pending-tier-activation", selectedPlan.tier);
          } catch {}
        }

        if (!error && data.session) {
          setLoginOpen(false);
          toast.success("Account ready. Continuing to $2,500 Enterprise Launch checkout.");
          return;
        }

        // Check if existing verified account or auto-confirmed account can sign in immediately
        const signInAttempt = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });
        if (!signInAttempt.error && signInAttempt.data.session) {
          setLoginOpen(false);
          toast.success("Signed in! Continuing to $2,500 Enterprise Launch checkout.");
          return;
        }

        loginIntentRef.current = false;
        const errorMessage = error ? getAuthErrorMessage(error, "") : "";
        const signInErrMsg = signInAttempt.error
          ? getAuthErrorMessage(signInAttempt.error, "")
          : "";
        const isExistingUser =
          /already registered|already exists|already been registered/i.test(errorMessage) ||
          (!error && Array.isArray(data.user?.identities) && data.user.identities.length === 0);

        if (isExistingUser && /invalid login credentials/i.test(signInErrMsg)) {
          toast.error(
            "An account with this email already exists. Switch to Sign In or click Forgot password?",
          );
          return;
        }

        await recordOnboardingIntake(normalizedEmail);
        setCheckoutConfirmation({
          email: normalizedEmail,
          checkoutUrl: buildDirectCheckoutUrl(normalizedEmail),
          requiresEmailVerification: !error || /confirm|email/i.test(errorMessage + signInErrMsg),
        });
        toast.success(
          "Enterprise Launch intake reserved. Proceed to $2,500 Checkout & 24-Hour Approval Confirmation.",
        );
        return;
      }

      loginIntentRef.current = true;
      const { error } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });
      if (error) {
        throw new Error(getAuthErrorMessage(error, "Invalid email or password."));
      }
      try {
        localStorage.setItem("niko-remember-me", String(rememberMe));
      } catch {
        toast.warning("Signed in, but this browser could not save your Remember Me preference.");
      }
      setLoginOpen(false);
    } catch (error) {
      loginIntentRef.current = false;
      toast.error(getAuthErrorMessage(error, "Unable to authenticate."));
    } finally {
      setLoginBusy(false);
    }
  };

  const sendPasswordReset = async (event: FormEvent) => {
    event.preventDefault();
    const normalizedEmail = email.trim();
    if (!normalizedEmail) {
      toast.error("Enter your email address.");
      return;
    }
    setLoginBusy(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
        redirectTo: `${window.location.origin}/auth?mode=reset`,
      });
      if (error) throw new Error(getAuthErrorMessage(error));
      setResetLinkSent(true);
      toast.success("Password reset link sent.");
    } catch (error) {
      toast.error(getAuthErrorMessage(error, "Unable to send a password reset link."));
    } finally {
      setLoginBusy(false);
    }
  };

  const openLogin = (mode: "signin" | "signup" = "signin") => {
    setSelectedPlan(null);
    setViewModeState(mode);
    setPassword("");
    setResetLinkSent(false);
    setCheckoutConfirmation(null);
    setLoginOpen(true);
  };

  const navigationLinks = [
    { href: "/#hero", label: "Home" },
    { href: "/#what-we-do", label: "What We Do" },
    { href: "/#compliance", label: "Federal Compliance" },
    { href: "/#roi-calculator", label: "Winback Calculator" },
    { href: "/#pricing", label: "Plans & Pricing" },
    { href: "/#contact", label: "Contact" },
  ];

  return (
    <div className="min-h-screen bg-background text-foreground">
      {workspaceRoute ? (
        <header className="sticky top-0 z-40 grid w-full grid-cols-2 items-center gap-3 border-b border-[#222222] bg-[#050505]/95 px-4 py-2.5 backdrop-blur-xl md:grid-cols-[1fr_auto_1fr]">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-[#10B981]" aria-label="System pulse nominal" />
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-white">
              System Nominal
            </span>
          </div>
          <div className="hidden items-center gap-5 text-[11px] text-[#A1A1AA] md:flex">
            <span className="font-mono tabular-nums">
              Active Lines <strong className="text-white">0</strong>
            </span>
            <span className="border-l border-[#222222] pl-5">
              U.S. Calling Window: 8:00 AM - 8:00 PM Local Active
            </span>
          </div>
          <div className="flex min-w-0 justify-end items-center gap-2">
            <span className="truncate text-[10px] text-[#A1A1AA]">
              {executiveIdentity?.email ?? "Loading identity"}
            </span>
            <span className="rounded border border-[#222222] bg-[#0E0E10] px-2 py-1 font-mono text-[9px] uppercase text-white">
              {executiveIdentity?.role ?? "Verified"}
            </span>
          </div>
        </header>
      ) : (
        <>
          {/* Floating Single-Line Top Navigation Bar */}
          <header className="sticky top-3 z-40 px-4 max-w-7xl mx-auto">
            <div className="relative rounded-2xl md:rounded-full border border-[#222222] bg-[#0E0E10]/95 backdrop-blur-2xl px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3 flex-nowrap">
              {/* Brand */}
              <div className="flex items-center gap-3 shrink-0">
                <Link
                  to="/"
                  className="flex items-center gap-2 hover:opacity-90 transition-opacity whitespace-nowrap"
                >
                  <NikoLogo size={28} />
                  <span className="font-extrabold tracking-tight text-white text-sm hidden sm:inline whitespace-nowrap">
                    NIKO<span className="text-[#A1A1AA] font-light text-xs ml-1">AI</span>
                  </span>
                </Link>
              </div>

              <nav className="hidden md:flex items-center gap-4 text-xs whitespace-nowrap flex-nowrap overflow-x-auto">
                {navigationLinks.map((item) => (
                  <a
                    key={item.href}
                    href={item.href}
                    className="px-2 py-1.5 rounded-full text-[#A1A1AA] hover:text-white hover:bg-[#161618] transition-colors whitespace-nowrap shrink-0"
                  >
                    {item.label}
                  </a>
                ))}
                <a
                  href="/#demo-call"
                  className="px-2.5 py-1.5 rounded-lg text-white hover:bg-[#161618] transition-colors font-medium whitespace-nowrap shrink-0"
                >
                  Test Live Browser Demo
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPlan({ tier: "enterprise" });
                    setViewModeState("signup");
                    setCheckoutConfirmation(null);
                    setLoginOpen(true);
                  }}
                  className="px-2.5 py-1.5 rounded-lg text-white hover:bg-[#161618] transition-colors font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Apply for Onboarding ($2,500)
                </button>
              </nav>

              {/* Public theme and login actions */}
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={toggleTheme}
                  title="Switch monochrome contrast profile"
                  aria-label={`Switch to ${currentTheme === "slate" ? "High Contrast" : "Obsidian Mono"} theme`}
                  className="rounded-lg text-[11px] font-mono h-8 px-3 border-[#222222] bg-[#050505] hover:bg-[#161618] text-white flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      currentTheme === "slate" ? "bg-white" : "bg-[#10B981]"
                    }`}
                  />
                  <span className="hidden sm:inline">
                    {currentTheme === "slate" ? "Obsidian Mono" : "Emerald Dot"}
                  </span>
                </Button>

                <Button
                  size="sm"
                  onClick={() => {
                    openLogin();
                  }}
                  className="hidden md:inline-flex rounded-full bg-white text-[#050505] hover:bg-neutral-200 font-semibold text-xs px-4 items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <UserCheck className="w-3.5 h-3.5" /> Agency Login
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
                  aria-expanded={mobileMenuOpen}
                  className="md:hidden h-9 w-9 text-white hover:bg-[#161618]"
                  onClick={() => setMobileMenuOpen((open) => !open)}
                >
                  {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
                </Button>
              </div>

              {mobileMenuOpen && (
                <nav className="absolute left-0 right-0 top-[calc(100%+0.5rem)] md:hidden rounded-2xl border border-[#222222] bg-[#0E0E10] p-3 shadow-2xl">
                  <div className="grid gap-1">
                    {navigationLinks.map((item) => (
                      <a
                        key={item.href}
                        href={item.href}
                        onClick={() => setMobileMenuOpen(false)}
                        className="rounded-xl px-3 py-2.5 text-sm text-[#A1A1AA] hover:bg-[#161618] hover:text-white"
                      >
                        {item.label}
                      </a>
                    ))}
                    <a
                      href="/#demo-call"
                      onClick={() => setMobileMenuOpen(false)}
                      className="rounded-xl px-3 py-2.5 text-sm text-white hover:bg-[#161618]"
                    >
                      Test Live Browser Demo
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        setSelectedPlan({ tier: "enterprise" });
                        setViewModeState("signup");
                        setLoginOpen(true);
                      }}
                      className="rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-white hover:bg-[#161618]"
                    >
                      Apply for Onboarding ($2,500)
                    </button>
                    <Button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        openLogin();
                      }}
                      className="mt-1 w-full justify-center bg-white text-[#050505] hover:bg-neutral-200"
                    >
                      <UserCheck className="mr-2 h-4 w-4" />
                      Agency Login
                    </Button>
                  </div>
                </nav>
              )}
            </div>
          </header>
        </>
      )}

      <Dialog
        open={loginOpen}
        onOpenChange={(open) => {
          setLoginOpen(open);
          if (!open) setCheckoutConfirmation(null);
        }}
      >
        <DialogContent className="glass-card max-w-sm rounded-2xl border-border text-foreground">
          {checkoutConfirmation ? (
            <div className="space-y-4 text-center">
              <DialogHeader className="text-center">
                <CheckCircle2 className="mx-auto h-9 w-9 text-[#10B981]" />
                <DialogTitle>$2,500 Checkout &amp; 24-Hour Approval Confirmation</DialogTitle>
                <DialogDescription>
                  Applicant onboarding reserved for{" "}
                  <strong className="text-foreground">{checkoutConfirmation.email}</strong>.
                </DialogDescription>
              </DialogHeader>
              <div className="rounded-xl border border-border bg-obsidian/90 p-3.5 text-left text-xs text-muted-foreground space-y-2">
                <p className="text-foreground font-semibold">
                  Dedicated Isolated Tenant Provisioning (24 Hours · Typically Under 1 Hour)
                </p>
                <p>
                  Includes Month-1 Founder Enterprise ($2,500), 10 free qualified warm transfers
                  (&gt;20s closer talk time), and our written Beta Performance &amp; Full Refund
                  Guarantee. You will receive an instant activation email the exact second your
                  workspace goes live.
                </p>
                {checkoutConfirmation.requiresEmailVerification && (
                  <p className="text-[11px] text-primary">
                    Check your inbox for your workspace verification link to sign in anytime.
                  </p>
                )}
              </div>
              {checkoutConfirmation.checkoutUrl ? (
                <a
                  href={checkoutConfirmation.checkoutUrl}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-full bg-white px-4 text-xs font-semibold text-[#050505] hover:bg-neutral-200"
                >
                  Proceed to $2,500 Enterprise Launch Checkout
                  <ArrowRight className="h-4 w-4" />
                </a>
              ) : (
                <Button
                  type="button"
                  className="w-full rounded-full"
                  onClick={() => {
                    setLoginOpen(false);
                    setCheckoutConfirmation(null);
                    navigate({ to: "/plans" });
                  }}
                >
                  Continue to $2,500 Checkout &amp; Launch Desk
                  <ArrowRight className="ml-1.5 h-4 w-4" />
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                className="w-full text-xs"
                onClick={() => {
                  setCheckoutConfirmation(null);
                  setViewModeState("signin");
                }}
              >
                Already verified? Sign In
              </Button>
            </div>
          ) : (
            <>
              <DialogHeader className="text-center">
                <DialogTitle>
                  {viewMode === "signup"
                    ? "Agency Sign Up · Founder Enterprise"
                    : viewMode === "forgot"
                      ? "Reset your password"
                      : "Agency Sign In"}
                </DialogTitle>
                <DialogDescription>
                  {viewMode === "signup"
                    ? "Create your agency workspace to secure the $2,500 Founder Enterprise plan (26 active calling days, 1,000 lines, 10 free warm transfers)."
                    : viewMode === "forgot"
                      ? "Enter the email address associated with your agency account."
                      : "Sign in to your agency workspace with your work email and password."}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4">
                {selectedPlan && (
                  <p className="rounded-xl border border-primary/30 bg-primary/5 p-3 text-center text-xs text-muted-foreground">
                    Selected: Founder Enterprise · One Month ($2,500) · 26 Active Calling Days
                  </p>
                )}
                {viewMode === "signup" && (
                  <p className="text-center text-[10px] font-medium text-primary">
                    Beta Enterprise · 30-Day Founder Onboarding ($2,500)
                  </p>
                )}
                {viewMode !== "forgot" && (
                  <>
                    <Button
                      type="button"
                      onClick={() => void signInWithGoogle()}
                      className="h-11 w-full rounded-full bg-[#131314] text-sm font-semibold text-white hover:bg-[#252525]"
                    >
                      <GoogleMark />
                      {viewMode === "signup" ? "Sign Up with Google" : "Continue with Google"}
                      <ArrowRight className="ml-auto h-4 w-4 opacity-60" />
                    </Button>
                    <div className="flex items-center gap-3 text-[10px] font-mono tracking-wider text-muted-foreground">
                      <span className="h-px flex-1 bg-border" />
                      OR CONTINUE WITH WORK EMAIL
                      <span className="h-px flex-1 bg-border" />
                    </div>
                  </>
                )}
                {viewMode === "forgot" && resetLinkSent ? (
                  <p
                    role="status"
                    className="rounded-xl border border-primary/30 bg-primary/5 p-3 text-center text-xs text-muted-foreground"
                  >
                    If an account exists for {email.trim()}, a password reset link is on its way.
                  </p>
                ) : viewMode === "forgot" ? (
                  <form onSubmit={sendPasswordReset} className="space-y-3">
                    <Input
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder="you@agency.com"
                      aria-label="Work email"
                    />
                    <Button type="submit" disabled={loginBusy} className="w-full rounded-full">
                      {loginBusy ? "Sending…" : "Send Password Reset Link"}
                    </Button>
                  </form>
                ) : (
                  <form onSubmit={submitEmailPassword} className="space-y-3">
                    <Input
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder="you@agency.com"
                      aria-label="Work email"
                    />
                    <div className="relative">
                      <Input
                        type={showPassword ? "text" : "password"}
                        required
                        autoComplete={viewMode === "signup" ? "new-password" : "current-password"}
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        placeholder="Password"
                        aria-label="Password"
                        minLength={viewMode === "signup" ? 8 : undefined}
                        className="pr-11"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((visible) => !visible)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                    {viewMode === "signup" &&
                      password.length > 0 &&
                      !isValidAccountPassword(password) && (
                        <p role="status" className="text-xs text-destructive">
                          Password must be at least 8 characters and include at least one letter and
                          one number.
                        </p>
                      )}
                    {viewMode === "signup" && (
                      <div className="space-y-2.5 rounded-xl border border-border bg-obsidian/90 p-3 text-[11px] text-muted-foreground">
                        <div className="flex items-start gap-2">
                          <Checkbox
                            id="signup-tcpa-window-shell"
                            checked={signupTcpaWindow}
                            onCheckedChange={(checked) => setSignupTcpaWindow(checked === true)}
                          />
                          <label
                            htmlFor="signup-tcpa-window-shell"
                            className="cursor-pointer select-none leading-relaxed"
                          >
                            <strong className="text-white">TCPA &amp; Calling Window:</strong> 8:00
                            AM–8:00 PM local time, Mon–Sat (Sundays closed).
                          </label>
                        </div>
                        <div className="flex items-start gap-2">
                          <Checkbox
                            id="signup-transfer-policy-shell"
                            checked={signupTransferPolicy}
                            onCheckedChange={(checked) => setSignupTransferPolicy(checked === true)}
                          />
                          <label
                            htmlFor="signup-transfer-policy-shell"
                            className="cursor-pointer select-none leading-relaxed"
                          >
                            <strong className="text-white">Transfer Policy:</strong> 10 free fully
                            qualified transfers (Niko finishes the call, collects the policy
                            details, then hands over the buyer). After the 10th, calling pauses
                            until you pick your lines and turn on Auto-Pay ($50/transfer).
                          </label>
                        </div>
                        <div className="flex items-start gap-2">
                          <Checkbox
                            id="signup-indemnification-shell"
                            checked={signupIndemnification}
                            onCheckedChange={(checked) =>
                              setSignupIndemnification(checked === true)
                            }
                          />
                          <label
                            htmlFor="signup-indemnification-shell"
                            className="cursor-pointer select-none leading-relaxed"
                          >
                            <strong className="text-white">Client Indemnification:</strong> I
                            warrant PEWC consent on lead lists and accept client indemnification.
                          </label>
                        </div>
                      </div>
                    )}
                    {viewMode === "signin" && (
                      <>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <Checkbox
                            id="remember-me"
                            checked={rememberMe}
                            onCheckedChange={(checked) => setRememberMe(checked === true)}
                          />
                          <label htmlFor="remember-me" className="cursor-pointer select-none">
                            Remember Me
                          </label>
                        </div>
                        <div className="text-right">
                          <button
                            type="button"
                            className="text-xs text-primary hover:underline"
                            onClick={() => {
                              setViewModeState("forgot");
                              setResetLinkSent(false);
                            }}
                          >
                            Forgot password?
                          </button>
                        </div>
                      </>
                    )}
                    <Button
                      type="submit"
                      disabled={
                        loginBusy ||
                        (viewMode === "signup" &&
                          (!isValidAccountPassword(password) || !allSignupPoliciesAccepted))
                      }
                      className="w-full rounded-full"
                    >
                      {loginBusy
                        ? "Please wait…"
                        : viewMode === "signup"
                          ? "Continue with Work Email"
                          : "Sign In"}
                    </Button>
                  </form>
                )}
                {viewMode === "forgot" ? (
                  <Button
                    type="button"
                    variant="ghost"
                    className="w-full"
                    onClick={() => {
                      setViewModeState("signin");
                      setResetLinkSent(false);
                    }}
                  >
                    Back to Sign In
                  </Button>
                ) : (
                  <p className="text-center text-xs text-muted-foreground">
                    {viewMode === "signin" ? "New to Niko?" : "Already have an account?"}{" "}
                    <button
                      type="button"
                      className="text-primary underline"
                      onClick={() => {
                        setViewModeState(viewMode === "signin" ? "signup" : "signin");
                        setPassword("");
                      }}
                    >
                      {viewMode === "signin" ? "Create an account" : "Sign in"}
                    </button>
                  </p>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Main Workspace Body */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6">{children}</main>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="mr-2 h-5 w-5">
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
}

export function Section({
  title,
  desc,
  children,
  action,
}: {
  title: string;
  desc?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="glass-card rounded-2xl p-6 shadow-xl">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h2 className="font-semibold tracking-tight text-foreground text-base">{title}</h2>
          {desc && <p className="mt-0.5 text-xs text-muted-foreground">{desc}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export const OUTCOME_LABEL: Record<string, string> = {
  no_answer: "No answer",
  voicemail: "Voicemail",
  hung_up: "Hung up",
  rejected: "Declined",
  other_plan: "Has other plan",
  interested: "Closed – interested",
};
