import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { digitsOnly } from "@/lib/compliance";
import type { Json } from "@/integrations/supabase/types";

const crmProspectSchema = z.object({
  crmProspectId: z.string().trim().min(1).max(160),
  phone: z.string().trim().min(7).max(40),
  currentCarrier: z.string().trim().max(120).optional(),
  vehiclesCount: z.number().int().min(0).max(30).optional(),
  estimatedMileage: z.number().min(0).max(500000).optional(),
  deductiblePreference: z.enum(["$500", "$1,000", "$2,500"]).optional(),
  currentPremiumMonthly: z.number().min(0).max(100000).optional(),
});

const payloadSchema = z
  .object({
    leads: z.array(z.record(z.string(), z.unknown())),
  })
  .passthrough();

type AgencyStateQueryResult<T> = {
  data: T | null;
  error: { message: string } | null;
};

interface AgencyStateTableClient {
  select(columns: "payload"): {
    eq(
      column: "id",
      value: "shared",
    ): {
      maybeSingle(): Promise<AgencyStateQueryResult<{ payload: Json }>>;
    };
  };
  upsert(
    values: { id: "shared"; payload: Json; updated_at: string },
    options: { onConflict: "id" },
  ): Promise<{ error: { message: string } | null }>;
}

interface AgencyStateClient {
  from(table: "agency_state"): AgencyStateTableClient;
}

function isAuthorized(request: Request): boolean {
  const expected = process.env["CRM_SYNC_API_KEY"];
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!expected || !supplied) return false;
  const encoder = new TextEncoder();
  const expectedBytes = encoder.encode(expected);
  const suppliedBytes = encoder.encode(supplied);
  let difference = expectedBytes.length ^ suppliedBytes.length;
  const maxLength = Math.max(expectedBytes.length, suppliedBytes.length);
  for (let index = 0; index < maxLength; index++) {
    difference |= (expectedBytes[index] ?? 0) ^ (suppliedBytes[index] ?? 0);
  }
  return difference === 0;
}

export const Route = createFileRoute("/api/crm/prospects")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!process.env["CRM_SYNC_API_KEY"]) {
          return Response.json({ error: "CRM sync is not configured." }, { status: 503 });
        }
        if (!isAuthorized(request)) {
          return Response.json({ error: "Unauthorized." }, { status: 401 });
        }

        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
        }
        const parsed = crmProspectSchema.safeParse(body);
        if (!parsed.success) {
          return Response.json(
            { error: "Invalid prospect data.", details: parsed.error.flatten() },
            { status: 400 },
          );
        }

        try {
          const { supabaseAdmin: adminClient } =
            await import("@/integrations/supabase/client.server");
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const supabaseAdmin = adminClient as any;
          let rowPayload: unknown = null;

          const { data: appRow, error: appErr } = await supabaseAdmin
            .from("app_settings")
            .select("value")
            .eq("key", "agency_state")
            .maybeSingle();

          if (!appErr && appRow?.value) {
            rowPayload = appRow.value;
          } else {
            const { data: row, error: readError } = await supabaseAdmin
              .from("agency_state")
              .select("payload")
              .eq("id", "shared")
              .maybeSingle();
            if (readError) throw readError;
            rowPayload = row?.payload;
          }

          if (!rowPayload) {
            return Response.json(
              { error: "Shared agency state has not been initialized." },
              { status: 409 },
            );
          }

          const currentState = payloadSchema.safeParse(rowPayload);
          if (!currentState.success) {
            return Response.json(
              { error: "Shared agency state has an invalid leads payload." },
              { status: 500 },
            );
          }
          const phone = digitsOnly(parsed.data.phone);
          const leadIndex = currentState.data.leads.findIndex(
            (lead) =>
              lead["crmProspectId"] === parsed.data.crmProspectId ||
              (typeof lead["phone"] === "string" && digitsOnly(lead["phone"]) === phone),
          );
          if (leadIndex < 0) {
            return Response.json(
              { error: "No existing lead matches this CRM prospect." },
              { status: 404 },
            );
          }

          const leads = [...currentState.data.leads];
          const existingLead = leads[leadIndex];
          if (!existingLead) {
            return Response.json(
              { error: "Matching lead disappeared during sync." },
              { status: 409 },
            );
          }
          leads[leadIndex] = { ...existingLead, ...parsed.data };
          const payload = { ...currentState.data, leads } as Json;
          const { error: writeError } = await supabaseAdmin
            .from("app_settings")
            .upsert(
              { key: "agency_state", value: payload, updated_at: new Date().toISOString() },
              { onConflict: "key" },
            );
          if (writeError) throw writeError;

          return Response.json({ synced: true, crmProspectId: parsed.data.crmProspectId });
        } catch (error) {
          console.error("CRM prospect sync failed.", error);
          return Response.json({ error: "CRM prospect sync failed." }, { status: 500 });
        }
      },
    },
  },
});
