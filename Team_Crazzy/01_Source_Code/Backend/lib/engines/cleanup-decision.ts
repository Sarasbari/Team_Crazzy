export type CleanupJob = {
  id: string;
  site: string;
  state: "OPEN" | "IN_PROGRESS" | "AWAITING_CHECK" | "VERIFIED_CLEAR" | "DISPUTED" | "HOLD";
  previous: string | null;
  delivery: string;
  receiver: string | null;
  opened: string;
  checks: { stage: string; observed: string; result: string; evidence: string }[];
};
export type CleanupRun = {
  scope: string;
  version: number;
  locality: string;
  sites: { code: string; label: string; held?: boolean }[];
  reports: { id: string; scene: string; observed: string; job: string | null }[];
  jobs: CleanupJob[];
};

export function eligibleForCleanup(row: {
  category_id: string | null;
  department_id: string | null;
  workflow_stage: string;
  sensitive: boolean;
  identity_hiding: boolean;
}) {
  return (
    row.category_id === "C007" &&
    row.department_id === "D003" &&
    !row.sensitive &&
    !row.identity_hiding &&
    ["HUMAN_ASSIGNED", "AUTO_ASSIGNED"].includes(row.workflow_stage)
  );
}

// The server repeats these checks under the run lock. Text similarity never establishes a site.
export function proposeCleanup(run: CleanupRun, report: string, site: string) {
  const item = run.reports.find((r) => r.id === report);
  if (
    !item ||
    item.job ||
    !run.sites.some((s) => s.code === site) ||
    !Number.isFinite(Date.parse(item.observed))
  )
    return "CLARIFY";
  if (run.sites.find((s) => s.code === site)?.held) return "REVIEW";
  const job = run.jobs.filter((j) => j.site === site).at(-1);
  if (!job) return "OPEN";
  if (job.state === "HOLD" || Date.parse(item.observed) < Date.parse(job.opened)) return "REVIEW";
  if (job.state === "VERIFIED_CLEAR") {
    const proof = job.checks.find((c) => c.stage === "CLEARANCE" && c.result === "CLEAN");
    return proof && Date.parse(item.observed) > Date.parse(proof.observed) ? "RECUR" : "REVIEW";
  }
  return ["AWAITING_CHECK", "DISPUTED"].includes(job.state) ? "DISPUTE" : "ATTACH";
}
