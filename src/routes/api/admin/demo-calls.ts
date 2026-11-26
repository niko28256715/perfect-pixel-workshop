import { createFileRoute } from "@tanstack/react-router";


export const Route = createFileRoute("/api/admin/demo-calls")({
  server: {
    handlers: {
      GET: async ({ request }) => handleDemoCallRequest(request, "count"),
      POST: async ({ request }) => handleDemoCallRequest(request, "reset"),
    },
  },
});

async function handleDemoCallRequest(
  request: Request,
  operation: "count" | "reset",
): Promise<Response> {
  const authorization = request.headers.get("authorization");
  const token = authorization?.match(/^Bearer\s+([^\s]+)$/i)?.[1];
  if (!token) return Response.json({ error: "Authentication required." }, { status: 401 });

  const supabaseUrl = process.env["SUPABASE_URL"];
  const serviceRoleKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!supabaseUrl || !serviceRoleKey) {
    return Response.json(
      { error: "Demo queue administration is not configured." },
      { status: 503 },
    );
  }

  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !data.user) {
      return Response.json({ error: "Invalid authentication." }, { status: 401 });
    }
    // Role is verified in the database, never inferred from the email address alone.
    const { data: isAdmin, error: roleError } = await supabaseAdmin.rpc("has_role", {
      _user_id: data.user.id,
      _role: "admin",
    });
    if (roleError || isAdmin !== true) {
      return Response.json({ error: "Forbidden." }, { status: 403 });
    }

    const endpoint = new URL("/rest/v1/demo_calls", supabaseUrl);
    const response = await fetch(
      operation === "count" ? `${endpoint}?select=*&limit=1` : endpoint,
      {
        method: operation === "count" ? "HEAD" : "DELETE",
        headers: {
          apikey: serviceRoleKey,
          authorization: `Bearer ${serviceRoleKey}`,
          ...(operation === "count"
            ? { Prefer: "count=exact", Range: "0-0" }
            : { Prefer: "return=minimal,count=exact" }),
        },
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      },
    );

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`Demo call ${operation} failed with HTTP ${response.status}:`, errorText);
      return Response.json({ error: "The demo call queue request failed." }, { status: 502 });
    }

    if (operation === "count") {
      const total = response.headers.get("content-range")?.match(/\/(\d+)$/)?.[1];
      if (total === undefined) {
        return Response.json(
          { error: "The demo call queue count was unavailable." },
          { status: 502 },
        );
      }
      return Response.json({ count: Number(total) });
    }

    const cleared = response.headers.get("content-range")?.match(/\/(\d+)$/)?.[1];
    if (cleared === undefined) {
      return Response.json(
        { error: "The demo call queue reset was not confirmed." },
        { status: 502 },
      );
    }
    return Response.json({ cleared: Number(cleared) });
  } catch (error) {
    console.error("Demo call queue administration failed.", error);
    return Response.json({ error: "Demo call queue administration failed." }, { status: 500 });
  }
}
