type QueueMeta = {
  grievance_id: string;
  status: string;
  priority: string | null;
  data_origin: string;
  workflow_stage: string;
  created_at: string;
};

export function priorityIds(
  rows: QueueMeta[],
  risk: ReadonlySet<string>,
  review: readonly string[]
) {
  const rank = (r: QueueMeta) => {
    if (r.priority === "CRITICAL") return 0;
    if (risk.has(r.grievance_id)) return 1;
    return review.includes(r.workflow_stage) ? 2 : 3;
  };
  return rows
    .filter((r) => r.status === "Submitted" || r.status === "In Progress")
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        Number(b.data_origin === "LIVE") - Number(a.data_origin === "LIVE") ||
        b.created_at.localeCompare(a.created_at) ||
        a.grievance_id.localeCompare(b.grievance_id)
    )
    .slice(0, 5)
    .map((r) => r.grievance_id);
}
