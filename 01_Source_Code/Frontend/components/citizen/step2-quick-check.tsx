"use client";

import { motion } from "motion/react";
import { CheckCircle2, Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import type { CitizenRecordState } from "@/components/citizen/types";
import { CIVIC_SPRING } from "@/lib/constants/motion";
import type { UiLabels } from "@/lib/i18n/ui-labels";

interface CitizenStep2QuickCheckProps {
  manualCategory?: string;
  displayCategory?: string;
  t: UiLabels;
  record: CitizenRecordState;
  analyzing: boolean;
  editableSummary: string;
  onSummaryChange: (summary: string) => void;
  quickAnswer: string;
  onQuickAnswerChange: (val: string) => void;
  effectiveDeptDisplay: string;
  savingPatch: boolean;
  onConfirmFinalize: () => void;
  onBackToStep1: () => void;
}

export function CitizenStep2QuickCheck({
  manualCategory,
  displayCategory,
  t,
  record,
  analyzing,
  editableSummary,
  onSummaryChange,
  quickAnswer,
  onQuickAnswerChange,
  effectiveDeptDisplay,
  savingPatch,
  onConfirmFinalize,
  onBackToStep1,
}: CitizenStep2QuickCheckProps) {
  return (
    <motion.div
      key="citizen-step-2"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={CIVIC_SPRING}
      className="flex flex-col gap-4"
    >
      {/* Saved Persist-First Proof Pill */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="civic-mono inline-flex items-center gap-1.5 rounded-full bg-[oklch(0.94_0.045_152)] px-3 py-1 text-xs font-semibold text-[oklch(0.32_0.13_152)] whitespace-nowrap">
          <CheckCircle2 className="h-3.5 w-3.5" />
          {t.savedPillPrefix} {record.grievance_id}
        </span>
        {record.identity_hiding && !manualCategory && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[oklch(0.94_0.05_25)] px-2.5 py-1 text-xs font-medium text-[oklch(0.42_0.16_25)] whitespace-nowrap">
            <Lock className="h-3 w-3" />
            {t.protectedLabel}
          </span>
        )}
      </div>

      {analyzing ? (
        <div className="flex min-h-[268px] flex-col gap-4" aria-live="polite">
          <div className="flex items-center gap-2 text-sm font-medium text-[var(--ink-primary)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-voice)]" />
            <span>{t.analyzingMessage}</span>
          </div>
          <div className="flex flex-col gap-1.5">
            <Skeleton className="h-4 w-28 rounded" />
            <Skeleton className="h-[82px] w-full rounded-[8px]" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Skeleton className="h-4 w-36 rounded" />
            <div className="flex flex-wrap gap-2">
              <Skeleton className="h-[26px] w-32 rounded-full" />
              <Skeleton className="h-[26px] w-44 rounded-full" />
              <Skeleton className="h-[26px] w-28 rounded-full" />
            </div>
          </div>
          <Skeleton className="mt-1 h-12 w-full rounded-[8px]" />
        </div>
      ) : (
        <>
          {!record.identity_hiding && (
            <div>
              <Label
                htmlFor="citizen-editable-summary"
                className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]"
              >
                {t.summaryLabel}
              </Label>
              <Textarea
                id="citizen-editable-summary"
                value={editableSummary}
                onChange={(e) => onSummaryChange(e.target.value)}
                rows={3}
                className="resize-none rounded-[8px] border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-sm font-normal text-[var(--ink-primary)] civic-focus"
              />
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-[var(--ink-secondary)]">
              {t.policySummaryLabel}
            </span>
            <div className="flex min-w-0 flex-wrap gap-2">
              <span className="civic-mono inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--ink-primary)]">
                {manualCategory ||
                  (record.category_id
                    ? `${record.category_id} · ${displayCategory ?? record.subcategory ?? record.category}`
                    : record.workflow_stage)}
              </span>
              <span className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--ink-primary)]">
                {effectiveDeptDisplay}
              </span>
              {(record.normalized_taluka || record.normalized_locality) && (
                <span className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--ink-secondary)]">
                  {[record.normalized_taluka, record.normalized_locality]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              )}
            </div>
          </div>

          {record.missing_fields.length > 0 && (
            <div>
              <Label
                htmlFor="citizen-quick-question"
                className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]"
              >
                {t.quickQuestionLabel}: {record.missing_fields[0]}
              </Label>
              <input
                id="citizen-quick-question"
                type="text"
                value={quickAnswer}
                onChange={(e) => onQuickAnswerChange(e.target.value)}
                placeholder={t.quickQuestionPlaceholder}
                className="min-h-11 w-full rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-secondary)] civic-focus"
              />
            </div>
          )}

          <div className="flex flex-col gap-2 pt-1">
            <motion.div whileTap={{ scale: 0.98 }}>
              <Button
                type="button"
                onClick={onConfirmFinalize}
                disabled={savingPatch}
                className="min-h-12 w-full rounded-[8px] bg-[var(--ink-primary)] px-4 text-sm font-semibold text-[var(--bg-canvas)] whitespace-nowrap hover:bg-[oklch(0.26_0.04_258)] civic-navy-shadow civic-focus"
              >
                {savingPatch ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {t.updatingBtn}
                  </>
                ) : (
                  t.confirmFinalizeBtn
                )}
              </Button>
            </motion.div>

            <button
              type="button"
              onClick={onBackToStep1}
              disabled={savingPatch}
              className="min-h-11 self-start px-2 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] civic-focus"
            >
              {t.backEditBtn}
            </button>
          </div>
        </>
      )}
    </motion.div>
  );
}
