"use client";

import { useMemo, useState } from "react";
import { AnimatePresence } from "motion/react";
import { CitizenStep1Describe } from "@/components/citizen/step1-describe";
import { CitizenStep2QuickCheck } from "@/components/citizen/step2-quick-check";
import { CitizenStep3Receipt } from "@/components/citizen/step3-receipt";
import { CitizenTrackBar } from "@/components/citizen/track-bar";
import type { CitizenRecordState, CitizenStep } from "@/components/citizen/types";
import { useVoiceRecorder } from "@/components/citizen/use-voice-recorder";
import type { DemoPreset } from "@/lib/constants/demo-presets";
import type { OfficialStatus, WorkflowStage } from "@/lib/constants/enums";
import { TALUKA_LOCALITIES, type NandedTaluka } from "@/lib/constants/nanded";
import { UI_LABELS, type UiLang } from "@/lib/i18n/ui-labels";
import { cn } from "@/lib/utils";

export interface CitizenFlowProps {
  lang: UiLang;
  initialPreset?: DemoPreset | null;
}

export function CitizenFlow({ lang, initialPreset = null }: CitizenFlowProps) {
  const t = UI_LABELS[lang];

  const [step, setStep] = useState<CitizenStep>(1);
  const [complaintText, setComplaintText] = useState(
    () => initialPreset?.complaintText ?? ""
  );
  const [selectedTaluka, setSelectedTaluka] = useState(
    () => initialPreset?.taluka ?? ""
  );
  const [selectedLocality, setSelectedLocality] = useState(
    () => initialPreset?.locality ?? ""
  );

  const [submitting, setSubmitting] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [savingPatch, setSavingPatch] = useState(false);
  const [step1Error, setStep1Error] = useState<string | null>(null);
  const [shakeTrigger, setShakeTrigger] = useState(0);

  const [record, setRecord] = useState<CitizenRecordState | null>(null);
  const [editableSummary, setEditableSummary] = useState("");
  const [initialSummary, setInitialSummary] = useState("");
  const [quickAnswer, setQuickAnswer] = useState("");

  const [trackInput, setTrackInput] = useState("");
  const [tracking, setTracking] = useState(false);
  const [trackError, setTrackError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  const voice = useVoiceRecorder({
    lang,
    errMicDenied: t.errMicDenied,
    onTranscript: (transcript) => {
      setComplaintText((prev) =>
        prev.trim().length > 0 ? `${prev.trim()} ${transcript}` : transcript
      );
      setStep1Error(null);
    },
  });

  const availableLocalities = useMemo(() => {
    if (selectedTaluka && selectedTaluka in TALUKA_LOCALITIES) {
      return [...TALUKA_LOCALITIES[selectedTaluka as NandedTaluka]];
    }
    return Object.values(TALUKA_LOCALITIES).flat();
  }, [selectedTaluka]);

  function applySamplePreset(preset: DemoPreset) {
    setComplaintText(preset.complaintText);
    setSelectedTaluka(preset.taluka);
    setSelectedLocality(preset.locality);
    setStep1Error(null);
    voice.clearVoiceError();
  }

  async function handleSaveAndAnalyze(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = complaintText.trim();
    if (trimmed.length < 5) {
      setStep1Error(t.errTooShort);
      setShakeTrigger((prev) => prev + 1);
      return;
    }

    setStep1Error(null);
    setSubmitting(true);

    try {
      const createRes = await fetch("/api/v1/grievances", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          complaint_text: trimmed,
          language: lang === "mr" ? "mr-IN" : lang === "hi" ? "hi-IN" : "en-IN",
          broad_location_taluka: selectedTaluka || null,
          broad_location_locality: selectedLocality || null,
        }),
      });
      const created = (await createRes.json()) as {
        grievance_id?: string;
        status?: OfficialStatus;
        workflow_stage?: WorkflowStage;
        normalized_taluka?: string | null;
        normalized_locality?: string | null;
        error?: string;
      };

      if (!createRes.ok || !created.grievance_id) {
        throw new Error(created.error || "Could not save grievance.");
      }

      const persistedId = created.grievance_id;
      setRecord({
        grievance_id: persistedId,
        status: created.status ?? "Submitted",
        workflow_stage: created.workflow_stage ?? "ANALYSIS_PENDING",
        category_id: null,
        category: null,
        subcategory: null,
        department_id: null,
        department_name: null,
        normalized_taluka: created.normalized_taluka ?? null,
        normalized_locality: created.normalized_locality ?? null,
        sla_days: null,
        sensitive: false,
        identity_hiding: false,
        language: null,
        summary_en: null,
        citizen_ack: null,
        missing_fields: [],
      });
      setEditableSummary("");
      setInitialSummary("");
      setQuickAnswer("");
      setStep(2);
      setSubmitting(false);
      setAnalyzing(true);

      const analyzeRes = await fetch(
        `/api/v1/grievances/${encodeURIComponent(persistedId)}/analyze`,
        { method: "POST" }
      );
      const analyzed = (await analyzeRes.json()) as CitizenRecordState & {
        error?: string;
      };

      if (analyzeRes.ok && analyzed.grievance_id) {
        setRecord(analyzed);
        const summary = analyzed.summary_en || trimmed;
        setEditableSummary(summary);
        setInitialSummary(summary);
      }
    } catch (err) {
      setStep1Error(err instanceof Error ? err.message : "Submission failed.");
      setShakeTrigger((prev) => prev + 1);
    } finally {
      setSubmitting(false);
      setAnalyzing(false);
    }
  }

  async function handleConfirmFinalize() {
    if (!record) return;
    const summaryChanged =
      editableSummary.trim().length >= 3 &&
      editableSummary.trim() !== initialSummary.trim();
    const hasExtra = quickAnswer.trim().length > 0;

    if (summaryChanged || hasExtra) {
      setSavingPatch(true);
      try {
        await fetch(
          `/api/v1/grievances/${encodeURIComponent(record.grievance_id)}`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              ...(summaryChanged ? { summary_en: editableSummary.trim() } : {}),
              ...(hasExtra ? { additional_details: quickAnswer.trim() } : {}),
            }),
          }
        );
        if (summaryChanged) {
          setRecord((prev) =>
            prev ? { ...prev, summary_en: editableSummary.trim() } : prev
          );
        }
      } finally {
        setSavingPatch(false);
      }
    }

    setStep(3);
  }

  async function handleTrackLookup(e: React.FormEvent) {
    e.preventDefault();
    const raw = trackInput.trim();
    if (!raw) return;
    setTrackError(null);
    setTracking(true);
    try {
      const res = await fetch(`/api/v1/grievances/${encodeURIComponent(raw)}`);
      const data = (await res.json()) as CitizenRecordState & { error?: string };
      if (!res.ok || !data.grievance_id) {
        throw new Error(data.error || t.errTrackNotFound);
      }
      setRecord(data);
      setStep(3);
    } catch (err) {
      setTrackError(err instanceof Error ? err.message : t.errTrackNotFound);
      setShakeTrigger((prev) => prev + 1);
    } finally {
      setTracking(false);
    }
  }

  async function handleCopyId() {
    if (!record) return;
    try {
      await navigator.clipboard.writeText(record.grievance_id);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // Clipboard fallback ignored silently
    }
  }

  function resetToNewGrievance() {
    setStep(1);
    setComplaintText("");
    setSelectedTaluka("");
    setSelectedLocality("");
    setRecord(null);
    setEditableSummary("");
    setQuickAnswer("");
    setStep1Error(null);
    setTrackError(null);
    voice.clearVoiceError();
  }

  const stepperItems: Array<{ num: CitizenStep; label: string }> = [
    { num: 1, label: t.step1Label },
    { num: 2, label: t.step2Label },
    { num: 3, label: t.step3Label },
  ];

  const statusSteps = useMemo(() => {
    if (!record) return [];
    const isResolved =
      record.status === "Resolved" || record.status === "Closed";
    const isInProgress = record.status === "In Progress" || isResolved;
    const isAssigned =
      record.workflow_stage === "AUTO_ASSIGNED" ||
      record.workflow_stage === "HUMAN_ASSIGNED" ||
      isInProgress;

    return [
      { key: "submitted", label: t.statusSubmitted, done: true },
      { key: "assigned", label: t.statusAssigned, done: isAssigned },
      { key: "progress", label: t.statusInProgress, done: isInProgress },
      { key: "resolved", label: t.statusResolved, done: isResolved },
    ];
  }, [record, t]);

  const effectiveDeptDisplay =
    record?.department_name && record?.department_id
      ? `${record.department_name} (${record.department_id})`
      : record?.recommended_department_name && record?.recommended_department_id
        ? `${record.recommended_department_name} (${record.recommended_department_id}) · Pending Review`
        : "District Coordination Triage";

  return (
    <section
      aria-label="Citizen Grievance Intake"
      className="mx-auto flex w-full max-w-md flex-col gap-4 pb-8"
    >
      {/* In-place 3-Step Stepper */}
      <nav
        aria-label="Grievance submission progress"
        className="grid grid-cols-3 gap-2 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 civic-card-shadow"
      >
        {stepperItems.map((item) => {
          const active = step === item.num;
          const completed = step > item.num;
          return (
            <div
              key={item.num}
              className={cn(
                "flex min-h-10 min-w-0 items-center justify-center rounded-[10px] px-1.5 text-center text-[11px] font-medium leading-tight transition-colors min-[380px]:text-xs",
                active && "bg-[var(--ink-primary)] text-[var(--bg-canvas)]",
                completed &&
                  "bg-[oklch(0.94_0.04_152)] text-[oklch(0.32_0.12_152)]",
                !active && !completed && "text-[var(--ink-secondary)]"
              )}
            >
              <span className="truncate">{item.label}</span>
            </div>
          );
        })}
      </nav>

      {/* Main Step Card */}
      <div className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 civic-card-shadow sm:p-5">
        <AnimatePresence mode="wait">
          {step === 1 && (
            <CitizenStep1Describe
              t={t}
              complaintText={complaintText}
              onComplaintChange={(text) => {
                setComplaintText(text);
                if (step1Error) setStep1Error(null);
              }}
              selectedTaluka={selectedTaluka}
              onTalukaChange={(taluka) => {
                setSelectedTaluka(taluka);
                setSelectedLocality("");
              }}
              selectedLocality={selectedLocality}
              onLocalityChange={setSelectedLocality}
              availableLocalities={availableLocalities}
              recording={voice.recording}
              transcribing={voice.transcribing}
              recordSeconds={voice.recordSeconds}
              voiceError={voice.voiceError}
              step1Error={step1Error}
              shakeTrigger={shakeTrigger}
              submitting={submitting}
              onToggleVoice={voice.toggleVoiceRecording}
              onApplyPreset={applySamplePreset}
              onSubmit={handleSaveAndAnalyze}
            />
          )}

          {step === 2 && record && (
            <CitizenStep2QuickCheck
              t={t}
              record={record}
              analyzing={analyzing}
              editableSummary={editableSummary}
              onSummaryChange={setEditableSummary}
              quickAnswer={quickAnswer}
              onQuickAnswerChange={setQuickAnswer}
              effectiveDeptDisplay={effectiveDeptDisplay}
              savingPatch={savingPatch}
              onConfirmFinalize={handleConfirmFinalize}
              onBackToStep1={() => setStep(1)}
            />
          )}

          {step === 3 && record && (
            <CitizenStep3Receipt
              t={t}
              record={record}
              copiedId={copiedId}
              statusSteps={statusSteps}
              effectiveDeptDisplay={effectiveDeptDisplay}
              onCopyId={handleCopyId}
              onResetNew={resetToNewGrievance}
            />
          )}
        </AnimatePresence>
      </div>

      {/* Pinned Track Existing Complaint Bar (F14) */}
      <CitizenTrackBar
        t={t}
        trackInput={trackInput}
        onTrackInputChange={(val) => {
          setTrackInput(val);
          if (trackError) setTrackError(null);
        }}
        tracking={tracking}
        trackError={trackError}
        onSubmit={handleTrackLookup}
      />
    </section>
  );
}
