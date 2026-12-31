import { loadLocalEnv } from "./lib/env";
import { getSupabaseAdmin } from "../../Backend/lib/db/supabase";
import {
  loadVerifiedSeedDataset,
  upsertVerifiedSeedDataset,
} from "../../Backend/lib/db/seed-loader";

loadLocalEnv();

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const dataset = loadVerifiedSeedDataset();

  if (dryRun) {
    console.log(
      `[dry-run] Verified ${dataset.departments.length} departments, ${dataset.categories.length} categories, ${dataset.grievances.length} grievances.`
    );
    return;
  }

  const supabase = getSupabaseAdmin();
  const result = await upsertVerifiedSeedDataset(
    supabase,
    dataset,
    (start, end, total) => {
      console.log(`Seeded grievances ${start}..${end} / ${total}`);
    }
  );

  console.log(
    `Seed complete: ${result.departments_count} departments, ${result.categories_count} categories, ${result.synthetic_grievances_count} grievances. Next sequence value: ${result.next_sequence_value}`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
