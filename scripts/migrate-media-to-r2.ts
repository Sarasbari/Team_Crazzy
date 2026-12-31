/**
 * Resumable inline-media -> private Cloudflare R2 backfill script (Task 3).
 *
 * Defaults to --dry-run. Never deletes legacy inline bytes (separate post-recovery step).
 * Usage:
 *   npx tsx scripts/migrate-media-to-r2.ts --dry-run
 *   npx tsx scripts/migrate-media-to-r2.ts --apply --limit=100
 */
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import {
  buildServerObjectKey,
  createPresignedR2Url,
  getR2Config,
} from "@/lib/storage/r2";

const CHECKPOINT_FILE = ".media-r2-checkpoint.json";

interface Checkpoint {
  proofAfterId: string | null;
  siteAfterReport: string | null;
  migrated: number;
  failed: number;
}

async function loadCheckpoint(): Promise<Checkpoint> {
  try {
    return JSON.parse(await readFile(CHECKPOINT_FILE, "utf8")) as Checkpoint;
  } catch {
    return { proofAfterId: null, siteAfterReport: null, migrated: 0, failed: 0 };
  }
}

async function saveCheckpoint(cp: Checkpoint): Promise<void> {
  await writeFile(CHECKPOINT_FILE, JSON.stringify(cp, null, 2), "utf8");
}

function decodeDataUrl(input: string): { bytes: Buffer; contentType: string; ext: string } | null {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/i.exec(input.trim());
  if (!match) return null;
  const contentType = match[1]!.toLowerCase();
  const ext = contentType.split("/")[1]!;
  return { bytes: Buffer.from(match[2]!, "base64"), contentType, ext };
}

async function uploadBuffer(objectKey: string, bytes: Buffer, contentType: string): Promise<void> {
  const url = await createPresignedR2Url({
    method: "PUT",
    objectKey,
    contentType,
    expiresSeconds: 180,
  });
  const res = await fetch(url, {
    method: "PUT",
    headers: { "Content-Type": contentType },
    body: new Uint8Array(bytes),
  });
  if (!res.ok) throw new Error(`Media storage PUT failed (${res.status}) for ${objectKey}`);
}

async function main() {
  const apply = process.argv.includes("--apply");
  const limitArg = process.argv.find((a) => a.startsWith("--limit="));
  const limit = limitArg ? Math.max(1, Number(limitArg.split("=")[1]) || 50) : 50;

  if (apply && !getR2Config()) {
    throw new Error(
      "Media storage credentials missing; run with --dry-run or configure S3_* / R2_* env vars."
    );
  }

  const supabase = getSupabaseAdmin();
  const cp = await loadCheckpoint();
  let query = supabase
    .from("resolution_proof")
    .select("id, job, kind, image, checksum, media_object_id")
    .is("media_object_id", null)
    .order("id", { ascending: true })
    .limit(limit);
  if (cp.proofAfterId) query = query.gt("id", cp.proofAfterId);

  const { data: proofs, error } = await query;
  if (error) throw error;

  for (const row of proofs ?? []) {
    const decoded = decodeDataUrl(String(row.image ?? ""));
    if (!decoded) {
      cp.failed += 1;
      // Advance past permanently undecodable rows so one bad row cannot stall the backfill.
      cp.proofAfterId = String(row.id);
      if (apply) await saveCheckpoint(cp);
      continue;
    }
    const sha256 = createHash("sha256").update(decoded.bytes).digest("hex");
    const purpose = row.kind === "before" ? "worker_before" : "worker_after";
    const key = buildServerObjectKey({
      stage: "sanitized",
      purpose,
      scopeId: String(row.job),
      extension: decoded.ext,
    });

    if (!apply) {
      console.log(`[dry-run] proof=${row.id} -> ${key} (${decoded.bytes.length}B sha=${sha256.slice(0, 12)})`);
    } else {
      await uploadBuffer(key, decoded.bytes, decoded.contentType);
      const { data: media, error: mErr } = await supabase
        .from("media_objects")
        .insert({
          purpose,
          object_key: key,
          content_type: decoded.contentType,
          byte_size: decoded.bytes.length,
          sha256,
          processing_state: "SANITIZED",
          review_status: "PRIVATE",
          expires_at: new Date(Date.now() + 365 * 86_400_000).toISOString(),
        })
        .select("id")
        .single();
      if (mErr) throw mErr;
      await supabase
        .from("resolution_proof")
        .update({ media_object_id: media.id })
        .eq("id", row.id);
    }

    cp.proofAfterId = String(row.id);
    cp.migrated += 1;
    if (apply) await saveCheckpoint(cp);
  }

  console.log(JSON.stringify({ mode: apply ? "apply" : "dry-run", ...cp }));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
