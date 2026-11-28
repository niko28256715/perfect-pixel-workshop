import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/cron/niko-autopilot")({
  server: {
    handlers: {
      GET: async ({ request }) => handleAutopilotCron(request),
      POST: async ({ request }) => handleAutopilotCron(request),
    },
  },
});

async function handleAutopilotCron(request: Request): Promise<Response> {
  const cronSecret = process.env["CRON_SECRET"]?.trim();
  if (!cronSecret) {
    return Response.json({ error: "Cron trigger is not configured." }, { status: 503 });
  }
  const auth = request.headers.get("authorization") || "";
  const bearer = auth.match(/^Bearer\s+([^\s]+)$/i)?.[1] || "";
  if (bearer !== cronSecret) {
    return Response.json({ error: "Unauthorized cron trigger." }, { status: 401 });
  }

  try {
    const { runAutonomousHunter } = await import("../../../../niko-brain/autopilot/hunter");
    const envOverride = (process.env["NIKO_AUTOPILOT_MODE"] || process.env["AUTOPILOT_MODE"] || "hyper_aggressive").trim();
    const mode =
      envOverride === "comfort" || envOverride === "aggressive_scale" || envOverride === "hyper_aggressive"
        ? envOverride
        : "hyper_aggressive";

    if (mode === "comfort") {
      return Response.json({ ok: true, skipped: true, reason: "comfort_mode", mode, ranAt: new Date().toISOString() });
    }

    await runAutonomousHunter({
      runOnce: true,
      intervalMs: 60_000,
      nichesPerCycle: mode === "hyper_aggressive" ? 4 : 1,
      getMode: () => mode,
    });

    return Response.json({ ok: true, mode, ranAt: new Date().toISOString() });
  } catch (error) {
    console.error("Niko autopilot cron tick failed.", error);
    return Response.json({ ok: false, error: "Autopilot cron execution failed." }, { status: 500 });
  }
}
