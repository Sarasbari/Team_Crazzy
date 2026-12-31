import { existsSync } from "node:fs";
import path from "node:path";

/**
 * The seed CSVs live in Database/data. Scripts and tests run from 01_Source_Code,
 * while the built server runs from the Frontend folder, so look upwards.
 */
export function dataDir(): string {
  let dir = process.cwd();
  for (;;) {
    const candidate = path.join(dir, "Database", "data");
    if (existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) return path.join(process.cwd(), "Database", "data");
    dir = parent;
  }
}
