import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Section } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { adminApproveWaitlistAgency } from "@/lib/platform.functions";

type Row = {
  id: string;
  user_id: string;
  email: string | null;
  owner_name: string;
  agency_name: string;
  phone: string;
  whatsapp: string | null;
  target_lines: number;
  status: string;
  created_at: string;
};

export function FounderWaitlistDesk() {
  const [rows, setRows] = useState<Row[]>([]);
  const load = async () => {
    if (typeof supabase?.from !== "function") return;
    const { data, error } = await supabase.from("founder_waitlist").select("*").order("created_at");
    if (error) toast.error(error.message);
    else setRows(data ?? []);
  };
  useEffect(() => void load(), []);

  const activate = async (r: Row) => {
    try {
      await adminApproveWaitlistAgency({ data: { agencyId: r.user_id } });
      toast.success(`${r.agency_name} activated & approved for /agency/dashboard`);
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not approve agency.");
    }
  };

  return (
    <Section
      title={`Founder Waitlist · ${rows.length} / 50`}
      desc="Agencies who reserved a spot while checkout is being set up. Approve only after independently verifying direct payment."
    >
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No reservations yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-muted-foreground">
              <tr>
                <th className="p-2">#</th>
                <th className="p-2">Agency</th>
                <th className="p-2">Owner</th>
                <th className="p-2">Contact</th>
                <th className="p-2">Lines</th>
                <th className="p-2">Status</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="p-2">{i + 1}</td>
                  <td className="p-2 font-medium text-foreground">{r.agency_name}</td>
                  <td className="p-2">{r.owner_name}</td>
                  <td className="p-2 text-xs">
                    {r.email}
                    <br />
                    {r.phone}
                    {r.whatsapp ? ` · WA ${r.whatsapp}` : ""}
                  </td>
                  <td className="p-2">{r.target_lines}</td>
                  <td className="p-2 capitalize">{r.status}</td>
                  <td className="p-2">
                    {r.status !== "activated" && (
                      <Button size="sm" onClick={() => void activate(r)}>
                        Approve &amp; Go Live
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
