/** What moving from one snapshot to another would change. Pure: nothing is written. */
import { evaluatePolicyCase } from "./evaluate";
import type { PolicySnapshot } from "./parse";

export interface Change {
  id: string;
  field: string;
  from: string;
  to: string;
}

export interface OpenCaseInput {
  report: string;
  categoryId: string;
  taluka: string;
  submittedOn: string;
  answers: Record<string, unknown>;
  departmentId: string | null;
  dueOn: string;
}

export interface PolicyPreview {
  addedDepartments: string[];
  addedCategories: string[];
  changedCategories: Change[];
  localRules: number;
  cases: Change[];
}

const SHOWN = ["departmentId", "slaDays", "autoResolutionAllowed", "evidenceMode", "requiredFields"] as const;

export function previewChanges(
  current: PolicySnapshot,
  next: PolicySnapshot,
  open: readonly OpenCaseInput[],
): PolicyPreview {
  const changedCategories: Change[] = [];
  const addedCategories: string[] = [];
  for (const category of next.categories.values()) {
    const before = current.categories.get(category.id);
    if (!before) {
      addedCategories.push(category.id);
      continue;
    }
    for (const field of SHOWN) {
      const from = String(before[field] ?? "");
      const to = String(category[field] ?? "");
      if (from !== to) changedCategories.push({ id: category.id, field, from, to });
    }
  }
  const cases = open.flatMap((item) => {
    if (!next.categories.has(item.categoryId)) return [];
    const decision = evaluatePolicyCase(next, item);
    const moved: Change[] = [];
    if (decision.departmentId !== item.departmentId)
      moved.push({ id: item.report, field: "departmentId", from: item.departmentId ?? "", to: decision.departmentId });
    if (decision.dueOn !== item.dueOn)
      moved.push({ id: item.report, field: "dueOn", from: item.dueOn, to: decision.dueOn });
    return moved;
  });
  return {
    addedDepartments: [...next.departments.keys()].filter((id) => !current.departments.has(id)),
    addedCategories,
    changedCategories,
    localRules: next.localRules.size,
    cases,
  };
}
