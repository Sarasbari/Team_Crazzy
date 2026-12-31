import { readCsvRecords } from "./lib/csv";
import {
  NANDED_HQ_LOCALITIES,
  NANDED_TALUKAS,
  SARVAM_NANDED_KEYTERMS,
} from "../../Backend/lib/constants/nanded";

interface HistoryRow {
  broad_location_taluka: string;
  broad_location_locality: string;
}

function main() {
  const rows = readCsvRecords<HistoryRow>("Database/data/mock_grievance_history.csv");
  const excluded = new Set<string>([...NANDED_TALUKAS, ...NANDED_HQ_LOCALITIES]);

  const freq = new Map<string, number>();
  for (const row of rows) {
    const loc = row.broad_location_locality.trim();
    if (!loc || excluded.has(loc)) continue;
    freq.set(loc, (freq.get(loc) ?? 0) + 1);
  }

  const top28 = [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 28)
    .map(([loc]) => loc);

  const generated = [...NANDED_TALUKAS, ...NANDED_HQ_LOCALITIES, ...top28];
  if (generated.length !== 50) {
    throw new Error(`Expected 50 keyterms, got ${generated.length}`);
  }

  const matches =
    generated.length === SARVAM_NANDED_KEYTERMS.length &&
    generated.every((term, idx) => term === SARVAM_NANDED_KEYTERMS[idx]);

  console.log(`Verified ${generated.length} Sarvam saaras:v4 keyterms.`);
  console.log(`Matches SARVAM_NANDED_KEYTERMS constant: ${matches}`);
  if (!matches) {
    console.error("Mismatch detected:", {
      generated,
      constant: SARVAM_NANDED_KEYTERMS,
    });
    process.exit(1);
  }
}

main();
