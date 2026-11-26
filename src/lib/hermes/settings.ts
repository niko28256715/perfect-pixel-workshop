import { supabase } from "@/integrations/supabase/client";

export type PlaybookEntry = { id: string; category: string; response: string; updated_at: string };

export async function loadHermesSettings() {
  const { data, error } = await supabase
    .from("hermes_settings")
    .select("*")
    .eq("id", 1)
    .maybeSingle();
  if (error) throw error;
  return {
    baseline: Number(data?.conversion_baseline ?? 0.08),
    lift: Number(data?.daily_lift ?? 0.0015),
  };
}

/** rate as a fraction (0.08 = 8%). */
export async function saveConversionBaseline(rate: number) {
  if (!(rate >= 0.01 && rate <= 0.5)) throw new Error("Baseline must be between 1% and 50%.");
  const { error } = await supabase
    .from("hermes_settings")
    .update({ conversion_baseline: rate, updated_at: new Date().toISOString() })
    .eq("id", 1);
  if (error) throw error;
}

export async function loadPlaybook(): Promise<PlaybookEntry[]> {
  const { data, error } = await supabase.from("objection_playbook").select("*").order("category");
  if (error) throw error;
  return data ?? [];
}

export async function getHermesActivePlaybook(): Promise<PlaybookEntry[]> {
  return loadPlaybook();
}

export async function saveObjection(category: string, response: string) {
  const c = category.trim().slice(0, 120);
  const r = response.trim().slice(0, 2000);
  if (!c || !r) throw new Error("Objection and response are both required.");
  const { error } = await supabase
    .from("objection_playbook")
    .upsert(
      { category: c, response: r, updated_at: new Date().toISOString() },
      { onConflict: "category" },
    );
  if (error) {
    throw error;
  }
}

/** Parses "set baseline to 9%" / "baseline 0.09" → fraction, or null. */
export function parseBaselineCommand(text: string): number | null {
  if (!/baseline|conversion/i.test(text)) return null;
  const m = text.match(/(\d+(?:\.\d+)?)\s*(%)?/);
  if (!m) return null;
  const n = parseFloat(m[1]);
  return m[2] || n > 1 ? n / 100 : n;
}

/** Parses 'objection "Price": reply text' or 'objection Price: reply text'. */
export function parseObjectionCommand(text: string): { category: string; response: string } | null {
  const m = text.match(/^\s*(?:objection|rebuttal)\s+"?([^":]+)"?\s*:\s*(.+)$/is);
  return m ? { category: m[1].trim(), response: m[2].trim() } : null;
}
