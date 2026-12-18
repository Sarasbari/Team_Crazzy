"use client";

import dynamic from "next/dynamic";
import { PaperSkeleton } from "@/components/paper/skeleton";
import {
  CommandCentre,
  HistorySummary,
  useOfficerHistory,
  type InsightSelection,
  type QuickAction,
} from "./command-centre";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OfficerActionBar, type ReviewActionKind } from "@/components/officer/action-audit-drawer";
import { GrievanceDetailCard } from "@/components/officer/grievance-detail-card";
import { IncidentRagCard } from "@/components/officer/incident-rag-card";
import { KpiFilterBar } from "@/components/officer/kpi-filter-bar";
import { OfficerAuthGate } from "@/components/officer/officer-auth-gate";
import { eligibleForCleanup } from "@/lib/engines/cleanup-decision";
import { CleanupReviewPanel } from "./cleanup-review-panel";
import { QueueListPane } from "@/components/officer/queue-list-pane";
import { ReportPager } from "@/components/ui/report-pager";
import type { OfficerQueueFilter } from "@/lib/constants/enums";
import type { OfficerQueueItem, OfficerQueueResponse, SimilarRagCase } from "@/lib/types/ui";

const DistrictInsights = dynamic(
  () => import("./district-insights").then((m) => m.DistrictInsights),
  { loading: () => <PaperSkeleton /> }
);
type View = "Overview" | "Queue" | "Insights";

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
  const [view, setView] = useState<View>("Overview");
  const [insight, setInsight] = useState<InsightSelection>({});
  const [detailOpen, setDetailOpen] = useState(false);
  const [requested, setRequested] = useState<string | null>(null);
  const [revision, reload] = useState(0);
  const history = useOfficerHistory(authenticated);
  const [filter, setFilter] = useState<OfficerQueueFilter>("all");
  const [talukaFilter, setTalukaFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [hotspotsOpen, setHotspotsOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [response, setQueueData] = useState<OfficerQueueResponse | null>(null);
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
  const [reveal, setReveal] = useState<{ id: string; text: string; expires: number } | null>(null);
  const [remaining, setRemaining] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const [size,setSize]=useState(25);
  const scopeKey=JSON.stringify([filter,searchQuery,talukaFilter,view,requested]);
  const [position,setPosition]=useState({key:"",page:1});
  const page=position.key===scopeKey?position.page:1;
  const goLast=useRef(false);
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

  const busy = assigning || reviewSubmitting || !!incidentBusy || retrying;
  const currentId = useRef(selectedId);
  useEffect(() => {
    currentId.current = selectedId;
  }, [selectedId]);
  const [loadedUrl, setLoadedUrl] = useState("");
  const buildQueueUrl = useCallback(() => {
    if (view === "Overview") return "/api/v1/officer/queue?overview=1&filter=all&limit=5";
    const qs = new URLSearchParams({ filter, limit:String(size),offset:String((page-1)*size),total:"1" });
    if (talukaFilter) qs.set("taluka", talukaFilter);
    if (requested) qs.set("exact", "1");
    if (searchQuery.trim()) qs.set("search", searchQuery.trim());
    return `/api/v1/officer/queue?${qs.toString()}`;
  }, [filter, talukaFilter, searchQuery, view, requested,size,page]);
  const queueUrl = buildQueueUrl();
  const queueData = loadedUrl === queueUrl ? response : null;

  // Refresh through a single effect so a stale request cannot replace a newer selection.
  function refreshQueue() {
    reload((n) => n + 1);
  }
  useEffect(() => {
    if (!authenticated || view === "Insights") return;
    const controller = new AbortController();
    fetch(queueUrl, { signal: controller.signal })
      .then(async (res) => {
        const data = (await res.json()) as OfficerQueueResponse & { error?: string };
        if (!res.ok) throw new Error(data.error || "Could not load the queue.");
        if (controller.signal.aborted) return;
        if(data.total!=null&&page>1&&data.total<=(page-1)*size){
          setPosition({key:scopeKey,page:Math.max(1,Math.ceil(data.total/size))});return;
        }
        setQueueData(data);
        setLoadedUrl(queueUrl);
        setQueueError(null);
        const id = currentId.current;
        if (!id || !data.items.some((item) => item.grievance_id === id)) {
          // A refreshed filter may remove the active case. Never carry its draft forward.
          setReviewOpen(false);
          setReviewNote("");
          setReviewResolution("");
          setReviewAction("reassign_department");
          setUnmaskReason("");
          setUnmaskOpenForId(null);
          setAuditDrawerOpen(false);
          setActionFeedback(null);
          setSelectedId(data.items.at(goLast.current?-1:0)?.grievance_id ?? null);
          goLast.current=false;
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted)
          setQueueError(err instanceof Error ? err.message : "Could not load the queue.");
      });
    return () => controller.abort();
  }, [authenticated, view, queueUrl, refreshSignal, revision,page,size,scopeKey]);

  // Cmd/Ctrl+K focuses search, Esc clears/closes secondary panels
  useEffect(() => {
    if (!authenticated) return;
    function onKeyDown(e: KeyboardEvent) {
      if (!busy && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        hideIdentity();
        setDetailOpen(false);
        setView("Queue");
        requestAnimationFrame(() => searchInputRef.current?.focus());
      } else if (e.key === "Escape") {
        hideIdentity();
        setReviewOpen(false);
        setUnmaskOpenForId(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [authenticated, hideIdentity, busy]);

  const selected: OfficerQueueItem | null = useMemo(() => {
    if (view !== "Queue" || !queueData || !selectedId) return null;
    return queueData.items.find((i) => i.grievance_id === selectedId) ?? null;
  }, [queueData, selectedId, view]);

  useEffect(() => {
    if (!selected || !authenticated || selected.sensitive || selected.identity_hiding) return;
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

  function clearDetail() {
    hideIdentity();
    setDetailOpen(false);
    setRequested(null);
    setReviewAction("reassign_department");
    setReviewNote("");
    setReviewResolution("");
    setReviewOpen(false);
    setUnmaskOpenForId(null);
    setUnmaskReason("");
    setUnmaskError(null);
    setAuditDrawerOpen(false);
    setActionFeedback(null);
    setQueueError(null);
  }
  function navigate(next: View, selection: InsightSelection = {}) {
    clearDetail();
    setInsight(selection);
    setView(next);
    if (next !== "Queue" || requested) {
      setSearchQuery("");
      setFilter("all");
      setTalukaFilter("");
    }
    window.scrollTo(0, 0);
  }
  function openCase(item: OfficerQueueItem, action: QuickAction) {
    navigate("Queue");
    setFilter("all");
    setTalukaFilter("");
    setSearchQuery(item.grievance_id);
    setRequested(item.grievance_id);
    setSelectedId(item.grievance_id);
    setDetailOpen(true);
    if (action === "mark_resolved" || action === "set_in_progress") {
      setReviewAction(action);
      setReviewOpen(true);
    }
  }
  function handleSelectItem(item: OfficerQueueItem) {
    clearDetail();
    setDetailOpen(true);
    if (window.matchMedia("(max-width:1023px)").matches) window.scrollTo(0, 0);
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
    if (!selected || assigning) return;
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
      refreshQueue();
    } catch (err) {
      setActionFeedback(err instanceof Error ? err.message : "Assignment error");
    } finally {
      setAssigning(false);
    }
  }

  async function handleSubmitReview(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    if (
      reviewNote.trim().length < 3 ||
      (reviewAction === "mark_resolved" && reviewResolution.trim().length < 5)
    ) {
      setActionFeedback(
        "Enter an audit note and, for resolution, a summary of at least five characters."
      );
      return;
    }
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
            note: reviewNote.trim(),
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
      refreshQueue();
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
      refreshQueue();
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
        refreshQueue();
      }
    } finally {
      setIncidentBusy(null);
    }
  }

  const currentIndex=queueData?.items.findIndex(r=>r.grievance_id===selectedId)??-1;
  function changePage(next:number,newSize=size,detail=false){
    if(busy||((reviewNote||reviewResolution)&&!window.confirm("Discard your unsaved review?")))return;
    clearDetail();setDetailOpen(detail);goLast.current=detail&&next<page;
    setSize(newSize);setPosition({key:scopeKey,page:next});
  }
  function preview(direction:number){
    const row=queueData?.items[currentIndex+direction];
    if(!row)return changePage(page+direction,size,true);
    if((reviewNote||reviewResolution)&&!window.confirm("Discard your unsaved review?"))return;
    handleSelectItem(row);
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
      refreshQueue();
    } catch {
      setActionFeedback("Could not confirm analysis. Refresh before retrying.");
    } finally {
      setRetrying(false);
    }
  }
  if (!authenticated) {
    return <OfficerAuthGate onAuthenticated={onAuthenticated} />;
  }

  const targetDeptId = selected?.recommended_department_id || selected?.department_id || "D020";
  const targetDeptName =
    selected?.recommended_department_name ||
    queueData?.departments.find((d) => d.department_id === targetDeptId)?.department_name ||
    (selected?.department_id === targetDeptId ? selected.department_name : null) ||
    (targetDeptId === "D020" ? "District Grievance Coordination Cell" : targetDeptId);

  const isAlreadyAssigned =
    selected?.workflow_stage === "HUMAN_ASSIGNED" || selected?.workflow_stage === "AUTO_ASSIGNED";

  const drawerSummaryText = selected
    ? selected.identity_hiding
      ? `PII Redaction: Active · Unmask Events: ${selected.unmask_events_count}`
      : isAlreadyAssigned
        ? `✓ DB Tx: Committed · ${selected.mock_webhook_id ?? "MOCK-WEBHOOK"} · ${selected.latest_outbox?.status ?? "No delivery recorded"}`
        : "Pending Assignment"
    : "Pending Assignment";

  const loadingSimilar = Boolean(
    selected &&
    !selected.sensitive &&
    !selected.identity_hiding &&
    similarState.forId !== selected.grievance_id
  );
  const similarCases =
    selected && similarState.forId === selected.grievance_id ? similarState.cases : [];

  const historyFallback = history.failed ? (
    <p role="alert">
      Historical reports unavailable.{" "}
      <button className="underline" onClick={history.retry}>
        Try again
      </button>
    </p>
  ) : (
    <PaperSkeleton />
  );
  const detailVisible = detailOpen && (!queueData || !!selected);

  return (
    <section
      aria-label="Officer Triage Console"
      className="mx-auto flex w-full max-w-7xl flex-col gap-3 pb-8"
    >
      <nav className="pc-nav" aria-label="Officer workspace">
        {(["Overview", "Queue", "Insights"] as const).map((name) => (
          <button
            key={name}
            disabled={busy}
            aria-current={view === name ? "page" : undefined}
            onClick={() => navigate(name)}
          >
            {name}
          </button>
        ))}
      </nav>
      {view === "Overview" ? (
        <CommandCentre
          data={queueData}
          error={queueError}
          retry={refreshQueue}
          open={openCase}
          filter={(id) => {
            navigate("Queue");
            setFilter(id);
          }}
        >
          {history.rows ? (
            <HistorySummary
              rows={history.rows}
              open={(selection) => navigate("Insights", selection)}
            />
          ) : (
            historyFallback
          )}
        </CommandCentre>
      ) : view === "Insights" ? (
        history.rows ? (
          <DistrictInsights rows={history.rows} initial={insight} />
        ) : (
          historyFallback
        )
      ) : (
        <div className={"pc-queue " + (detailVisible ? "pc-selected" : "")}>
          <div className="pc-filter-stack" inert={busy}>
            <KpiFilterBar
              filter={filter}
              onFilterChange={(id) => {
                clearDetail();
                setFilter(id);
                if (requested) setSearchQuery("");
              }}
              kpis={queueData?.kpis}
              hotspotsOpen={hotspotsOpen}
              onToggleHotspots={() => setHotspotsOpen((prev) => !prev)}
              talukaFilter={talukaFilter}
              onTalukaChange={(v) => {
                clearDetail();
                setTalukaFilter(v);
              }}
              talukaHotspots={queueData?.taluka_hotspots}
            />
          </div>
          {queueError && (
            <button className="pc-more" onClick={refreshQueue}>
              Retry queue
            </button>
          )}
          {requested && (
            <button disabled={busy} className="pc-more" onClick={() => navigate("Queue")}>
              ← Full queue
            </button>
          )}
          {/* Master-Detail Split */}
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
            <div className="contents" inert={busy}>
              <QueueListPane
                pager={!requested&&queueData&&<ReportPager total={queueData.total??(queueData.offset+queueData.items.length+Number(queueData.has_more))} page={page} size={size} onPage={n=>changePage(n)} onSize={n=>changePage(Math.floor((page-1)*size/n)+1,n)}/>}
                searchInputRef={searchInputRef}
                searchQuery={searchQuery}
                onSearchChange={(q) => {
                  clearDetail();
                  setSearchQuery(q);
                }}
                queueError={queueError}
                items={queueData?.items ?? null}
                selectedId={selected?.grievance_id ?? null}
                onSelectItem={handleSelectItem}
              />
            </div>

            <div className="pc-detail min-w-0 flex-1">
              {!requested&&selected&&queueData&&<div className="rv-preview">
                <button disabled={busy||(page===1&&currentIndex<=0)} onClick={()=>preview(-1)}>‹ Previous report</button>
                <button disabled={busy||(!queueData.has_more&&currentIndex===queueData.items.length-1)} onClick={()=>preview(1)}>Next report ›</button>
              </div>}
              {!requested && (
                <button disabled={busy} className="pc-more lg:hidden" onClick={clearDetail}>
                  ← Back to queue
                </button>
              )}
              {!queueData ? (
                queueError ? (
                  <p role="alert">{queueError}</p>
                ) : (
                  <PaperSkeleton />
                )
              ) : !selected || (requested && requested !== selected.grievance_id) ? (
                <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--ink-secondary)] civic-card-shadow">
                  Select a grievance from the queue to inspect policy, RAG evidence, and execute
                  dispatch.
                </div>
              ) : (
                <div key={selected.grievance_id} className="pc-case flex flex-col gap-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="civic-mono font-semibold">
                      {selected.data_origin} · {selected.workflow_stage}
                    </span>
                    {selected.data_origin === "LIVE" &&
                      selected.status === "Submitted" &&
                      ["FAILED_ANALYSIS", "ANALYSIS_PENDING"].includes(selected.workflow_stage) && (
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
                  {eligibleForCleanup(selected) && (
                    <CleanupReviewPanel key={selected.grievance_id} report={selected.grievance_id} />
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
