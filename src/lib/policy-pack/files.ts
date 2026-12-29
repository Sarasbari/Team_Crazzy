import { readFileSync } from "node:fs";
import path from "node:path";

import { parsePolicySnapshot, type PolicyFiles, type PolicyParseResult } from "./parse";

/** V1 is the three original CSVs in `dataDir`; later versions live in `dataDir/V<n>`. */
export function readPolicyFiles(dataDir: string, version: number): PolicyFiles {
  const folder = version === 1 ? dataDir : path.join(dataDir, `V${version}`);
  const read = (name: string) => readFileSync(path.join(folder, name), "utf8");
  return {
    departments: read("department_directory.csv"),
    categories: read("grievance_category_master.csv"),
    ...(version >= 2 ? { fields: read("fields.csv"), localRules: read("local_rules.csv") } : {}),
  };
}

export function loadSnapshot(dataDir: string, version: number): PolicyParseResult {
  return parsePolicySnapshot(version, readPolicyFiles(dataDir, version));
}
