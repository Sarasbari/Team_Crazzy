"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  OfficerActionBar,
  type ReviewActionKind,
} from "@/components/officer/action-audit-drawer";
import { GrievanceDetailCard } from "@/components/officer/grievance-detail-card";
import { IncidentRagCard } from "@/components/officer/incident-rag-card";
import { KpiFilterBar } from "@/components/officer/kpi-filter-bar";
import { OfficerAuthGate } from "@/components/officer/officer-auth-gate";
import { QueueListPane } from "@/components/officer/queue-list-pane";
import type { OfficerQueueFilter } from "@/lib/constants/enums";
import type { OfficerQueueItem, OfficerQueueResponse, SimilarRagCase } from "@/lib/types/ui";

export interface OfficerConsoleProps {
  authenticated: boolean;
  onAuthenticated: () => void;
  refreshSignal: number;
}

export function OfficerConsole({
  authenticated,
  onAuthenticated,
  refreshSignal,
}: OfficerConsoleProps) {
  const [filter, setFilter] = useState<OfficerQueueFilter>("all");
  const [talukaFilter, setTalukaFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [hotspotsOpen, setHotspotsOpen] = useState(true);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [queueData, setQueueData] = useState<OfficerQueueResponse | null>(null);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [similarState, setSimilarState] = useState<{
    forId: string | null;
    cases: SimilarRagCase[];
  }>({ forId: null, cases: [] });

  const [unmaskOpenForId, setUnmaskOpenForId] = useState<string | null>(null);
  const [unmaskReason, setUnmaskReason] = useState("");
  const [unmaskSubmitting, setUnmaskSubmitting] = useState(false);
  const [unmaskError, setUnmaskError] = useState<string | null>(null);
  const [reveal, setReveal] = useState<{ id: string; text: string; expires: number } | null>(
    null
  );
  const [remaining, setRemaining] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const revealRequest = useRef<AbortController | null>(null);
  const hideIdentity = useCallback(() => {
    revealRequest.current?.abort();
    setReveal(null);
  }, []);
  useEffect(() => {
    const clear = () => hideIdentity();
    document.addEventListener("visibilitychange", clear);
    window.addEventListener("blur", clear);
    return () => {
      document.removeEventListener("visibilitychange", clear);
      window.removeEventListener("blur", clear);
      clear();
    };
  }, [selectedId, authenticated, hideIdentity]);
  useEffect(() => {
    if (!reveal) return;
    const timer = window.setInterval(() => {
      const seconds = Math.ceil((reveal.expires - Date.now()) / 1000);
      if (seconds <= 0) hideIdentity();
      else setRemaining(seconds);
    }, 250);
    return () => window.clearInterval(timer);
  }, [reveal, hideIdentity]);

  const assignmentKey = useRef<{ operation: string; key: string } | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewAction, setReviewAction] = useState<ReviewActionKind>("reassign_department");
  const [reviewDeptId, setReviewDeptId] = useState("D002");
  const [reviewNote, setReviewNote] = useState("");
  const [reviewResolution, setReviewResolution] = useState("");
  const [reviewSubmitting, setReviewSubmitting] = useState(false);

  const [auditDrawerOpen, setAuditDrawerOpen] = useState(false);
  const [incidentBusy, setIncidentBusy] = useState<string | null>(null);

  const buildQueueUrl = useCallback(() => {
    const qs = new URLSearchParams({ filter, limit: "60" });
    if (talukaFilter) qs.set("taluka", talukaFilter);
    if (searchQuery.trim()) qs.set("search", searchQuery.trim());
    return `/api/v1/officer/queue?${qs.toString()}`;
  }, [filter, talukaFilter, searchQuery]);

  const refreshQueue = useCallback(async () => {
    if (!authenticated) return;
    const res = await fetch(buildQueueUrl());
    const data = (await res.json()) as OfficerQueueResponse & { error?: string };
    if (!res.ok) {
      throw new Error(data.error || "Failed loading officer queue");
    }
    setQueueData(data);
    setQueueError(null);
    setSelectedId((prev) =>
      prev && data.items.some((item) => item.grievance_id === prev)
        ? prev
        : (data.items[0]?.grievance_id ?? null)
    );
  }, [authenticated, buildQueueUrl]);

  useEffect(() => {
    if (!authenticated) return;
    let cancelled = false;

    fetch(buildQueueUrl())
      .then(async (res) => {
        const data = (await res.json()) as OfficerQueueResponse & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || "Failed loading officer queue");
        }
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        setQueueData(data);
        setQueueError(null);
        setSelectedId((prev) =>
          prev && data.items.some((item) => item.grievance_id === prev)
            ? prev
            : (data.items[0]?.grievance_id ?? null)
        );
      })
      .catch((err) => {
        if (!cancelled) {
          setQueueError(err instanceof Error ? err.message : "Queue fetch error");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authenticated, buildQueueUrl, refreshSignal]);

  // Cmd/Ctrl+K focuses search, Esc clears/closes secondary panels
  useEffect(() => {
    if (!authenticated) return;
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "Escape") {
        hideIdentity();
        setReviewOpen(false);
        setUnmaskOpenForId(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [authenticated, hideIdentity]);

  const selected: OfficerQueueItem | null = useMemo(() => {
    if (!queueData || !selectedId) return null;
    return queueData.items.find((i) => i.grievance_id === selectedId) ?? null;
  }, [queueData, selectedId]);

  useEffect(() => {
    if (!selected || !authenticated || selected.sensitive) return;
    let cancelled = false;
    const targetId = selected.grievance_id;

    fetch(`/api/v1/grievances/${encodeURIComponent(targetId)}/similar`)
      .then((res) => res.json())
      .then((data: { similar_cases?: SimilarRagCase[] }) => {
        if (!cancelled) {
          setSimilarState({ forId: targetId, cases: data.similar_cases ?? [] });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSimilarState({ forId: targetId, cases: [] });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selected, authenticated]);

  function handleSelectItem(item: OfficerQueueItem) {
    setSelectedId(item.grievance_id);
    setActionFeedback(null);
    setReviewOpen(false);
    setUnmaskOpenForId(null);
    setUnmaskReason("");
    setUnmaskError(null);
    if (item.recommended_department_id) {
      setReviewDeptId(item.recommended_department_id);
    }
  }

  async function handleApproveAndAssign() {
    if (!selected) return;
    const deptId = selected.recommended_department_id || selected.department_id || "D020";
    setAssigning(true);
    setActionFeedback(null);
    try {
      const operation = selected.grievance_id + ":" + deptId;
      if (assignmentKey.current?.operation !== operation)
        assignmentKey.current = { operation, key: crypto.randomUUID() };
      const idempotencyKey = assignmentKey.current.key;
      const res = await fetch(
        `/api/v1/grievances/${encodeURIComponent(selected.grievance_id)}/assign`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-idempotency-key": idempotencyKey,
          },
          body: JSON.stringify({
            department_id: deptId,
            note: "Approved and assigned by officer from triage console",
          }),
        }
      );
      const data = (await res.json()) as {
        mock_webhook_id?: string;
        webhook_status?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Assignment failed");
      assignmentKey.current = null;
      setActionFeedback(
        `Assigned to ${deptId} · ${data.mock_webhook_id ?? "WEBHOOK"} (${data.webhook_status ?? "Pending confirmation"})`
      );
      await refreshQueue();
    } catch (err) {
      setActionFeedback(err instanceof Error ? err.message : "Assignment error");
    } finally {
      setAssigning(false);
    }
  }

  async function handleSubmitReview(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setReviewSubmitting(true);
    setActionFeedback(null);
    try {
      const res = await fetch(
        `/api/v1/grievances/${encodeURIComponent(selected.grievance_id)}/review`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-idempotency-key": `ui-review-${selected.grievance_id}-${reviewAction}-${Date.now()}`,
          },
          body: JSON.stringify({
            action: reviewAction,
            ...(reviewAction === "reassign_department" ? { department_id: reviewDeptId } : {}),
            note: reviewNote.trim() || `Officer action: ${reviewAction}`,
            ...(reviewAction === "mark_resolved"
              ? { resolution_text: reviewResolution.trim() }
              : {}),
          }),
        }
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Review update failed");
      setReviewOpen(false);
      setReviewNote("");
      setReviewResolution("");
      setActionFeedback(`Updated ${selected.grievance_id} (${reviewAction})`);
      await refreshQueue();
    } catch (err) {
      setActionFeedback(err instanceof Error ? err.message : "Review failed");
    } finally {
      setReviewSubmitting(false);
    }
  }

  async function handleConfirmUnmask(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    if (unmaskReason.trim().length < 5) {
      setUnmaskError("Enter a 1-line audit reason (min 5 characters).");
      return;
    }
    const control = new AbortController();
    revealRequest.current = control;
    setUnmaskSubmitting(true);
    setUnmaskError(null);
    try {
      const res = await fetch(
        `/api/v1/grievances/${encodeURIComponent(selected.grievance_id)}/unmask`,
        {
          signal: control.signal,
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-idempotency-key": `ui-unmask-${selected.grievance_id}-${Date.now()}`,
          },
          body: JSON.stringify({ reason: unmaskReason.trim() }),
        }
      );
      const data = (await res.json()) as {
        complaint_text?: string;
        audit_id?: string;
        error?: string;
      };
      if (!res.ok || !data.complaint_text) {
        throw new Error(data.error || "Unmask failed");
      }
      if (control.signal.aborted) return;
      setRemaining(60);
      setReveal({
        id: selected.grievance_id,
        text: data.complaint_text,
        expires: Date.now() + 60_000,
      });
      setUnmaskOpenForId(null);
      setUnmaskReason("");
      await refreshQueue();
    } catch (err) {
      if (control.signal.aborted) return;
      setUnmaskError(err instanceof Error ? err.message : "Unmask error");
    } finally {
      setUnmaskSubmitting(false);
    }
  }

  async function handleIncidentDecision(
    incidentId: string,
    grievanceId: string,
    linkStatus: "CONFIRMED" | "REJECTED"
  ) {
    setIncidentBusy(`${incidentId}:${linkStatus}`);
    try {
      const res = await fetch(`/api/v1/incidents/${encodeURIComponent(incidentId)}/members`, {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          "x-idempotency-key": `ui-inc-${incidentId}-${grievanceId}-${linkStatus}-${Date.now()}`,
        },
        body: JSON.stringify({
          grievance_id: grievanceId,
          link_status: linkStatus,
          note: `Officer ${linkStatus.toLowerCase()} incident link`,
        }),
      });
      if (res.ok) {
        await refreshQueue();
      }
    } finally {
      setIncidentBusy(null);
    }
  }

  async function loadMore() {
    if (!queueData || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await fetch(buildQueueUrl() + "&offset=" + queueData.items.length);
      if (!res.ok) throw new Error();
      const next: OfficerQueueResponse = await res.json();
      setQueueData((prev) =>
        prev === queueData
          ? {
              ...next,
              items: [
                ...prev.items,
                ...next.items.filter(
                  (item) => !prev.items.some((old) => old.grievance_id === item.grievance_id)
                ),
              ],
            }
          : prev
      );
    } catch {
      setQueueError("Could not load more cases. Try again.");
    } finally {
      setLoadingMore(false);
    }
  }

  async function recover() {
    if (!selected || retrying) return;
    const id = selected.grievance_id;
    setRetrying(true);
    try {
      const response = await fetch("/api/v1/grievances/" + id + "/analyze?retry=1", {
        method: "POST",
      });
      const data = await response.json();
      if (!response.ok) throw new Error();
      setActionFeedback(id + " · " + data.workflow_stage);
      await refreshQueue();
    } catch {
      setActionFeedback("Could not confirm analysis. Refresh before retrying.");
    } finally {
      setRetrying(false);
    }
  }
  if (!authenticated) {
    return <OfficerAuthGate onAuthenticated={onAuthenticated} />;
  }

  const targetDeptId =
    selected?.recommended_department_id || selected?.department_id || "D020";
  const targetDeptName =
    selected?.recommended_department_name ||
    selected?.department_name ||
    "District Coordination Cell";

  const isAlreadyAssigned =
    selected?.workflow_stage === "HUMAN_ASSIGNED" ||
    selected?.workflow_stage === "AUTO_ASSIGNED";

  const drawerSummaryText = selected
    ? selected.identity_hiding
      ? `PII Redaction: Active · Unmask Events: ${selected.unmask_events_count}`
      : isAlreadyAssigned
        ? `✓ DB Tx: Committed · ${selected.mock_webhook_id ?? "MOCK-WEBHOOK"} · ${selected.latest_outbox?.status ?? "No delivery recorded"}`
        : "Pending Assignment"
    : "Pending Assignment";

  const loadingSimilar = Boolean(
    selected && !selected.sensitive && similarState.forId !== selected.grievance_id
  );
  const similarCases =
    selected && similarState.forId === selected.grievance_id ? similarState.cases : [];

  return (
    <section
      aria-label="Officer Triage Console"
      className="mx-auto flex w-full max-w-7xl flex-col gap-3 pb-8"
    >
      <KpiFilterBar
        filter={filter}
        onFilterChange={setFilter}
        kpis={queueData?.kpis}
        hotspotsOpen={hotspotsOpen}
        onToggleHotspots={() => setHotspotsOpen((prev) => !prev)}
        talukaFilter={talukaFilter}
        onTalukaChange={setTalukaFilter}
        talukaHotspots={queueData?.taluka_hotspots}
      />

      {/* Master-Detail Split */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <QueueListPane
          hasMore={!!queueData?.has_more}
          loadingMore={loadingMore}
          onLoadMore={loadMore}
          searchInputRef={searchInputRef}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          queueError={queueError}
          items={queueData?.items ?? null}
          selectedId={selected?.grievance_id ?? null}
          onSelectItem={handleSelectItem}
        />

        <div className="min-w-0 flex-1">
          {!selected ? (
            <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--ink-secondary)] civic-card-shadow">
              Select a grievance from the queue to inspect policy, RAG evidence, and execute
              dispatch.
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="civic-mono font-semibold">
                  {selected.data_origin} · {selected.workflow_stage}
                </span>
                {selected.data_origin === "LIVE" &&
                  selected.status === "Submitted" &&
                  ["FAILED_ANALYSIS", "ANALYSIS_PENDING"].includes(
                    selected.workflow_stage
                  ) && (
                    <button
                      className="civic-focus min-h-11 rounded-lg border bg-white px-3 font-medium"
                      disabled={retrying}
                      onClick={recover}
                    >
                      {retrying ? "Analyzing…" : "Run analysis again"}
                    </button>
                  )}
                {reveal?.id === selected.grievance_id && (
                  <button
                    type="button"
                    className="civic-focus min-h-11 rounded-lg border px-3 font-medium"
                    onClick={hideIdentity}
                  >
                    Hide identity now · {remaining}s
                  </button>
                )}
              </div>
              <GrievanceDetailCard
                selected={selected}
                targetDeptId={targetDeptId}
                targetDeptName={targetDeptName}
                unmaskedText={reveal?.id === selected.grievance_id ? reveal.text : undefined}
                unmaskOpen={unmaskOpenForId === selected.grievance_id}
                unmaskReason={unmaskReason}
                unmaskSubmitting={unmaskSubmitting}
                unmaskError={unmaskError}
                onOpenUnmask={() => setUnmaskOpenForId(selected.grievance_id)}
                onCancelUnmask={() => setUnmaskOpenForId(null)}
                onUnmaskReasonChange={setUnmaskReason}
                onConfirmUnmask={handleConfirmUnmask}
              />

              <details className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 text-sm">
                <summary className="civic-focus flex min-h-12 cursor-pointer items-center justify-between gap-2 font-semibold">
                  Why this decision? <span aria-hidden>⌄</span>
                </summary>
                <div className="space-y-2 pb-4 leading-relaxed">
                  <p>
                    {selected.subcategory ?? "Classification pending"} ·{" "}
                    {selected.language ?? "Language pending"}
                  </p>
                  <p>
                    {selected.decision_evidence?.department_id
                      ? "Policy recommendation · " + selected.decision_evidence.department_id
                      : "No recorded policy recommendation"}
                  </p>
                  {selected.decision_evidence?.reasons?.map((reason) => (
                    <p key={reason}>{reason}</p>
                  ))}
                  {selected.decision_evidence?.failure && (
                    <p>
                      Analysis stopped · {selected.decision_evidence.failure}. The original
                      receipt remains valid.
                    </p>
                  )}
                  {selected.decision_evidence?.recurrence != null && (
                    <p>
                      Prior reports in the same area over 90 days ·{" "}
                      {selected.decision_evidence.recurrence}
                    </p>
                  )}
                  {selected.sla_assessment?.grounded_reasons.map((reason) => (
                    <p key={reason}>{reason}</p>
                  ))}
                  {selected.identity_hiding && (
                    <p>
                      Audited reveals · {selected.unmask_events_count}
                      {selected.last_reveal &&
                        " · Last revealed " + new Date(selected.last_reveal).toLocaleString()}
                    </p>
                  )}
                </div>
              </details>
              {!selected.identity_hiding && (
                <IncidentRagCard
                  grievanceId={selected.grievance_id}
                  incidentLinks={selected.incident_links}
                  incidentBusy={incidentBusy}
                  onIncidentDecision={handleIncidentDecision}
                  loadingSimilar={loadingSimilar}
                  similarCases={similarCases}
                />
              )}

              <OfficerActionBar
                selected={selected}
                departments={queueData?.departments ?? []}
                targetDeptId={targetDeptId}
                targetDeptName={targetDeptName}
                assigning={assigning}
                actionFeedback={actionFeedback}
                onApproveAssign={handleApproveAndAssign}
                reviewOpen={reviewOpen}
                onToggleReview={() => {
                  if (!reviewOpen && selected.recommended_department_id) {
                    setReviewDeptId(selected.recommended_department_id);
                  }
                  setReviewOpen((prev) => !prev);
                }}
                onCloseReview={() => setReviewOpen(false)}
                reviewAction={reviewAction}
                setReviewAction={setReviewAction}
                reviewDeptId={reviewDeptId}
                setReviewDeptId={setReviewDeptId}
                reviewNote={reviewNote}
                setReviewNote={setReviewNote}
                reviewResolution={reviewResolution}
                setReviewResolution={setReviewResolution}
                reviewSubmitting={reviewSubmitting}
                onSubmitReview={handleSubmitReview}
                auditDrawerOpen={auditDrawerOpen}
                setAuditDrawerOpen={setAuditDrawerOpen}
                drawerSummaryText={drawerSummaryText}
              />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
