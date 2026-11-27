import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isSuperAdminEmail } from "./admin-identity";
import { normalizeDncPhone } from "./tcpa-guard";

export const recordDncEntry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      phoneNumber: z.string().min(8).max(40),
      reason: z.string().trim().min(1).max(240),
      agencyId: z.string().uuid().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const requestedAgencyId = data.agencyId?.trim();
    let targetAgencyId = context.userId;

    if (requestedAgencyId && requestedAgencyId !== context.userId) {
      const email = String(context.claims?.["email"] ?? "");
      const { data: isAdmin, error: roleError } = await context.supabase.rpc("has_role", {
        _user_id: context.userId,
        _role: "admin",
      });
      if (roleError || isAdmin !== true || !isSuperAdminEmail(email)) {
        throw new Error("Forbidden: Cross-tenant lead suppression is not permitted.");
      }
      targetAgencyId = requestedAgencyId;
    }

    const { error } = await context.supabase.rpc("record_dnc_entry", {
      p_phone: normalizeDncPhone(data.phoneNumber),
      p_reason: data.reason,
      p_agency: targetAgencyId,
    });
    if (error) throw new Error("The opt-out could not be saved. Calling must remain paused.");
    return { suppressed: true };
  });