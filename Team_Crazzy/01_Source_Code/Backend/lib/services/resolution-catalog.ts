import { readFile } from "node:fs/promises";
import { parse } from "csv-parse/sync";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { dataDir } from "@/lib/data-dir";

export interface CatalogCategory {
  id: string;
  name: string;
  department: string;
  days: string;
  /** Set once a policy version defines how repairs are proved. */
  evidence?: "before_after" | "officer_note" | null;
  /** Sensitive or identity-hiding: staff cannot move a case into or out of it. */
  protected?: boolean;
}

/** The activated tables, or null before any activation or when they cannot be read. */
async function activeCatalog() {
  try {
    const supabase = getSupabaseAdmin();
    const { data: state } = await supabase.from("policy_state").select("version,hash").maybeSingle();
    if (!state?.hash) return null;
    const [c, d, v] = await Promise.all([
      supabase.from("category_master").select("category_id,subcategory,responsible_department_id,sla_days,sensitive,identity_hiding").order("category_id"),
      supabase.from("departments").select("department_id,department_name").order("department_id"),
      supabase.from("policy_versions").select("snapshot").eq("version", state.version).maybeSingle(),
    ]);
    if (c.error || d.error || !c.data?.length || !d.data?.length) return null;
    const snapshot = v.data?.snapshot as { categories?: { id: string; evidenceMode: CatalogCategory["evidence"] }[] } | undefined;
    const evidence = new Map(snapshot?.categories?.map((x) => [x.id, x.evidenceMode]));
    return {
      categories: c.data.map((x): CatalogCategory => ({
        id: x.category_id,
        name: x.subcategory,
        department: x.responsible_department_id,
        days: String(x.sla_days),
        evidence: evidence.get(x.category_id),
        protected: x.sensitive === true || x.identity_hiding === true,
      })),
      departments: d.data.map((x) => ({ id: x.department_id as string, name: x.department_name as string })),
    };
  } catch {
    return null;
  }
}

export async function resolutionCatalog(): Promise<{
  categories: CatalogCategory[];
  departments: { id: string; name: string }[];
}> {
  const active = await activeCatalog();
  if (active) return active;
  const catalog = async (name: string) =>
    parse(await readFile(dataDir() + "/" + name + ".csv"), {
      columns: true,
      bom: true,
      skip_empty_lines: true,
    }) as Record<string, string>[];
  const departments = (await catalog("department_directory")).map((d) => ({
    id: d.department_id!,
    name: d.department_name!,
  }));
  const categories = (await catalog("grievance_category_master")).map((c) => ({
    id: c.category_id!,
    name: c.subcategory!,
    department: c.responsible_department_id!,
    days: c.sla_days!,
    protected: c.sensitive === "True" || c.identity_hiding === "True",
  }));
  return { categories, departments };
}
