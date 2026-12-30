"use client";

import { motion } from "motion/react";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AUTO_VALUE } from "@/components/citizen/types";
import { DEMO_PRESETS, type DemoPreset } from "@/lib/constants/demo-presets";
import { CIVIC_SPRING } from "@/lib/constants/motion";
import { NANDED_TALUKAS } from "@/lib/constants/nanded";
import type { UiLabels } from "@/lib/i18n/ui-labels";

interface CitizenStep1DescribeProps {
  label: string;
  placeholder: string;
  complaintText: string;
  onComplaintChange: (text: string) => void;
  step1Error: string | null;
  shakeTrigger: number;
  onSubmit: (e: React.FormEvent) => void;
}

export function CitizenStep1Describe({
  label,
  placeholder,
  complaintText,
  onComplaintChange,
  step1Error,
  shakeTrigger,
  onSubmit,
}: CitizenStep1DescribeProps) {
  return (
    <motion.form
      key="citizen-step-1"
      id="citizen-step-1"
      onSubmit={onSubmit}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={CIVIC_SPRING}
      className="flex flex-col gap-2"
    >
      <motion.div
        key={`shake-${shakeTrigger}`}
        animate={step1Error ? { x: [0, -4, 4, -3, 3, 0] } : { x: 0 }}
        transition={{ duration: 0.24 }}
      >
        <label htmlFor="citizen-complaint-text" className="block font-semibold">{label}</label>
        <textarea
          id="citizen-complaint-text"
          name="complaint_text"
          value={complaintText}
          onChange={(e) => onComplaintChange(e.target.value)}
          placeholder={placeholder}
          maxLength={5000}
          className="w-full"
        />
      </motion.div>
      {step1Error&&<p role="alert" className="text-xs font-medium text-[var(--status-danger)]">{step1Error}</p>}
    </motion.form>
  );
}

interface CitizenStep1PlaceProps {
  t: UiLabels;
  selectedTaluka: string;
  onTalukaChange: (taluka: string) => void;
  selectedLocality: string;
  onLocalityChange: (locality: string) => void;
  availableLocalities: string[];
  onApplyPreset: (preset: DemoPreset) => void;
}

export function CitizenStep1Place({
  t,
  selectedTaluka,
  onTalukaChange,
  selectedLocality,
  onLocalityChange,
  availableLocalities,
  onApplyPreset,
}: CitizenStep1PlaceProps) {
  return (
    <>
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
    </>
  );
}
