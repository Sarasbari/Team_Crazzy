"use client";

import { AlertTriangle, Eye, Loader2, Lock, ShieldAlert, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/officer/status-badge";
import type { OfficerQueueItem } from "@/lib/types/ui";
import { cn } from "@/lib/utils";

interface GrievanceDetailCardProps {
  selected: OfficerQueueItem;
  targetDeptId: string;
  targetDeptName: string;
  unmaskedText: string | undefined;
  unmaskOpen: boolean;
  unmaskReason: string;
  unmaskSubmitting: boolean;
  unmaskError: string | null;
  onOpenUnmask: () => void;
  onCancelUnmask: () => void;
  onUnmaskReasonChange: (val: string) => void;
  onConfirmUnmask: (e: React.FormEvent) => void;
}

export function GrievanceDetailCard({
  selected,
  targetDeptId,
  targetDeptName,
  unmaskedText,
  unmaskOpen,
  unmaskReason,
  unmaskSubmitting,
  unmaskError,
  onOpenUnmask,
  onCancelUnmask,
  onUnmaskReasonChange,
  onConfirmUnmask,
}: GrievanceDetailCardProps) {
  const locationLabel = [selected.normalized_taluka, selected.normalized_locality]
    .filter(Boolean)
    .join(", ");

  if (selected.identity_hiding) {
    return (
      <>
        {/* Top Red Sensitive Banner */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[oklch(0.76_0.12_25)] bg-[oklch(0.95_0.04_25)] px-4 py-3 text-[oklch(0.38_0.17_25)]">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wide">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>
              {selected.sensitive
                ? "Identity protected · Human review required"
                : "Private complaint · " + selected.workflow_stage}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full border border-[oklch(0.75_0.12_25)] bg-white/80 px-2.5 py-1 text-[11px] font-semibold text-[oklch(0.40_0.17_25)] whitespace-nowrap">
            <Lock className="h-3 w-3" />
            Auto-Close Blocked
          </span>
        </div>

        {/* Block 1: Redacted / Audited Unmask Complaint Card */}
        <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 civic-card-shadow sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="civic-mono text-base font-bold text-[var(--ink-primary)]">
                {selected.grievance_id}
                {selected.normalized_taluka && (
                  <span className="font-sans font-semibold"> · {locationLabel}</span>
                )}
              </h2>
            </div>
            <StatusBadge status={selected.status} />
          </div>

          <div
            className="mt-4 min-h-[76px] rounded-[10px] border border-[oklch(0.84_0.06_25)] bg-[var(--bg-subtle)] p-3.5"
          >
            {unmaskedText ? (
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[oklch(0.40_0.17_25)]">
                  Visible for 60s
                </span>
                <p className="text-sm leading-relaxed text-[var(--ink-primary)]">
                  {unmaskedText}
                </p>
              </div>
            ) : unmaskOpen ? (
              <form onSubmit={onConfirmUnmask} className="flex flex-col gap-2.5">
                <label
                  htmlFor="unmask-audit-reason"
                  className="text-xs font-semibold text-[var(--ink-primary)]"
                >
                  Audit reason
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    id="unmask-audit-reason"
                    value={unmaskReason}
                    onChange={(e) => onUnmaskReasonChange(e.target.value)}
                    placeholder="e.g. Duty officer verifying urgent dispatch details"
                    className="min-h-11 flex-1 rounded-[8px] border-[var(--border-subtle)] bg-white text-sm civic-focus"
                  />
                  <div className="flex gap-2">
                    <Button
                      type="submit"
                      disabled={unmaskSubmitting}
                      className="min-h-11 rounded-[8px] bg-[var(--status-danger)] px-4 text-xs font-semibold text-white whitespace-nowrap civic-focus"
                    >
                      {unmaskSubmitting ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        "Confirm Unmask"
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={onCancelUnmask}
                      className="min-h-11 rounded-[8px] text-xs whitespace-nowrap civic-focus"
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
                {unmaskError && (
                  <p role="alert" className="text-xs font-medium text-[var(--status-danger)]">
                    {unmaskError}
                  </p>
                )}
              </form>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-medium text-[var(--ink-secondary)]">
                  <Lock className="h-4 w-4 shrink-0 text-[oklch(0.45_0.16_25)]" />
                  <span className="civic-mono">
                    [REDACTED — IDENTITY PROTECTED · Role-restricted]
                  </span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={onOpenUnmask}
                  className="min-h-11 gap-1.5 rounded-[8px] border-[oklch(0.75_0.12_25)] bg-white px-3.5 text-xs font-semibold text-[oklch(0.40_0.17_25)] whitespace-nowrap hover:bg-[oklch(0.96_0.03_25)] civic-focus"
                >
                  <Eye className="h-4 w-4" />
                  Reveal Identity
                </Button>
              </div>
            )}
          </div>

          {/* 4-column Policy Strip */}
          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5">
              <div className="text-[11px] font-medium text-[var(--ink-secondary)]">
                Category Policy
              </div>
              <div className="civic-mono mt-0.5 text-xs font-semibold text-[var(--ink-primary)]">
                {selected.category_id ?? "SAFETY_GATE"}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--ink-secondary)]">
                {selected.subcategory ?? "Classification pending"}
              </div>
            </div>
            <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5">
              <div className="text-[11px] font-medium text-[var(--ink-secondary)]">
                Target Dept
              </div>
              <div className="civic-mono mt-0.5 text-xs font-semibold text-[var(--ink-primary)]">
                {targetDeptId}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--ink-secondary)]">
                {targetDeptName}
              </div>
            </div>
            <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5">
              <div className="text-[11px] font-medium text-[var(--ink-secondary)]">
                SLA Target
              </div>
              <div className="civic-mono mt-0.5 text-xs font-semibold text-[oklch(0.40_0.17_25)]">
                {selected.sla_days == null ? "SLA pending" : selected.sla_days + " d"} (
                {selected.priority ?? "Pending"})
              </div>
            </div>
            <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5">
              <div className="text-[11px] font-medium text-[var(--ink-secondary)]">
                AI Auto-Close
              </div>
              <div className="civic-mono mt-0.5 text-xs font-semibold text-[oklch(0.40_0.17_25)]">
                BLOCKED BY POLICY
              </div>
            </div>
          </div>
        </div>

        {/* Block 2: Deterministic Safety & Routing Evidence Card (F03: zero fake confidence %) */}
        <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 civic-card-shadow sm:p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--ink-primary)]">
            <Sparkles className="h-4 w-4 text-[var(--accent-voice)]" />
            Deterministic Safety & Routing Evidence
          </h3>
          <ul className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
            <li className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2">
              <span className="font-semibold text-[var(--ink-primary)]">
                Pre-screen Safety Gate:
              </span>{" "}
              <span className="text-[var(--ink-secondary)]">
                {selected.decision_evidence?.safety?.join(", ") || "Protected pending review"}
              </span>
            </li>
            <li className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2">
              <span className="font-semibold text-[var(--ink-primary)]">Category Policy:</span>{" "}
              <span className="civic-mono text-[var(--ink-secondary)]">
                {selected.category_id ?? "PRE_SCREEN"} · {selected.sensitive ? "Sensitive" : "Standard"}
                {selected.identity_hiding ? " · Redacted" : ""}
              </span>
            </li>
            <li className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2">
              <span className="font-semibold text-[var(--ink-primary)]">
                Public RAG Index:
              </span>{" "}
              <span className="text-[var(--ink-secondary)]">Excluded</span>
            </li>
            <li className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2">
              <span className="font-semibold text-[var(--ink-primary)]">Webhook Payload:</span>{" "}
              <span className="text-[var(--ink-secondary)]">
                {selected.latest_outbox ? "Complaint hidden" : "No delivery recorded"}
              </span>
            </li>
          </ul>
          {selected.officer_rationale && (
            <p className="mt-3 text-xs leading-relaxed text-[var(--ink-secondary)]">
              {selected.officer_rationale}
            </p>
          )}
        </div>
      </>
    );
  }

  return (
    <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 civic-card-shadow sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="civic-mono text-base font-bold text-[var(--ink-primary)]">
          {selected.grievance_id}
          {locationLabel && (
            <span className="font-sans font-semibold"> · {locationLabel}</span>
          )}
        </h2>
        <div className="flex items-center gap-2">
          <span className="civic-mono rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ink-secondary)]">
            {selected.workflow_stage}
          </span>
          <StatusBadge status={selected.status} />
        </div>
      </div>

      {/* Equal-height, matching-border 2-column grid (F16) */}
      <div className="mt-4 grid grid-cols-1 items-stretch gap-3 md:grid-cols-2">
        <div className="flex flex-col rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-secondary)]">
            Original Text ({selected.language ?? "unknown"})
          </span>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--ink-primary)]">
            {selected.complaint_text}
          </p>
        </div>
        <div className="flex flex-col rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-secondary)]">
            AI summary · Unverified
          </span>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--ink-primary)]">
            {selected.summary_en || selected.complaint_text}
          </p>
        </div>
      </div>

      {selected.decision_evidence && !selected.identity_hiding && <aside className="pn-fold">
        <b>Routing &amp; SLA · AI estimates</b>
        <p>Classification {selected.decision_evidence.confidence==null?"unavailable":Math.round(100*selected.decision_evidence.confidence)+"%"} · Tone {selected.decision_evidence.sentiment??"unknown"}</p>
        {selected.decision_evidence.reported_impact&&<p>Citizen reported {selected.decision_evidence.reported_impact.count} {selected.decision_evidence.reported_impact.unit}</p>}
        <p>{selected.decision_evidence.policy_rule_ids?.join(" · ")}</p>
        {selected.decision_evidence.proposal&&<p>Proposed next step · Verify whether the response from {selected.decision_evidence.proposal.id} applies here. Historical record: {selected.decision_evidence.proposal.intervention}</p>}
        {selected.decision_evidence.resolution_eligible&&<p>Eligible for a proposal only. Verify the outcome before closure.</p>}
        {!!selected.decision_evidence.precedents?.length&&<details><summary>District archive · Synthetic precedents</summary>
        {selected.decision_evidence.precedents.map(p=><p key={p.id}><b>{p.id}</b> · {p.intervention}</p>)}</details>}
        {selected.langfuse_trace_url&&<a href={selected.langfuse_trace_url} target="_blank" rel="noreferrer">View trace ↗</a>}
      </aside>}
      {/* 4-column policy strip */}
      <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5">
          <div className="text-[11px] font-medium text-[var(--ink-secondary)]">
            Category ID
          </div>
          <div className="civic-mono mt-0.5 text-xs font-semibold text-[var(--ink-primary)]">
            {selected.category_id ?? "UNCLASSIFIED"}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-[var(--ink-secondary)]">
            {selected.subcategory ?? "Manual classification"}
          </div>
        </div>
        <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5">
          <div className="text-[11px] font-medium text-[var(--ink-secondary)]">
            Responsible Dept
          </div>
          <div className="civic-mono mt-0.5 text-xs font-semibold text-[var(--ink-primary)]">
            {targetDeptId}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-[var(--ink-secondary)]">
            {targetDeptName}
          </div>
        </div>
        <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5">
          <div className="text-[11px] font-medium text-[var(--ink-secondary)]">SLA Target</div>
          <div className="civic-mono mt-0.5 text-xs font-semibold text-[var(--ink-primary)]">
            {selected.sla_days !== null ? `${selected.sla_days} days` : "Pending"}
          </div>
        </div>
        <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5">
          <div className="text-[11px] font-medium text-[var(--ink-secondary)]">Priority</div>
          <div className="civic-mono mt-0.5 text-xs font-semibold text-[var(--ink-primary)]">
            {selected.priority ?? "Pending"}
          </div>
        </div>
      </div>

      {/* Grounded SLA Risk Banner (exact denominators, zero fake %) */}
      {selected.sla_assessment && (
        <div
          className={cn(
            "mt-4 flex items-start gap-2.5 rounded-[10px] border px-3.5 py-2.5 text-xs",
            selected.sla_assessment.risk_band === "HIGH"
              ? "border-[oklch(0.82_0.11_65)] bg-[oklch(0.96_0.04_72)] text-[oklch(0.36_0.11_55)]"
              : "border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--ink-primary)]"
          )}
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p className="civic-mono leading-relaxed">
            {selected.sla_assessment.grounded_reasons.join(" · ")}
          </p>
        </div>
      )}

      {selected.officer_rationale && (
        <p className="mt-3 text-xs leading-relaxed text-[var(--ink-secondary)]">
          {selected.officer_rationale}
        </p>
      )}
    </div>
  );
}
