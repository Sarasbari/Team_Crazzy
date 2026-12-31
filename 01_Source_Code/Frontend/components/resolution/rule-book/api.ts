/** Calls to the rule book's API, and recognising uploaded rule files. */
import type { PolicyFiles } from "@/lib/policy-pack/parse";
import { trainingHeaders } from "../model";

export async function call<T>(body: Record<string, unknown>): Promise<T> {
  const response = await fetch("/api/v1/resolution/policy", {
    method: "POST",
    headers: { "content-type": "application/json", ...trainingHeaders() },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(String(response.status));
  return (await response.json()) as T;
}

/** Which of the four files this is, judged by its columns so that any file name works. */
export function fileKind(text: string): keyof PolicyFiles | undefined {
  const columns = new Set(text.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0]!.split(",").map((c) => c.trim()));
  if (columns.has("subcategory")) return "categories";
  if (columns.has("department_name")) return "departments";
  if (columns.has("taluka")) return "localRules";
  if (columns.has("field_id")) return "fields";
  return undefined;
}
