import { GoogleGenAI } from "@google/genai";
import { loadLocalEnv } from "./lib/env";
import { getSupabaseAdmin } from "../../Backend/lib/db/supabase";
import { AI_MODELS } from "../../Backend/lib/constants/enums";

loadLocalEnv();

interface PendingRow {
  grievance_id: string;
  complaint_text: string;
  category: string | null;
  subcategory: string | null;
  normalized_taluka: string | null;
  normalized_locality: string | null;
  summary_en: string | null;
}

function getNumericFlag(prefix: string, fallback: number): number {
  const arg = process.argv.find((a) => a.startsWith(`${prefix}=`));
  if (!arg) return fallback;
  const parsed = Number.parseInt(arg.slice(prefix.length + 1), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function buildEmbeddingInput(row: PendingRow): string {
  return [
    row.category,
    row.subcategory,
    row.normalized_locality,
    row.normalized_taluka,
    row.summary_en || row.complaint_text,
  ]
    .filter((v): v is string => Boolean(v && v.trim().length > 0))
    .join(" | ");
}

function extractRetryDelayMs(err: unknown): number | null {
  const msg = err instanceof Error ? err.message : String(err);
  const match = /retry\s+in\s+([\d.]+)s/i.exec(msg) ?? /"retryDelay":"(\d+)s"/i.exec(msg);
  if (match && match[1]) {
    const secs = Number.parseFloat(match[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.ceil(secs * 1000) + 2500;
    }
  }
  if (msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED")) {
    return 35_000;
  }
  return null;
}

async function embedBatchWithRetry(
  ai: GoogleGenAI,
  texts: string[],
  maxRetries = 6
): Promise<number[][]> {
  let attempt = 0;
  while (true) {
    try {
      const response = await ai.models.embedContent({
        model: AI_MODELS.EMBEDDING,
        contents: texts,
        config: {
          outputDimensionality: AI_MODELS.EMBEDDING_DIMS,
        },
      });
      const embeddings = response.embeddings ?? [];
      if (embeddings.length !== texts.length) {
        throw new Error(`Expected ${texts.length} embeddings, received ${embeddings.length}`);
      }
      return embeddings.map((e, idx) => {
        const values = e.values;
        if (!values || values.length !== AI_MODELS.EMBEDDING_DIMS) {
          throw new Error(
            `Row ${idx} expected ${AI_MODELS.EMBEDDING_DIMS}d embedding, got ${values?.length ?? 0}`
          );
        }
        return values;
      });
    } catch (err) {
      attempt += 1;
      if (attempt > maxRetries) throw err;
      const rateWait = extractRetryDelayMs(err);
      const waitMs = rateWait ?? Math.min(12_000, 1000 * 2 ** (attempt - 1));
      console.log(`Embedding retry #${attempt} waiting ${Math.round(waitMs / 1000)}s...`);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const limit = getNumericFlag("--limit", 1000);
  const batchSize = Math.min(50, getNumericFlag("--batch", 25));

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!dryRun && !apiKey) {
    throw new Error("Missing GEMINI_API_KEY in environment.");
  }

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("grievances")
    .select(
      "grievance_id, complaint_text, category, subcategory, normalized_taluka, normalized_locality, summary_en"
    )
    .eq("data_origin", "SYNTHETIC_DEMO")
    .eq("identity_hiding", false)
    .eq("sensitive", false)
    .is("embedding", null)
    .order("grievance_id", { ascending: true })
    .limit(limit);

  if (error) {
    throw new Error(`Failed querying pending embeddings: ${error.message}`);
  }

  const rows = (data ?? []) as PendingRow[];
  if (rows.length === 0) {
    console.log("All grievances already have embeddings.");
    return;
  }

  if (dryRun) {
    console.log(`[dry-run] Found ${rows.length} rows without embeddings. Sample input:`);
    console.log(buildEmbeddingInput(rows[0]!));
    return;
  }

  const ai = new GoogleGenAI({ apiKey: apiKey!, apiVersion: "v1beta" });
  let completed = 0;

  for (let i = 0; i < rows.length; i += batchSize) {
    const chunk = rows.slice(i, i + batchSize);
    const inputs = chunk.map(buildEmbeddingInput);
    const vectors = await embedBatchWithRetry(ai, inputs);

    await Promise.all(
      chunk.map(async (row, idx) => {
        const pgVectorLiteral = `[${vectors[idx]!.join(",")}]`;
        const { error: updateErr } = await supabase
          .from("grievances")
          .update({
            embedding: pgVectorLiteral,
            embedding_model: AI_MODELS.EMBEDDING,
          })
          .eq("grievance_id", row.grievance_id);
        if (updateErr) {
          throw new Error(
            `Failed updating embedding for ${row.grievance_id}: ${updateErr.message}`
          );
        }
      })
    );

    completed += chunk.length;
    console.log(
      `Embedded ${completed} / ${rows.length} pending rows (${AI_MODELS.EMBEDDING}, 768d)`
    );
  }

  console.log(`Embedding backfill complete: ${completed} rows updated.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
