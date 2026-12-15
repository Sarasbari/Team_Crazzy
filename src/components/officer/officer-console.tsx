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
import type {
  OfficerQueueItem,
  OfficerQueueResponse,
  SimilarRagCase,
} from "@/lib/types/ui";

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
  const [filter, setFilter] = useState<OfficerQueueFilter>("needs_review");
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
  const [unmaskedMap, setUnmaskedMap] = useState<Record<string, string>>({});

  const [assigning, setAssigning] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewAction, setReviewAction] =
    useState<ReviewActionKind>("reassign_department");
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
        setReviewOpen(false);
        setUnmaskOpenForId(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [authenticated]);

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
    const deptId =
      selected.recommended_department_id || selected.department_id || "D020";
    setAssigning(true);
    setActionFeedback(null);
    try {
      const idempotencyKey = `ui-assign-${selected.grievance_id}-${deptId}-${Date.now()}`;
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
      setActionFeedback(
        `Assigned to ${deptId} · ${data.mock_webhook_id ?? "WEBHOOK"} (${data.webhook_status ?? "DELIVERED"})`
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
            ...(reviewAction === "reassign_department"
              ? { department_id: reviewDeptId }
              : {}),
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
    setUnmaskSubmitting(true);
    setUnmaskError(null);
    try {
      const res = await fetch(
        `/api/v1/grievances/${encodeURIComponent(selected.grievance_id)}/unmask`,
        {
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
      setUnmaskedMap((prev) => ({
        ...prev,
        [selected.grievance_id]: data.complaint_text!,
      }));
      setUnmaskOpenForId(null);
      setUnmaskReason("");
      await refreshQueue();
    } catch (err) {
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
      const res = await fetch(
        `/api/v1/incidents/${encodeURIComponent(incidentId)}/members`,
        {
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
        }
      );
      if (res.ok) {
        await refreshQueue();
      }
    } finally {
      setIncidentBusy(null);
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
        ? `✓ DB Tx: Committed · ${selected.mock_webhook_id ?? "MOCK-WEBHOOK"} · ${selected.latest_outbox?.status ?? "DELIVERED"}`
        : "Pending Assignment"
    : "Pending Assignment";

  const loadingSimilar = Boolean(
    selected &&
      !selected.sensitive &&
      similarState.forId !== selected.grievance_id
  );
  const similarCases =
    selected && similarState.forId === selected.grievance_id
      ? similarState.cases
      : [];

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
              Select a grievance from the queue to inspect policy, RAG evidence, and execute dispatch.
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <GrievanceDetailCard
                selected={selected}
                targetDeptId={targetDeptId}
                targetDeptName={targetDeptName}
                unmaskedText={unmaskedMap[selected.grievance_id]}
                unmaskOpen={unmaskOpenForId === selected.grievance_id}
                unmaskReason={unmaskReason}
                unmaskSubmitting={unmaskSubmitting}
                unmaskError={unmaskError}
                onOpenUnmask={() => setUnmaskOpenForId(selected.grievance_id)}
                onCancelUnmask={() => setUnmaskOpenForId(null)}
                onUnmaskReasonChange={setUnmaskReason}
                onConfirmUnmask={handleConfirmUnmask}
              />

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
