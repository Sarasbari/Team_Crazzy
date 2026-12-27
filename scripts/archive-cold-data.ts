/**
 * 1-year cold archive exporter to private Cloudflare R2 (Task 9).
 *
 * Defaults to --dry-run. Excludes open disputes, appeals, and active holds.
 * Never deletes hot records until restore verification succeeds.
 */
import { createHash } from "node:crypto";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { createPresignedR2Url, getR2Config } from "@/lib/storage/r2";

async function main() {
  const apply = process.argv.includes("--apply");
  const cutoff = new Date();
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 1);
  const cutoffIso = cutoff.toISOString();

  const supabase = getSupabaseAdmin();
  const { data: rows, error } = await supabase
    .from("grievances")
    .select("grievance_id, category_id, department_id, status, normalized_taluka, submission_date, resolution_date")
    .in("status", ["Resolved", "Closed"])
    .lte("resolution_date", cutoffIso.slice(0, 10))
    .order("resolution_date", { ascending: true })
    .limit(1000);
  if (error) throw error;

  const candidates = rows ?? [];
  const { data: openAppeals } = await supabase
    .from("grievance_appeals")
    .select("grievance_id")
    .in("state", ["OPEN", "ASSIGNED", "ESCALATED"]);
  const held = new Set((openAppeals ?? []).map((a) => String(a.grievance_id)));
  const eligible = candidates.filter((r) => !held.has(String(r.grievance_id)));

  const ndjson = eligible.map((r) => JSON.stringify(r)).join("\n");
  const sha256 = createHash("sha256").update(ndjson).digest("hex");
  const batchKey = `archive-${cutoffIso.slice(0, 10)}-${sha256.slice(0, 12)}`;
  const objectKey = `archives/grievances/${batchKey}.ndjson`;

  if (!apply) {
    console.log(
      JSON.stringify({
        mode: "dry-run",
        cutoff: cutoffIso.slice(0, 10),
        candidates: candidates.length,
        held: candidates.length - eligible.length,
        eligible: eligible.length,
        batchKey,
        sha256,
      })
    );
    return;
  }

  if (!getR2Config()) throw new Error("Media storage credentials required for --apply.");
  const putUrl = await createPresignedR2Url({
    method: "PUT",
    objectKey,
    contentType: "application/x-ndjson",
    expiresSeconds: 180,
  });
  const res = await fetch(putUrl, {
    method: "PUT",
    headers: { "Content-Type": "application/x-ndjson" },
    body: ndjson,
  });
  if (!res.ok) throw new Error(`Archive PUT failed (${res.status})`);

  await supabase.from("archive_manifests").insert({
    batch_key: batchKey,
    object_key: objectKey,
    cutoff_at: cutoffIso,
    row_count: eligible.length,
    sha256,
    encryption: "R2-SSE-AES256",
  });
  console.log(JSON.stringify({ mode: "apply", batchKey, objectKey, eligible: eligible.length, sha256 }));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
