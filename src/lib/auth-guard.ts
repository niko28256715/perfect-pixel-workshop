import { redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

import { SUPER_ADMIN_EMAIL } from "./admin-identity";
export { SUPER_ADMIN_EMAIL } from "./admin-identity";

export class AccessDenied403Error extends Error {
  readonly status = 403;
  constructor(message = "403 Access Denied: Authorized Master Super-Admin credentials required.") {
    super(message);
    this.name = "AccessDenied403Error";
  }
}

/** Client-only guard: requires a signed-in user. Returns the user. */
export async function requireUser(redirectTo: string) {
  const { data } = await supabase.auth.getUser();
  if (!data.user)
    throw redirect({
      to: "/auth",
      search: { redirect: redirectTo, tier: undefined, mode: undefined },
    });
  return data.user;
}

/** Strict Super-Admin guard: requires exact email identity and a server-verified admin role. */
export async function requireAdmin() {
  const user = await requireUser("/admin");
  if (user.email?.trim().toLowerCase() !== SUPER_ADMIN_EMAIL) {
    throw new AccessDenied403Error();
  }

  const { data: isSuperAdmin, error } = await supabase.rpc("has_role", {
    _user_id: user.id,
    _role: "admin",
  });
  if (error || isSuperAdmin !== true) {
    throw new AccessDenied403Error();
  }
  return user;
}

/** Agency workspace requires a valid Supabase session + settled $2,500 onboarding (paid === true). */
export async function requireAgency() {
  const user = await requireUser("/agency/dashboard");
  if (user.email?.trim().toLowerCase() === SUPER_ADMIN_EMAIL) {
    const { data: isAdmin } = await supabase.rpc("has_role", {
      _user_id: user.id,
      _role: "admin",
    });
    if (isAdmin === true) return user;
  }

  const { data } = await supabase
    .from("agency_profiles")
    .select("paid")
    .eq("user_id", user.id)
    .maybeSingle();
  if (data?.paid !== true) {
    throw redirect({ to: "/plans" });
  }
  return user;
}
