import { AgencyWorkspace } from "@/components/agency/AgencyWorkspace";
import { createFileRoute } from "@tanstack/react-router";
import { requireAgency } from "@/lib/auth-guard";

export const Route = createFileRoute("/agency/dashboard")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { impersonateTenantId?: string } =>
    typeof search["impersonateTenantId"] === "string" && search["impersonateTenantId"].trim()
      ? { impersonateTenantId: search["impersonateTenantId"].trim() }
      : {},
  beforeLoad: () => requireAgency(),
  head: () => ({
    meta: [
      { title: "Agency Closer Deck · Niko Winback" },
      {
        name: "description",
        content:
          "Your Niko Closer Deck: lead scrubbing, live warm transfers, agent studio, and billing controls.",
      },
      { property: "og:title", content: "Agency Closer Deck · Niko Winback" },
      {
        property: "og:description",
        content:
          "Your Niko Closer Deck: lead scrubbing, live warm transfers, agent studio, and billing controls.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AgencyDashboard,
});

function AgencyDashboard() {
  const { impersonateTenantId } = Route.useSearch();
  return (
    <AgencyWorkspace
      agencyUserId={impersonateTenantId}
      impersonateTenantId={impersonateTenantId}
      isAdminPreview={Boolean(impersonateTenantId)}
    />
  );
}
