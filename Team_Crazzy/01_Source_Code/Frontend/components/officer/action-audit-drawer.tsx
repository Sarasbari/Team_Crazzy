"use client";

import { useState } from "react";
import { DepartmentArt } from "./command-centre";
import { AnimatePresence, motion } from "motion/react";
import { CheckCircle2, ChevronDown, ChevronUp, ExternalLink, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CIVIC_SPRING } from "@/lib/constants/motion";
import type { OfficerQueueItem, OfficerQueueResponse } from "@/lib/types/ui";

export type ReviewActionKind =
  | "reassign_department"
  | "escalate"
  | "request_info"
  | "set_in_progress"
  | "mark_resolved";

interface OfficerActionBarProps {
  selected: OfficerQueueItem;
  departments: OfficerQueueResponse["departments"];
  targetDeptId: string;
  targetDeptName: string;
  assigning: boolean;
  actionFeedback: string | null;
  onApproveAssign: () => void;
  reviewOpen: boolean;
  onToggleReview: () => void;
  onCloseReview: () => void;
  reviewAction: ReviewActionKind;
  setReviewAction: (val: ReviewActionKind) => void;
  reviewDeptId: string;
  setReviewDeptId: (val: string) => void;
  reviewNote: string;
  setReviewNote: (val: string) => void;
  reviewResolution: string;
  setReviewResolution: (val: string) => void;
  reviewSubmitting: boolean;
  onSubmitReview: (e: React.FormEvent) => void;
  auditDrawerOpen: boolean;
  setAuditDrawerOpen: (open: boolean | ((p: boolean) => boolean)) => void;
  drawerSummaryText: string;
}

export function OfficerActionBar({
  selected,
  departments,
  targetDeptId,
  targetDeptName,
  assigning,
  actionFeedback,
  onApproveAssign,
  reviewOpen,
  onToggleReview,
  onCloseReview,
  reviewAction,
  setReviewAction,
  reviewDeptId,
  setReviewDeptId,
  reviewNote,
  setReviewNote,
  reviewResolution,
  setReviewResolution,
  reviewSubmitting,
  onSubmitReview,
  auditDrawerOpen,
  setAuditDrawerOpen,
  drawerSummaryText,
}: OfficerActionBarProps) {
  const [confirm, setConfirm] = useState(false);
  const success =
    actionFeedback?.startsWith("Assigned to ") || actionFeedback?.startsWith("Updated ");
  return (
    <div className="pc-audit rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 civic-card-shadow sm:p-5">
      <div className="pc-routing">
        <div>
          <small>Assignment destination</small>
          <h3>{targetDeptName}</h3>
          <small>{targetDeptId}</small>
        </div>
        <DepartmentArt item={selected} />
        {actionFeedback?.startsWith("Assigned to ") && <i aria-hidden />}
      </div>
      {/* Strictly 2 primary action controls */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <motion.div whileTap={{ scale: 0.98 }} className="flex-1">
          <Button
            type="button"
            disabled={
              assigning ||
              reviewSubmitting ||
              ["Resolved", "Closed"].includes(selected.status) ||
              selected.workflow_stage === "ANALYZING"
            }
            onClick={() => {
              onCloseReview();
              setConfirm(true);
            }}
            className="min-h-12 w-full rounded-[8px] bg-[var(--ink-primary)] px-4 text-xs font-semibold text-[var(--bg-canvas)] whitespace-nowrap hover:bg-[oklch(0.26_0.04_258)] civic-navy-shadow civic-focus sm:text-sm"
          >
            {assigning ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Executing DB Tx & Webhook…
              </>
            ) : selected.identity_hiding ? (
              `Assign to ${targetDeptId} →`
            ) : (
              `Approve & Assign to ${targetDeptId} →`
            )}
          </Button>
        </motion.div>

        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setConfirm(false);
            onToggleReview();
          }}
          className="min-h-12 rounded-[8px] border-[var(--border-subtle)] px-4 text-xs font-semibold text-[var(--ink-primary)] whitespace-nowrap hover:bg-[var(--bg-subtle)] civic-focus sm:text-sm"
        >
          {selected.identity_hiding ? "Escalate / Reassign ▾" : "Change Dept / Escalate ▾"}
        </Button>
      </div>

      {confirm && (
        <div className="pc-confirm">
          <b>
            Assign {selected.grievance_id} to {targetDeptName}?
          </b>
          <div>
            <Button variant="outline" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button
              disabled={assigning || reviewSubmitting}
              onClick={() => {
                setConfirm(false);
                onCloseReview();
                onApproveAssign();
              }}
            >
              Confirm assignment
            </Button>
          </div>
        </div>
      )}
      {actionFeedback && (
        <div role="status" className={success ? "pc-good" : "pc-failure"}>
          {success && <CheckCircle2 className="h-4 w-4 shrink-0" />}
          <span className="civic-mono">{actionFeedback}</span>
        </div>
      )}

      <AnimatePresence>
        {reviewOpen && (
          <motion.form
            onSubmit={onSubmitReview}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={CIVIC_SPRING}
            className="mt-3 flex flex-col gap-2.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3"
          >
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Select
                value={reviewAction}
                onValueChange={(v) => setReviewAction(v as ReviewActionKind)}
              >
                <SelectTrigger className="min-h-11 rounded-[8px] bg-white text-xs civic-focus">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="reassign_department">Reassign Department</SelectItem>
                  <SelectItem value="escalate">Escalate to CRITICAL</SelectItem>
                  <SelectItem value="request_info">Request Citizen Info</SelectItem>
                  <SelectItem value="set_in_progress">Mark In Progress</SelectItem>
                  <SelectItem value="mark_resolved">Mark Resolved (Human)</SelectItem>
                </SelectContent>
              </Select>

              {reviewAction === "reassign_department" && (
                <Select value={reviewDeptId} onValueChange={setReviewDeptId}>
                  <SelectTrigger className="min-h-11 rounded-[8px] bg-white text-xs civic-focus">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {departments.map((d) => (
                      <SelectItem key={d.department_id} value={d.department_id}>
                        {d.department_id} · {d.department_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            <Input
              required
              minLength={3}
              maxLength={1500}
              aria-label="Officer audit note"
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
              placeholder="Officer audit note (min 3 chars)…"
              className="min-h-11 rounded-[8px] bg-white text-xs civic-focus"
            />

            {reviewAction === "mark_resolved" && (
              <Input
                required
                minLength={5}
                maxLength={2000}
                aria-label="Resolution summary"
                value={reviewResolution}
                onChange={(e) => setReviewResolution(e.target.value)}
                placeholder="Resolution summary (required, min 5 chars)…"
                className="min-h-11 rounded-[8px] bg-white text-xs civic-focus"
              />
            )}

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={onCloseReview}
                className="min-h-11 rounded-[8px] text-xs whitespace-nowrap civic-focus"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={reviewSubmitting}
                className="min-h-11 rounded-[8px] bg-[var(--ink-primary)] px-4 text-xs font-semibold text-white whitespace-nowrap civic-focus"
              >
                {reviewSubmitting ? "Applying…" : "Commit Review"}
              </Button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {/* Collapsible Audit & Trace Drawer */}
      <div className="mt-4 border-t border-[var(--border-subtle)] pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setAuditDrawerOpen((prev) => !prev)}
            className="inline-flex min-h-11 items-center gap-2 text-left text-xs font-medium text-[var(--ink-primary)] civic-focus"
          >
            <span className="civic-mono">{drawerSummaryText}</span>
            {auditDrawerOpen ? (
              <ChevronUp className="h-4 w-4 text-[var(--ink-secondary)]" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[var(--ink-secondary)]" />
            )}
          </button>

          {selected.langfuse_trace_url && (
            <a
              href={selected.langfuse_trace_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center gap-1 rounded-[8px] px-2 text-xs font-medium text-[var(--accent-voice)] whitespace-nowrap hover:underline civic-focus"
            >
              Open Live Langfuse Trace
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>

        {auditDrawerOpen && (
          <div className="mt-2 flex flex-col gap-1.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
            <div className="civic-mono space-y-1 break-words pb-2 text-xs">
              <p>Saved · {new Date(selected.created_at).toLocaleString()}</p>
              {selected.decision_evidence?.duration_ms != null && (
                <p>Analysis before commit · {selected.decision_evidence.duration_ms} ms</p>
              )}
              {selected.decision_evidence?.extraction_attempts != null && (
                <p>
                  Extraction attempts · {selected.decision_evidence.extraction_attempts} ·{" "}
                  {selected.decision_evidence.fallback
                    ? "Template acknowledgement"
                    : "Generated acknowledgement"}
                </p>
              )}
              {selected.decision_evidence?.simulation && (
                <p>Simulated · {selected.decision_evidence.simulation}</p>
              )}
              {selected.latest_outbox && (
                <p>
                  {selected.latest_outbox.mock_webhook_id} · {selected.latest_outbox.status} ·{" "}
                  {selected.latest_outbox.attempts} attempts
                </p>
              )}
              {!selected.langfuse_trace_url && <p>Live trace unavailable</p>}
            </div>
            {selected.recent_action_logs.length === 0 ? (
              <p className="text-xs text-[var(--ink-secondary)]">
                No audit events recorded for this grievance yet.
              </p>
            ) : (
              selected.recent_action_logs.map((log) => (
                <div
                  key={log.id}
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-1.5 text-xs last:border-none last:pb-0"
                >
                  <div>
                    <span className="civic-mono font-semibold text-[var(--ink-primary)]">
                      {log.action}
                    </span>{" "}
                    <span className="text-[var(--ink-secondary)]">by {log.actor}</span>
                  </div>
                  <span className="civic-mono text-[11px] text-[var(--ink-secondary)]">
                    {log.created_at.slice(0, 19).replace("T", " ")}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
