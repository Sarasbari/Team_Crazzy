import fs from "node:fs";
import path from "node:path";
import { parse } from "csv-parse/sync";

export {
  parseCsvBool,
  parseCsvInt,
  parseNullableStr,
} from "../../../Backend/lib/db/seed-loader";

export function readCsvRecords<T extends object>(relativePath: string): T[] {
  const fullPath = path.resolve(process.cwd(), relativePath);
  const raw = fs.readFileSync(fullPath, "utf8").replace(/^\uFEFF/, "");
  return parse(raw, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  }) as T[];
}
