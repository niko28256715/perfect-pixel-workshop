import { AgencyWorkspace } from "@/components/agency/AgencyWorkspace";
import { NotificationChannelsSelector } from "@/components/common/NotificationChannelsSelector";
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
    <div className="min-h-screen bg-[#050505]">
      <AgencyWorkspace
        agencyUserId={impersonateTenantId}
        impersonateTenantId={impersonateTenantId}
        isAdminPreview={Boolean(impersonateTenantId)}
      />
      <div className="mx-auto max-w-7xl px-4 pb-10 sm:px-6">
        <NotificationChannelsSelector
          mode="agency"
          agencyId={impersonateTenantId}
          title="Closer Alert Dispatch Preferences"
          description="Select where Niko sends real-time warm transfer whispers and lead alerts for your closer team."
        />
      </div>
    </div>
  );
}
