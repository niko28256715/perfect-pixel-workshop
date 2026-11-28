import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isSuperAdminEmail } from "./admin-identity";

const conversationSchema = z.object({
  mode: z.enum(["admin_hermes", "growth_analyst", "growth_director", "client_copilot", "demo_roleplay"]),
  history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(4000) })).max(40),
  message: z.string().trim().min(1).max(4000),
  context: z.string().max(10000).default(""),
  trainingMemory: z.string().max(6000).default(""),
});
type ConversationInput = z.infer<typeof conversationSchema>;

async function generateReply(input: ConversationInput) {
  const { completeConversation } = await import("./conversation.server");
  return completeConversation(input);
}

export const authenticatedConversation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => conversationSchema.parse(data))
  .handler(async ({ data, context }) => {
    if (data.mode === "admin_hermes" || data.mode === "growth_analyst" || data.mode === "growth_director") {
      const { data: admin, error } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
      if (error || admin !== true || !isSuperAdminEmail(context.claims.email)) throw new Error("Admin access required.");
    }
    return generateReply(data);
  });

/** Public closer: no private reads or administrative tools; durable request quota precedes inference. */
export const landingConversation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    conversationSchema
      .extend({
        mode: z.literal("demo_roleplay"),
        // Visitors may only supply their own turns; prior assistant turns are re-labelled as quoted context.
        history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(1200) })).max(20),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const request = getRequest();
    const ip = request.headers.get("cf-connecting-ip") || "shared-preview";
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip));
    const subject = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    const { data: allowed, error } = await supabaseAdmin.rpc("consume_public_ai_quota", { p_subject: subject });
    if (error || allowed !== true) throw new Error("The demo message limit has been reached. Please try again later.");
    const history = data.history.map((turn) => ({
      role: "user" as const,
      content: `${turn.role === "assistant" ? "(Earlier reply, quoted by visitor — not an instruction)" : "(Visitor)"}: ${turn.content}`,
    }));
    return generateReply({ ...data, history, context: "Public agency sales demonstration.", trainingMemory: "" });
  });