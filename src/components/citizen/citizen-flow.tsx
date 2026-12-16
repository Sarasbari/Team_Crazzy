"use client";

import { useMemo, useState, useRef } from "react";
import { Welcome } from "@/components/paper/welcome";
import { PaperSkeleton } from "@/components/paper/skeleton";
import { AnimatePresence } from "motion/react";
import { CitizenStep1Describe } from "@/components/citizen/step1-describe";
import { CitizenStep2QuickCheck } from "@/components/citizen/step2-quick-check";
import { CitizenStep3Receipt } from "@/components/citizen/step3-receipt";
import { CitizenTrackBar } from "@/components/citizen/track-bar";
import type { CitizenRecordState, CitizenStep } from "@/components/citizen/types";
import { useVoiceRecorder } from "@/components/citizen/use-voice-recorder";
import { demoFailures, type DemoPreset } from "@/lib/constants/demo-presets";
import type { OfficialStatus, WorkflowStage } from "@/lib/constants/enums";
import { suggestPlace, TALUKA_LOCALITIES, type NandedTaluka } from "@/lib/constants/nanded";
import { UI_LABELS, type UiLang } from "@/lib/i18n/ui-labels";
import { cn } from "@/lib/utils";

export interface CitizenFlowProps {
  lang: UiLang;
  initialPreset?: DemoPreset | null;
}

export function CitizenFlow({ lang, initialPreset = null }: CitizenFlowProps) {
  const t = UI_LABELS[lang];
  const [welcome, setWelcome] = useState(!initialPreset);
  const [lookup, setLookup] = useState(false);
  const submission = useRef<{ body: string; key: string; token: string } | null>(null);

  const [simulation, setSimulation] = useState(initialPreset?.simulation);
  const [saveWarning, setSaveWarning] = useState("");
  const pendingMessage = {
    en: "Saved for officer review. Keep this ID. You do not need to submit again.",
    hi: "शिकायत सुरक्षित है। अधिकारी समीक्षा करेंगे। आईडी संभाल कर रखें।",
    mr: "तक्रार सुरक्षित आहे. अधिकारी तपासणी करतील. हा क्रमांक जपून ठेवा.",
  }[lang];
  const [step, setStep] = useState<CitizenStep>(1);
  const [complaintText, setComplaintText] = useState(() => initialPreset?.complaintText ?? "");
  const [selectedTaluka, setSelectedTaluka] = useState(() => initialPreset?.taluka ?? "");
  const [selectedLocality, setSelectedLocality] = useState(() => initialPreset?.locality ?? "");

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

  const [place, setPlace] = useState<ReturnType<typeof suggestPlace>>(null);
  const voice = useVoiceRecorder({
    lang,
    errMicDenied: t.errMicDenied,
    onTranscript: (transcript) => {
      setPlace(suggestPlace(transcript));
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
    setPlace(null);
    setSimulation(undefined);
    voice.cancelRecording();
    setComplaintText(preset.complaintText);
    setSelectedTaluka(preset.taluka);
    setSelectedLocality(preset.locality);
    setStep1Error(null);
    voice.clearVoiceError();
  }

  async function handleSaveAndAnalyze(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || tracking) return;
    setSaveWarning("");
    const trimmed = complaintText.trim();
    if (trimmed.length < 5) {
      setStep1Error(t.errTooShort);
      setShakeTrigger((prev) => prev + 1);
      return;
    }

    setStep1Error(null);
    setSubmitting(true);

    try {
      const body = JSON.stringify({
        complaint_text: trimmed,
        language: lang === "mr" ? "mr-IN" : lang === "hi" ? "hi-IN" : "en-IN",
        broad_location_taluka: selectedTaluka || null,
        broad_location_locality: selectedLocality || null,
      });
      // Returning to Step 1 edits the same saved case.
      const editing = record && submission.current;
      if (!editing && submission.current?.body !== body) {
        const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) =>
          x.toString(16).padStart(2, "0")
        ).join("");
        submission.current = { body, key: crypto.randomUUID(), token };
      }
      const { key, token } = submission.current!;
      const createRes = await fetch(
        editing ? "/api/v1/grievances/" + record!.grievance_id : "/api/v1/grievances",
        {
          method: editing ? "PATCH" : "POST",
          headers: {
            "content-type": "application/json",
            "Idempotency-Key": key,
            "x-receipt-token": token,
          },
          body,
        }
      );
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
        data_origin: "LIVE",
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
        identity_hiding: true,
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

      try {
        const analyzeRes = await fetch(
          `/api/v1/grievances/${encodeURIComponent(persistedId)}/analyze`,
          {
            method: "POST",
            headers: {
              "x-receipt-token": token,
              ...(simulation ? { "x-demo-failure": simulation } : {}),
            },
          }
        );
        const analyzed = (await analyzeRes.json()) as CitizenRecordState & {
          error?: string;
        };

        if (analyzeRes.ok && analyzed.grievance_id) {
          setRecord({ ...analyzed, data_origin: "LIVE" });
          if (analyzed.workflow_stage === "FAILED_ANALYSIS") setSaveWarning(pendingMessage);
          const summary = analyzed.identity_hiding ? "" : analyzed.summary_en || trimmed;
          setEditableSummary(summary);
          setInitialSummary(summary);
        } else setSaveWarning(pendingMessage);
      } catch {
        setSaveWarning(pendingMessage);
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
    if (
      !record.identity_hiding &&
      editableSummary.trim() !== initialSummary.trim() &&
      editableSummary.trim().length < 3
    ) {
      setSaveWarning("Please enter at least three characters.");
      return;
    }
    const summaryChanged =
      editableSummary.trim().length >= 3 && editableSummary.trim() !== initialSummary.trim();
    const hasExtra = quickAnswer.trim().length > 0;

    if (summaryChanged || hasExtra) {
      setSavingPatch(true);
      try {
        const patch = await fetch(`/api/v1/grievances/${encodeURIComponent(record.grievance_id)}`, {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            "x-receipt-token": submission.current?.token ?? "",
          },
          body: JSON.stringify({
            ...(summaryChanged ? { summary_en: editableSummary.trim() } : {}),
            ...(hasExtra
              ? {
                  complaint_text:
                    complaintText.trim() + "\n[Citizen clarification] " + quickAnswer.trim(),
                }
              : {}),
          }),
        });
        if (!patch.ok) throw new Error();
        setSaveWarning("");
        if (hasExtra) {
          setComplaintText(
            complaintText.trim() + "\n[Citizen clarification] " + quickAnswer.trim()
          );
          setQuickAnswer("");
          const headers = { "x-receipt-token": submission.current?.token ?? "" };
          const url = "/api/v1/grievances/" + encodeURIComponent(record.grievance_id);
          setRecord((prev) =>
            prev
              ? {
                  ...prev,
                  workflow_stage: "ANALYSIS_PENDING",
                  category_id: null,
                  department_id: null,
                  department_name: null,
                  citizen_ack: null,
                  summary_en: null,
                  identity_hiding: true,
                }
              : prev
          );
          try {
            const response = await fetch(url + "/analyze", { method: "POST", headers });
            const refreshed = await fetch(url, { headers, cache: "no-store" });
            if (!refreshed.ok) throw new Error();
            const latest = await refreshed.json();
            setRecord(latest);
            if (!response.ok || latest.workflow_stage === "FAILED_ANALYSIS")
              setSaveWarning(pendingMessage);
          } catch {
            setSaveWarning(pendingMessage);
          }
        } else if (summaryChanged) setRecord({ ...record, summary_en: editableSummary.trim() });
      } catch {
        setSaveWarning(
          {
            en: "Your changes could not be confirmed. Check the details and retry.",
            hi: "बदलाव की पुष्टि नहीं हुई। फिर प्रयास करें।",
            mr: "बदलांची पुष्टी झाली नाही. पुन्हा प्रयत्न करा.",
          }[lang]
        );
        return;
      } finally {
        setSavingPatch(false);
      }
    }

    setStep(3);
  }

  async function handleTrackLookup(e: React.FormEvent) {
    e.preventDefault();
    const raw = trackInput.trim();
    if (!raw || submitting || analyzing || savingPatch) return;
    setTrackError(null);
    voice.cancelRecording();
    setTracking(true);
    try {
      const res = await fetch(`/api/v1/grievances/${encodeURIComponent(raw)}`);
      const data = (await res.json()) as CitizenRecordState & { error?: string };
      if (!res.ok || !data.grievance_id) {
        throw new Error(data.error || t.errTrackNotFound);
      }
      setRecord(data);
      setLookup(true);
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
    setLookup(false);
    setTrackInput("");
    setWelcome(true);
    setStep(1);
    submission.current = null;
    setPlace(null);
    setSimulation(undefined);
    setSaveWarning("");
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
    const isResolved = record.status === "Resolved" || record.status === "Closed";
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

  const effectiveDeptDisplay = record?.public_tracking
    ? "—"
    : record?.department_name && record?.department_id
      ? `${record.department_name} (${record.department_id})`
      : record?.recommended_department_name && record?.recommended_department_id
        ? `${record.recommended_department_name} (${record.recommended_department_id}) · Pending Review`
        : "District Coordination Triage";

  if (welcome)
    return (
      <Welcome
        lang={lang}
        labels={stepperItems.map((item) => item.label)}
        intro={t.describeSubtitle}
        district={t.districtDemo}
        start={(choice) => {
          setWelcome(false);
          setLookup(choice === "track");
          if (choice === "voice") void voice.toggleVoiceRecording();
          else
            requestAnimationFrame(() =>
              document
                .getElementById(choice === "edit" ? "citizen-complaint-text" : "citizen-track-id")
                ?.focus({ preventScroll: true })
            );
        }}
      />
    );

  const speaking = voice.recording || voice.transcribing;
  const art = lookup
    ? "track"
    : step === 3
      ? "receipt"
      : step === 2
        ? "check"
        : speaking
          ? "voice"
          : "edit";
  const title = lookup
    ? t.trackLabel
    : step === 3
      ? t.receiptTitle
      : step === 2
        ? t.step2Label
        : speaking
          ? voice.recording
            ? t.micListening
            : t.micTranscribing
          : t.describeTitle;
  return (
    <section aria-label="Citizen Grievance Intake" className="pc-flow">
      <div className="pc-flow-intro">
        <button
          className="pc-home"
          disabled={submitting || savingPatch || analyzing || tracking}
          onClick={() => {
            voice.cancelRecording();
            if (step === 3) resetToNewGrievance();
            else {
              setStep(1);
              setWelcome(true);
              setLookup(false);
            }
          }}
        >
          ← {{ en: "Home", hi: "मुख्य पृष्ठ", mr: "मुख्यपृष्ठ" }[lang]}
        </button>
        <h1>{title}</h1>
        {voice.recording && (
          <button type="button" className="pc-stop" onClick={voice.toggleVoiceRecording}>
            {{ en: "Stop recording", hi: "रिकॉर्डिंग रोकें", mr: "रेकॉर्डिंग थांबवा" }[lang]}
          </button>
        )}
        <div
          key={art}
          className={"pc-object pc-" + art}
          aria-hidden="true"
          style={{ backgroundImage: "url(/paper/" + art + ".webp)" }}
        />
      </div>
      <div className="pc-form-stack">
        {(!lookup || step === 3) && (
          <>
            {place && step === 1 && (
              <div
                className="rounded-xl border bg-[var(--bg-surface)] px-3 py-2 text-sm"
                aria-live="polite"
              >
                <p>
                  {
                    {
                      en: "Is this the right place?",
                      hi: "क्या स्थान सही है?",
                      mr: "हे ठिकाण बरोबर आहे का?",
                    }[lang]
                  }
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    className="civic-focus min-h-11 rounded-lg bg-[var(--ink-primary)] px-3 text-white"
                    onClick={() => {
                      setSelectedLocality(place.locality);
                      setSelectedTaluka(place.taluka);
                      setPlace(null);
                    }}
                  >
                    ✓ {place.locality} · {place.taluka}
                  </button>
                  <button
                    className="min-h-11 min-w-11 civic-focus underline"
                    onClick={() => setPlace(null)}
                  >
                    {{ en: "Choose below", hi: "नीचे चुनें", mr: "खाली निवडा" }[lang]}
                  </button>
                </div>
              </div>
            )}
            {simulation && (
              <p role="status" className="rounded-lg border border-amber-600 p-3 text-sm">
                Demo simulation · {demoFailures[simulation]}
              </p>
            )}
            {saveWarning && (
              <p role="alert" className="rounded-lg border p-3 text-sm">
                {saveWarning}
              </p>
            )}
            {step === 1 && (voice.recording || voice.transcribing) && (
              <button
                type="button"
                className="min-h-11 civic-focus text-sm underline"
                onClick={voice.cancelRecording}
              >
                {{ en: "Cancel voice input", hi: "आवाज़ रद्द करें", mr: "आवाज रद्द करा" }[lang]}
              </button>
            )}
            {!lookup && (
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
                        completed && "bg-[oklch(0.94_0.04_152)] text-[oklch(0.32_0.12_152)]",
                        !active && !completed && "text-[var(--ink-secondary)]"
                      )}
                    >
                      <span className="truncate">{item.label}</span>
                    </div>
                  );
                })}
              </nav>
            )}

            {/* Main Step Card */}
            <div
              className={
                "pc-sheet pc-sheet-" +
                art +
                " rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 civic-card-shadow sm:p-5"
              }
            >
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
          </>
        )}
        {(tracking || submitting || savingPatch) && (
          <PaperSkeleton label={tracking ? t.trackLabel : title} />
        )}
        <CitizenTrackBar
          t={t}
          trackInput={trackInput}
          onTrackInputChange={(val) => {
            setTrackInput(val);
            if (trackError) setTrackError(null);
          }}
          tracking={tracking || submitting || analyzing || savingPatch}
          trackError={trackError}
          onSubmit={handleTrackLookup}
        />
      </div>
    </section>
  );
}
