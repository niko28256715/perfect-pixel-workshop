import { z } from "zod";

export const lemonOrderSchema = z.object({
  meta: z.object({ event_name: z.string(), custom_data: z.object({ tenant_id: z.string().uuid() }) }),
  data: z.object({ id: z.string().min(1), attributes: z.object({
    status: z.string(), currency: z.string(), total: z.number().int().positive(),
    store_id: z.union([z.number(), z.string()]),
    first_order_item: z.object({ variant_id: z.union([z.number(), z.string()]) }),
  }) }),
});

export function validatePaidOrder(payload: unknown, config: { storeId: string; setupVariant: string; walletVariant: string }) {
  const order = lemonOrderSchema.parse(payload);
  if (order.meta.event_name !== "order_created" || order.data.attributes.status !== "paid") return null;
  const attrs = order.data.attributes;
  if (attrs.currency.toUpperCase() !== "USD" || String(attrs.store_id) !== config.storeId) throw new Error("Unrecognized payment currency or store.");
  const variant = String(attrs.first_order_item.variant_id);
  const type = variant === config.setupVariant ? "setup" : variant === config.walletVariant ? "wallet" : null;
  if (!type) throw new Error("Unrecognized product variant.");
  if ((type === "setup" && attrs.total !== 250000) || (type === "wallet" && attrs.total < 5000)) throw new Error("Incorrect payment amount.");
  return { eventId: `lemonsqueezy:${order.data.id}`, agencyId: order.meta.custom_data.tenant_id, cents: attrs.total, type };
}