import { getSupabaseAdmin } from "@/lib/db/supabase";
import type { OfficialStatus, DataOrigin } from "@/lib/constants/enums";

export interface SimilarCaseResult {
  grievance_id: string;
  data_origin: DataOrigin;
  status: OfficialStatus;
  similarity: number;
  category_id: string | null;
  normalized_taluka: string | null;
  normalized_locality: string | null;
  submission_date: string;
  summary_en: string | null;
  resolution?: string;
}

interface MatchSimilarRpcRow {
  grievance_id: string;
  complaint_text: string;
  summary_en: string | null;
  category_id: string | null;
  category: string | null;
  subcategory: string | null;
  department_id: string | null;
  normalized_taluka: string | null;
  normalized_locality: string | null;
  submission_date: string;
  resolution_date: string | null;
  status: OfficialStatus;
  sla_days: number | null;
  data_origin: DataOrigin;
  sensitive: boolean;
  identity_hiding: boolean;
  similarity: number;
}

/**
 * Top-5 pgvector cosine search.
 * Public RAG always excludes sensitive=true / identity_hiding=true cases.
 */
export async function retrieveSimilarCases(params: {
  embedding: number[];
  excludeGrievanceId: string;
  matchCount?: number;
  filterTaluka?: string | null;
}): Promise<SimilarCaseResult[]> {
  const supabase = getSupabaseAdmin();
  const vectorLiteral = `[${params.embedding.join(",")}]`;

  const { data, error } = await supabase.rpc("match_similar_grievances", {
    query_embedding: vectorLiteral,
    match_count: params.matchCount ?? 5,
    exclude_grievance_id: params.excludeGrievanceId,
    filter_taluka: params.filterTaluka ?? null,
    include_sensitive: false,
  });

  if (error) {
    throw new Error(`RAG match_similar_grievances failed: ${error.message}`);
  }

  const matches = ((data ?? []) as MatchSimilarRpcRow[]).filter(row=>!row.sensitive && !row.identity_hiding);
  const ids = matches.filter(r=>r.data_origin==="SYNTHETIC_DEMO" && ["Closed","Resolved"].includes(r.status)).map(r=>r.grievance_id);
  // Only synthetic precedents may carry intervention text into the model context.
  const outcomes=new Map<string,string>();
  if(ids.length){
    const {data:history,error:historyError}=await supabase.from("grievances")
      .select("grievance_id,resolution_text").in("grievance_id",ids)
      .eq("sensitive",false).eq("identity_hiding",false).eq("data_origin","SYNTHETIC_DEMO");
    if(!historyError) for(const h of history??[]) if(h.resolution_text)
      outcomes.set(h.grievance_id,String(h.resolution_text).slice(0,350));
  }
  return matches.map((row) => ({
    resolution: outcomes.get(row.grievance_id),
    grievance_id: row.grievance_id,
    data_origin: row.data_origin,
    status: row.status,
    similarity: Number(Math.max(0, Math.min(1, row.similarity)).toFixed(3)),
    category_id: row.category_id,
    normalized_taluka: row.normalized_taluka,
    normalized_locality: row.normalized_locality,
    submission_date: row.submission_date,
    summary_en: row.summary_en,
  }));
}
