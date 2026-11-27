import { redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { getAgencyAccessStatus } from "./platform.functions";

import { isSuperAdminEmail } from "./admin-identity";
export { isSuperAdminEmail, SUPER_ADMIN_EMAIL, SUPER_ADMIN_EMAILS } from "./admin-identity";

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

/** Strict Super-Admin guard: requires whitelisted email identity and a server-verified admin role. */
export async function requireAdmin() {
  const user = await requireUser("/admin");
  if (!isSuperAdminEmail(user.email)) {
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

/** Agency workspace requires a valid Supabase session + settled $2,500 onboarding (paid === true) + Super-Admin approval (approved === true). */
export async function requireAgency() {
  const user = await requireUser("/agency/dashboard");
  if (isSuperAdminEmail(user.email)) {
    const { data: isAdmin } = await supabase.rpc("has_role", {
      _user_id: user.id,
      _role: "admin",
    });
    if (isAdmin === true) return user;
  }

  let status: Awaited<ReturnType<typeof getAgencyAccessStatus>>;
  try {
    status = await getAgencyAccessStatus();
  } catch {
    throw redirect({ to: "/plans" });
  }

  if (status?.paid !== true) {
    throw redirect({ to: "/plans" });
  }
  if (status?.approved !== true) {
    throw redirect({ to: "/plans", search: { payment: "received" } });
  }
  return user;
}
