/** Which questions of the active version a case still has to answer. Pure. */
import { isValidAnswer } from "./evaluate";
import type { PolicyField } from "./parse";

export interface ActivePolicy {
  categories: { id: string; requiredFields: string[] }[];
  fields: PolicyField[];
}

/** Required fields without a valid saved answer, so valid answers are never asked twice. */
export function outstandingQuestions(
  policy: ActivePolicy,
  categoryId: string,
  answers: Readonly<Record<string, unknown>>,
): PolicyField[] {
  const required = policy.categories.find((c) => c.id === categoryId)?.requiredFields ?? [];
  return required.flatMap((id) => {
    const field = policy.fields.find((f) => f.id === id);
    if (!field) return [];
    return Object.hasOwn(answers, id) && isValidAnswer(field, answers[id]) ? [] : [field];
  });
}
