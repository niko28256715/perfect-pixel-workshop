import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { normalizeDncPhone } from "./tcpa-guard";

export const recordDncEntry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ phoneNumber: z.string().min(8).max(40), reason: z.string().trim().min(1).max(240), agencyId: z.string().uuid().optional() }))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("record_dnc_entry", { p_phone: normalizeDncPhone(data.phoneNumber), p_reason: data.reason, p_agency: data.agencyId ?? context.userId });
    if (error) throw new Error("The opt-out could not be saved. Calling must remain paused.");
    return { suppressed: true };
  });