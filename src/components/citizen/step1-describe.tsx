"use client";

import { motion } from "motion/react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { AUTO_VALUE } from "@/components/citizen/types";
import { DEMO_PRESETS, type DemoPreset } from "@/lib/constants/demo-presets";
import { CIVIC_SPRING } from "@/lib/constants/motion";
import { NANDED_TALUKAS } from "@/lib/constants/nanded";
import type { UiLabels } from "@/lib/i18n/ui-labels";

interface CitizenStep1DescribeProps {
  t: UiLabels;
  complaintText: string;
  onComplaintChange: (text: string) => void;
  selectedTaluka: string;
  onTalukaChange: (taluka: string) => void;
  selectedLocality: string;
  onLocalityChange: (locality: string) => void;
  availableLocalities: string[];
  recording: boolean;
  transcribing: boolean;
  step1Error: string | null;
  shakeTrigger: number;
  submitting: boolean;
  onApplyPreset: (preset: DemoPreset) => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function CitizenStep1Describe({
  t,
  complaintText,
  onComplaintChange,
  selectedTaluka,
  onTalukaChange,
  selectedLocality,
  onLocalityChange,
  availableLocalities,
  recording,
  transcribing,
  step1Error,
  shakeTrigger,
  submitting,
  onApplyPreset,
  onSubmit,
}: CitizenStep1DescribeProps) {
  return (
    <motion.form
      key="citizen-step-1"
      onSubmit={onSubmit}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={CIVIC_SPRING}
      className="flex flex-col gap-4"
    >
      <motion.div
        key={`shake-${shakeTrigger}`}
        animate={step1Error ? { x: [0, -4, 4, -3, 3, 0] } : { x: 0 }}
        transition={{ duration: 0.24 }}
        className="flex items-start gap-2.5"
      >
        <div className="min-w-0 flex-1">
          <Label htmlFor="citizen-complaint-text" className="sr-only">
            {t.describeTitle}
          </Label>
          <Textarea
            id="citizen-complaint-text"
            name="complaint_text"
            value={complaintText}
            onChange={(e) => onComplaintChange(e.target.value)}
            placeholder={t.complaintPlaceholder}
            rows={4}
            className="min-h-[120px] resize-none rounded-[8px] border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-sm font-normal text-[var(--ink-primary)] placeholder:text-[var(--ink-secondary)] civic-focus"
          />
        </div>

      </motion.div>
      {step1Error&&<p role="alert" className="text-xs font-medium text-[var(--status-danger)]">{step1Error}</p>}
      {/* Location Row: Taluka -> Locality */}
      <div className="grid grid-cols-1 gap-2.5 min-[360px]:grid-cols-2">
        <div className="min-w-0">
          <Label
            htmlFor="citizen-taluka"
            className="mb-1 block text-xs font-medium text-[var(--ink-secondary)]"
          >
            {t.talukaLabel}
          </Label>
          <Select
            name="taluka"
            value={selectedTaluka || AUTO_VALUE}
            onValueChange={(val) =>
              onTalukaChange(val === AUTO_VALUE ? "" : val)
            }
          >
            <SelectTrigger
              id="citizen-taluka"
              className="min-h-11 w-full rounded-[8px] border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-sm font-normal civic-focus"
            >
              <SelectValue placeholder={t.autoDetectOption} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={AUTO_VALUE}>{t.autoDetectOption}</SelectItem>
              {NANDED_TALUKAS.map((taluka) => (
                <SelectItem key={taluka} value={taluka}>
                  {taluka}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="min-w-0">
          <Label
            htmlFor="citizen-locality"
            className="mb-1 block text-xs font-medium text-[var(--ink-secondary)]"
          >
            {t.localityLabel}
          </Label>
          <Select
            name="locality"
            value={selectedLocality || AUTO_VALUE}
            onValueChange={(val) =>
              onLocalityChange(val === AUTO_VALUE ? "" : val)
            }
          >
            <SelectTrigger
              id="citizen-locality"
              className="min-h-11 w-full rounded-[8px] border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-sm font-normal civic-focus"
            >
              <SelectValue placeholder={t.autoDetectOption} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={AUTO_VALUE}>{t.autoDetectOption}</SelectItem>
              {availableLocalities.map((loc) => (
                <SelectItem key={loc} value={loc}>
                  {loc}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <details className="pc-options"><summary>{t.trySampleLabel}</summary>
        <div className="flex min-w-0 flex-wrap gap-2">
          {DEMO_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onApplyPreset(preset)}
              className="inline-flex min-h-11 items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--ink-primary)] whitespace-nowrap transition-colors hover:bg-[var(--accent)] civic-focus"
            >
              {preset.chipLabel}
            </button>
          ))}
        </div>
      </details>

      {/* Primary Navy CTA */}
      <motion.div whileTap={{ scale: 0.98 }}>
        <Button
          type="submit"
          disabled={submitting || recording || transcribing}
          className="min-h-12 w-full rounded-[8px] bg-[var(--ink-primary)] px-4 text-sm font-semibold text-[var(--bg-canvas)] whitespace-nowrap hover:bg-[oklch(0.26_0.04_258)] civic-navy-shadow civic-focus"
        >
          {submitting ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              {t.savingBtn}
            </>
          ) : (
            t.saveCheckBtn
          )}
        </Button>
      </motion.div>
    </motion.form>
  );
}
