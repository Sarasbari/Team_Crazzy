"use client";

import { AnimatePresence, motion } from "motion/react";
import { Check, CheckCircle2, Copy, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CitizenRecordState, CitizenStatusStep } from "@/components/citizen/types";
import { CIVIC_SPRING } from "@/lib/constants/motion";
import type { UiLabels } from "@/lib/i18n/ui-labels";
import { cn } from "@/lib/utils";

interface CitizenStep3ReceiptProps {
  t: UiLabels;
  record: CitizenRecordState;
  copiedId: boolean;
  statusSteps: CitizenStatusStep[];
  effectiveDeptDisplay: string;
  onCopyId: () => void;
  onResetNew: () => void;
}

export function CitizenStep3Receipt({
  t,
  record,
  copiedId,
  statusSteps,
  effectiveDeptDisplay,
  onCopyId,
  onResetNew,
}: CitizenStep3ReceiptProps) {
  return (
    <motion.div
      key="citizen-step-3"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={CIVIC_SPRING}
      className="flex flex-col gap-4"
    >
      {/* Receipt Header + Copyable GRV ID */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[oklch(0.38_0.13_152)]">
            <CheckCircle2 className="h-4 w-4" />
            <span role="status">
              {record.public_tracking
                ? statusSteps.filter((step) => step.done).at(-1)?.label
                : t.receiptTitle}
            </span>
          </div>
          <div className="civic-mono mt-1 text-2xl font-bold tracking-tight text-[var(--ink-primary)]">
            {record.grievance_id}
          </div>
        </div>

        <div className="relative">
          {copiedId && (
            <motion.span
              aria-hidden="true"
              initial={{ scale: 0.85, opacity: 0.7 }}
              animate={{ scale: 1.35, opacity: 0 }}
              transition={{ duration: 0.45 }}
              className="pointer-events-none absolute inset-0 rounded-[8px] border-2 border-[var(--status-ok)]"
            />
          )}
          <Button
            type="button"
            variant="outline"
            onClick={onCopyId}
            aria-label={copiedId ? t.copiedLabel : t.copyIdLabel}
            className="min-h-11 min-w-11 gap-1.5 rounded-[8px] border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 text-xs font-medium whitespace-nowrap civic-focus"
          >
            <AnimatePresence mode="wait">
              {copiedId ? (
                <motion.span
                  key="copied"
                  initial={{ opacity: 0, filter: "blur(3px)" }}
                  animate={{ opacity: 1, filter: "blur(0px)" }}
                  exit={{ opacity: 0, filter: "blur(3px)" }}
                  transition={{ duration: 0.16 }}
                  className="inline-flex items-center gap-1 text-[oklch(0.38_0.13_152)]"
                >
                  <Check className="h-4 w-4" />
                  {t.copiedLabel}
                </motion.span>
              ) : (
                <motion.span
                  key="copy"
                  initial={{ opacity: 0, filter: "blur(3px)" }}
                  animate={{ opacity: 1, filter: "blur(0px)" }}
                  exit={{ opacity: 0, filter: "blur(3px)" }}
                  transition={{ duration: 0.16 }}
                  className="inline-flex items-center gap-1"
                >
                  <Copy className="h-4 w-4" />
                  {t.copyIdLabel}
                </motion.span>
              )}
            </AnimatePresence>
          </Button>
        </div>
      </div>

      {record.data_origin && <span className="civic-mono text-xs">{record.data_origin}</span>}
      {/* 4-Step Status Bar mapped strictly to real DB status & workflow_stage */}
      <div className="grid grid-cols-4 gap-1.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2">
        {statusSteps.map((s) => (
          <div key={s.key} className="flex flex-col items-center gap-1">
            <span
              className={cn(
                "h-2 w-full rounded-full transition-colors",
                s.done ? "bg-[var(--status-ok)]" : "bg-[oklch(0.86_0.01_255)]"
              )}
            />
            <span
              className={cn(
                "text-center text-[11px] font-medium leading-tight",
                s.done ? "text-[var(--ink-primary)]" : "text-[var(--ink-secondary)]"
              )}
            >
              {s.label}
            </span>
          </div>
        ))}
      </div>

      {/* Meta Rows */}
      <dl className="grid grid-cols-1 gap-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3 text-xs">
        {!record.public_tracking && (
          <div className="flex items-center justify-between gap-2">
            <dt className="font-medium text-[var(--ink-secondary)]">{t.deptLabel}</dt>
            <dd className="text-right font-medium text-[var(--ink-primary)]">
              {effectiveDeptDisplay}
            </dd>
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          <dt className="font-medium text-[var(--ink-secondary)]">{t.slaLabel}</dt>
          <dd className="civic-mono font-medium text-[var(--ink-primary)]">
            {record.sla_days !== null
              ? `${record.sla_days} ${t.daysUnit}`
              : t.pendingReviewSla}
          </dd>
        </div>
      </dl>

      {record.identity_hiding && !record.public_tracking && (
        <div className="flex items-start gap-2 rounded-[10px] border border-[oklch(0.82_0.09_25)] bg-[oklch(0.96_0.03_25)] p-3 text-xs font-medium text-[oklch(0.40_0.16_25)]">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t.protectedBanner}</span>
        </div>
      )}

      {record.citizen_ack && (
        <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-secondary)]">
            {t.ackTitle}
          </p>
          <p className="civic-quote mt-1 text-sm leading-relaxed text-[var(--ink-primary)]">
            {record.citizen_ack}
          </p>
        </div>
      )}

      <Button
        type="button"
        variant="outline"
        onClick={onResetNew}
        className="min-h-11 w-full rounded-[8px] border-[var(--border-subtle)] text-sm font-medium text-[var(--ink-primary)] whitespace-nowrap hover:bg-[var(--bg-subtle)] civic-focus"
      >
        {t.submitAnotherBtn}
      </Button>
    </motion.div>
  );
}
