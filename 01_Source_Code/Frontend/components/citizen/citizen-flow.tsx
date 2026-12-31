"use client";

import {relevantTurns} from "@/lib/engines/dialogue";
import {Check} from "../paper/evidence-check";
import {Issues,splitIssues,useAutoCategory} from "../paper/issues";
import {ReportChat,useDialogue} from "../paper/report-chat";
import { suggestCategory } from "../paper/desk-notes";
import { LiveReport } from "../paper/live-report";
import { ConfirmReport } from "../paper/confirm-report";
import { useMemo, useState, useRef } from "react";
import dynamic from "next/dynamic";
import { OutboxNotice, useOutbox } from "./outbox";
import { isPrivateReport, removeItem } from "@/lib/offline/outbox";
import { useProfile } from "./residence";
import type { Attachment } from "./evidence";
import { CitizenHome } from "./citizen-home";
import { AnimatePresence } from "motion/react";
import { ArrowLeft } from "lucide-react";
import { CitizenStep1Describe, CitizenStep1Place } from "@/components/citizen/step1-describe";
import { CitizenTrackBar } from "@/components/citizen/track-bar";
import { usePathname, useRouter } from "next/navigation";
import { useCitizenSession } from "./account-session";
import type { CitizenRecordState, CitizenStep } from "@/components/citizen/types";
import { useVoiceRecorder } from "@/components/citizen/use-voice-recorder";
import type { DraftData } from "@/components/resolution/vault";
import type { Proof } from "@/components/resolution/site";
import { api, localize, type Catalog, type Row } from "@/components/resolution/model";
import { catalogLabel } from "@/lib/i18n/catalog";
import { demoFailures, type DemoPreset } from "@/lib/constants/demo-presets";
import type { OfficialStatus, WorkflowStage } from "@/lib/constants/enums";
import { suggestPlace, TALUKA_LOCALITIES, type NandedTaluka } from "@/lib/constants/nanded";
import { UI_LABELS, type UiLang } from "@/lib/i18n/ui-labels";
import { cn } from "@/lib/utils";

const CitizenStep2QuickCheck = dynamic(
  () => import("@/components/citizen/step2-quick-check").then((m) => m.CitizenStep2QuickCheck),
  { ssr: false }
);
const CitizenStep3Receipt = dynamic(
  () => import("@/components/citizen/step3-receipt").then((m) => m.CitizenStep3Receipt),
  { ssr: false }
);
const CaseSession = dynamic(
  () => import("@/components/citizen/my-cases").then((m) => m.CaseSession),
  { ssr: false }
);
const MyCases = dynamic(
  () => import("@/components/citizen/my-cases").then((m) => m.MyCases),
  { ssr: false }
);
const Residence = dynamic(
  () => import("./residence").then((m) => m.Residence),
  { ssr: false }
);
const Evidence = dynamic(
  () => import("./evidence").then((m) => m.Evidence),
  { ssr: false }
);
const PrivateReceipt = dynamic(
  () => import("@/components/resolution/citizen").then((m) => m.PrivateReceipt),
  { ssr: false }
);
const Vault = dynamic(
  () => import("@/components/resolution/vault").then((m) => m.Vault),
  { ssr: false }
) as <T,>(props: import("react").ComponentProps<typeof import("@/components/resolution/vault").Vault<T>>) => import("react").ReactElement | null;
const SiteInput = dynamic(
  () => import("@/components/resolution/site").then((m) => m.SiteInput),
  { ssr: false }
);

/** The chosen village, else the one the words name, for finding an earlier report. */
function repeatPlace(text: string, taluka: string, locality: string): { taluka: string | null; locality: string | null } {
  const spoken = suggestPlace(text);
  const fits = spoken && (!taluka || spoken.taluka === taluka);
  return { taluka: taluka || spoken?.taluka || null, locality: locality || (fits ? spoken.locality : null) };
}

export interface CitizenFlowProps {
  categories?: Catalog["categories"];
  resolution?: boolean;
  lang: UiLang;
  language?: (lang:UiLang)=>void;
  initialPreset?: DemoPreset | null;
}

type FlowDraft = {
  text: string;
  category: string;
  taluka: string;
  locality: string;
  protect: boolean;
  attachments: Attachment[];
  proof?: Proof;
};
/** Everything needed to send the same report again, with the same key and receipt code. */
type FlowSubmission = {
  body: string;
  key: string;
  token: string;
  dictated: boolean;
  offDevice: boolean;
  draft: FlowDraft;
};
type Created = {
  grievance_id?: string;
  status?: OfficialStatus;
  workflow_stage?: WorkflowStage;
  normalized_taluka?: string | null;
  normalized_locality?: string | null;
  error?: string;
};

export function CitizenFlow({
  language,
  lang,
  initialPreset = null,
  resolution = false,
  categories,
}: CitizenFlowProps) {
  const copy = useMemo(() => localize(lang), [lang]);
  const account = useCitizenSession();
  const profile=useProfile(account.session?.token);
  const [attachments,attach]=useState<Attachment[]>([]);
  const path = usePathname();
  const router = useRouter();
  const receiptAccount = {
    ...account,
    signOut() {
      if (account.session) {
        void removeItem("draft", "citizen-main:" + account.session.id).catch(() => {});
        void removeItem("pending", "citizen-main:" + account.session.id).catch(() => {});
      }
      account.signOut();
      // Do not leave a previous user's receipt and proof on a shared phone.
      voice.cancelRecording();
      resetToNewGrievance();
    },
  };
  const association = account.outcome && (
    <p role="status">{account.outcome === "saved"
      ? copy("Saved to My Cases", "मेरी शिकायतों में सहेजा", "माझ्या तक्रारींमध्ये जतन केले")
      : copy("Receipt issued separately. Keep your private code.", "अलग रसीद मिली। निजी कोड संभालें।", "वेगळी पावती मिळाली. खाजगी कोड जपा.")}</p>
  );
  const [category, setCategory] = useState("");
  const [siteSaved, setSiteSaved] = useState<boolean>();
  const t = UI_LABELS[lang];
  const [welcome, setWelcome] = useState(!initialPreset);
  const openDraftOnMount = useRef(false);
  const [lookup, setLookup] = useState(false);
  const [receiptSecret, setReceiptSecret] = useState("");
  const [restored, setRestored] = useState<{ proof?: Proof; version: number }>({ version: 0 });
  const [site, setSite] = useState<{ local?: Proof; proof?: Proof; pending: boolean }>({
    pending: false,
  });
  const submission = useRef<{ body: string; key: string; token: string } | null>(null);

  const [simulation, setSimulation] = useState(initialPreset?.simulation);
  const [saveWarning, setSaveWarning] = useState("");
  const pendingMessage = resolution
    ? copy(
        "Draft saved. Check the category and confirm to send it.",
        "मसौदा सहेजा गया। श्रेणी जाँचकर पुष्टि करें।",
        "मसुदा जतन झाला. वर्ग तपासून पुष्टी करा.",
      )
    : {
        en: "Saved for officer review. Keep this ID. You do not need to submit again.",
        hi: "शिकायत सुरक्षित है। अधिकारी समीक्षा करेंगे। आईडी संभाल कर रखें।",
        mr: "तक्रार सुरक्षित आहे. अधिकारी तपासणी करतील. हा क्रमांक जपून ठेवा.",
      }[lang];
  const [step, setStep] = useState<CitizenStep>(1);
  const [complaintText, setComplaintText] = useState(() => initialPreset?.complaintText ?? "");
  const [speech, setSpeech] = useState<{
    original: string;
    draft: string;
    clarify: boolean;
  } | null>(null);
  const [voiceUndo, setVoiceUndo] = useState<{ before: string; after: string } | null>(null);
  const [sentMessage,setSentMessage]=useState("");
  const [protectVoice, setProtectVoice] = useState(false);
  const appendSpeech = (text: string) => {
    const next = [complaintText.trimEnd(), text].filter(Boolean).join(" ");
    setVoiceUndo({ before: complaintText, after: next });
    setComplaintText(next);setSentMessage(next);
    setPlace(suggestPlace(text));
    setSpeech(null);
  };
  const [selectedTaluka, setSelectedTaluka] = useState(() => initialPreset?.taluka ?? "");
  const [selectedLocality, setSelectedLocality] = useState(() => initialPreset?.locality ?? "");

  const [submitting, setSubmitting] = useState(false);
  const [reviewing, setReviewing] = useState(false);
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
  const dialogue=useDialogue();
  const [merged,merge]=useState("");
  const ai=useAutoCategory(step===1&&!record?complaintText:"",setCategory,sentMessage===complaintText&&!!account.session&&!protectVoice,lang,dialogue.turns.at(-2)?.body??"",account.session?.token);
  const multiple=resolution&&!record&&!ai.pending&&merged!==complaintText&&(ai.answer?.issues.length??splitIssues(complaintText).length)>1;
  const voice = useVoiceRecorder({
    lang,
    errMicDenied: t.errMicDenied,
    onTranscript: (transcript, draft, clarify, protect) => {
      if (protect) setProtectVoice(true);
      if (step===1) dialogue.record(draft ?? transcript, transcript);
      else if (draft !== undefined) setSpeech({ original: transcript, draft, clarify: !!clarify });
      else appendSpeech(transcript);
      setStep1Error(null);
    },
  });

  function fill(saved: FlowDraft) {
    setComplaintText(saved.text);
    setCategory(saved.category);
    setSelectedTaluka(saved.taluka);
    setSelectedLocality(saved.locality);
    setProtectVoice((old) => old || saved.protect);
    attach(saved.attachments);
    setRestored({ proof: saved.proof, version: restored.version + 1 });
    setWelcome(false);
    setLookup(false);
    setStep(1);
  }

  async function sendReport(payload: FlowSubmission, existing?: string): Promise<Created> {
    const response = await fetch(existing ? "/api/v1/grievances/" + existing : "/api/v1/grievances", {
      method: existing ? "PATCH" : "POST",
      headers: {
        "content-type": "application/json",
        "Idempotency-Key": payload.key,
        "x-citizen-confirmed": "1",
        ...(account.session?.token ? { authorization: "Bearer " + account.session.token } : {}),
        "x-receipt-token": payload.token,
        ...(payload.dictated ? { "x-protected-dictation": "1" } : {}),
      },
      body: payload.body,
    });
    const created = (await response.json().catch(() => ({}))) as Created;
    // The status decides whether the outbox may try again.
    if (!response.ok || !created.grievance_id) throw new Error(String(response.status));
    return created;
  }

  async function registered(created: Created, payload: FlowSubmission) {
    const persistedId = created.grievance_id!;
    const { token, draft } = payload;
    const trimmed = draft.text.trim();
    submission.current = payload;
    setComplaintText((old) => old || draft.text);
    setCategory((old) => old || draft.category);
    setWelcome(false);
    setLookup(false);
    setStep1Error(null);
    setReceiptSecret(token);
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
            "x-citizen-category": draft.category,
            ...(simulation ? { "x-demo-failure": simulation } : {}),
          },
        },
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
    } finally {
      setAnalyzing(false);
    }
  }

  const offDevice = isPrivateReport(complaintText, { protect: protectVoice, category });
  const outbox = useOutbox<FlowDraft, FlowSubmission, Created>({
    scope: account.session ? "citizen-main:" + account.session.id : "citizen-main",
    draft: !record && complaintText.trim()
      ? {
          text: complaintText,
          category,
          taluka: selectedTaluka,
          locality: selectedLocality,
          protect: protectVoice,
          attachments,
          proof: site.local,
        }
      : null,
    secret: offDevice,
    send: (payload) => sendReport(payload),
    sent: (created, payload) => void registered(created, payload),
    refused: (error, payload) => {
      fill(payload.draft);
      setStep1Error(
        copy(
          "The office could not accept this report. Check it and send again.",
          "शिकायत स्वीकार नहीं हुई। जाँचकर दोबारा भेजें।",
          "तक्रार स्वीकारली गेली नाही. तपासून पुन्हा पाठवा.",
        ) + " (" + (error as Error).message + ")",
      );
    },
  });
  const notice = !record && (
    <OutboxNotice
      t={copy}
      outbox={outbox}
      resume={() => {
        if (outbox.resumable) fill(outbox.resumable);
        outbox.resumed();
      }}
      edit={(payload) => fill(payload.draft)}
    />
  );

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
    if (ai.pending || multiple || speech || voice.transcribing || voice.recording) return;
    if (site.pending) {
      setStep1Error("Check your site details and consent, or remove the attachment.");
      return;
    }
    if (submitting || tracking) return;
    setSaveWarning("");
    const trimmed = complaintText.trim();
    if (trimmed.length < 5) {
      setStep1Error(t.errTooShort);
      setShakeTrigger((prev) => prev + 1);
      return;
    }

    setStep1Error(null);
    setReviewing(true);
  }

  /** Runs only from the review dialog. */
  async function registerReport() {
    setReviewing(false);
    if (submitting || tracking) return;
    const trimmed = complaintText.trim();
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
      if (!editing && outbox.waiting) return;
      if (!editing && submission.current?.body !== body) {
        const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) =>
          x.toString(16).padStart(2, "0"),
        ).join("");
        submission.current = { body, key: crypto.randomUUID(), token };
      }
      const payload: FlowSubmission = {
        ...submission.current!,
        body,
        dictated: protectVoice,
        offDevice,
        draft: {
          text: complaintText,
          category,
          taluka: selectedTaluka,
          locality: selectedLocality,
          protect: protectVoice,
          attachments,
          proof: site.local,
        },
      };
      if (editing) await registered(await sendReport(payload, record.grievance_id), payload);
      else await outbox.submit(payload);
    } catch {
      setStep1Error(
        copy("Could not save the changes. Try again.", "बदलाव सहेजे नहीं गए। फिर कोशिश करें।", "बदल जतन झाले नाहीत. पुन्हा प्रयत्न करा."),
      );
      setShakeTrigger((prev) => prev + 1);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmFinalize() {
    if (!record) return;
    if (resolution && !record.category_id && !category) {
      setSaveWarning(pendingMessage);
      return;
    }
    if (
      resolution &&
      (category || record.category_id) === "C007" &&
      !record.normalized_locality &&
      !selectedLocality
    ) {
      setSaveWarning(
        copy(
          "Go back and select the locality for this sanitation site.",
          "वापस जाकर इलाका चुनें।",
          "मागे जाऊन परिसर निवडा.",
        ),
      );
      return;
    }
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
            complaintText.trim() + "\n[Citizen clarification] " + quickAnswer.trim(),
          );
          setQuickAnswer("");
          const headers = { "x-citizen-category": category, "x-receipt-token": submission.current?.token ?? "" };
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
              : prev,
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
          }[lang],
        );
        return;
      } finally {
        setSavingPatch(false);
      }
    }

    if (resolution) {
      setSavingPatch(true);
      try {
        const result = await api<{ report: string; siteSaved?: boolean; protected?: boolean }>(
          {
            op: "enroll",
            dialogue: protectVoice?[]:relevantTurns(dialogue.turns,complaintText),
            report: record.grievance_id,
            category: category || undefined,
            siteProof: site.proof, attachments,
          },
          receiptSecret,undefined,undefined,account.session?.token,
        );
        if (result.report !== record.grievance_id) throw Error();
        setSiteSaved(result.siteSaved);
        setSaveWarning("");
        if (category && !record.category_id) {
          const chosen = categories?.find((c) => c.id === category);
          setRecord((prev) =>
            prev
              ? {
                  ...prev,
                  identity_hiding: result.protected ?? true,
                  category_id: category,
                  subcategory: chosen?.name ?? null,
                  sla_days: Number(chosen?.days),
                  workflow_stage: "REVIEW_PENDING",
                }
              : prev,
          );
        }
      } catch {
        setSaveWarning(
          copy(
            "Draft saved. Officer delivery is unconfirmed. Check the category and retry here.",
            "मसौदा सहेजा गया। श्रेणी जाँचकर फिर भेजें।",
            "मसुदा जतन झाला. वर्ग तपासून पुन्हा पाठवा.",
          ),
        );
        return;
      } finally {
        setSavingPatch(false);
      }
    }
    if (account.session && account.autoSave && !lookup && receiptSecret) {
      setSavingPatch(true);
      try {
        await account.associate(record.grievance_id, receiptSecret);
      } finally {
        setSavingPatch(false);
      }
    }
    setStep(3);
  }

  async function handleTrackLookup(e: React.FormEvent) {
    e.preventDefault();
    await lookupReceipt(trackInput.trim());
  }

  async function lookupReceipt(raw: string) {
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
      account.setOutcome(null);
      setReceiptSecret("");
      submission.current = null;
      setCategory("");
      setSite({ pending: false });
      setRestored({ version: 0 });
      setSiteSaved(undefined);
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
    attach([]);
    account.setOutcome(null);
    account.setAutoSave(true);
    setSpeech(null);
    setVoiceUndo(null);
    setProtectVoice(false);
    setLookup(false);
    setTrackInput("");
    setWelcome(true);
    setStep(1);
    submission.current = null;
    setReceiptSecret("");
    setCategory("");
    setSiteSaved(undefined);
    setSite({ pending: false });
    setRestored({ version: 0 });
    setPlace(null);
    setSimulation(undefined);
    setSaveWarning("");
    dialogue.log([]);dialogue.set("");setComplaintText("");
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
    : resolution && record?.department_id && !record.identity_hiding
      ? catalogLabel(copy, record.department_id, record.department_name || record.department_id)
      : record?.department_name && record?.department_id
        ? `${catalogLabel(copy, record.department_id, record.department_name)} (${record.department_id})`
        : record?.recommended_department_name && record?.recommended_department_id
          ? `${catalogLabel(copy, record.recommended_department_id, record.recommended_department_name)} (${record.recommended_department_id}) · ${copy("Pending Review","समीक्षा बाकी","तपासणी बाकी")}`
          : copy("District Coordination Triage","ज़िला समन्वय जाँच","जिल्हा समन्वय तपासणी");

  if(!welcome && path==="/my-cases"){
    const close=()=>router.push("/", { scroll: true });
    return <section className="pc-book">
      <button type="button" onClick={close}>← {copy("Back","वापस","मागे")}</button>
      <CaseSession account={receiptAccount} t={copy} close={close}
        track={id=>{setTrackInput(id);void lookupReceipt(id)}}
        {...(record && receiptSecret && !record.identity_hiding && !record.sensitive
          ? {id:record.grievance_id,secret:receiptSecret}: {})}/>
    </section>;
  }
  if (resolution && step === 3 && record && receiptSecret)
    return (
      <div className="rv-shell pc-desk">
        <button className="pc-return" onClick={resetToNewGrievance}>
          ← {copy("New report", "नई शिकायत", "नवीन तक्रार")}
        </button>
        {association}
        <MyCases account={receiptAccount} t={copy} {...(!record.identity_hiding && !record.sensitive
          ? { id: record.grievance_id, secret: receiptSecret } : {})} />
        <PrivateReceipt
          managed
          siteSaved={lookup ? undefined : siteSaved}
          report={record.grievance_id}
          secret={receiptSecret}
          t={copy}
          onProgress={(row) =>
            setRecord((prev) =>
              prev?.grievance_id === row.report
                ? {
                    ...prev,
                    status: row.status as OfficialStatus,
                    department_id: row.department ?? null,
                    department_name: null,
                  }
                : prev,
            )
          }
        />
        <details className="pc-summary-fold">
          <summary>{copy("Original receipt", "मूल रसीद", "मूळ पावती")}</summary>
          <CitizenStep3Receipt
            t={t}
            record={record}
            copiedId={copiedId}
            statusSteps={statusSteps}
            effectiveDeptDisplay={effectiveDeptDisplay}
            onCopyId={handleCopyId}
            onResetNew={resetToNewGrievance}
          />
        </details>
      </div>
    );
  const draftPanel = !record && !lookup && step === 1 && !submitting && (
    <div id="citizen-draft" ref={(root) => {
      if (!root || !openDraftOnMount.current) return;
      const panel = root.querySelector("details");
      if (!panel) return;
      openDraftOnMount.current = false;
      panel.open = true;
      panel.querySelector("input")?.focus();
    }}>
      <Vault<DraftData>
        key={account.session?.id ?? "guest"}
        scope={account.session ? "citizen-main:" + account.session.id : "citizen-main"}
        data={{
          text: complaintText,
          category,
          protect: protectVoice,
          taluka: selectedTaluka,
          locality: selectedLocality,
          proof: site.local,
        }}
        t={copy}
        restore={(d) => {
          setProtectVoice((old) => old || !!d.protect);
          setComplaintText(d.text);
          setCategory(d.category);
          setSelectedTaluka(d.taluka ?? "");
          setSelectedLocality(d.locality ?? "");
          setRestored({ proof: d.proof, version: restored.version + 1 });
        }}
      />
    </div>
  );
  if (welcome)
    return (
      <>{notice}<CitizenHome language={language} account={receiptAccount} t={copy}
        track={id => {
          setWelcome(false);
          setLookup(true);
          setTrackInput(id);
          void lookupReceipt(id);
        }}
        draft={!record ? () => {
          openDraftOnMount.current = true;
          setWelcome(false);
          setLookup(false);
          setStep(1);
        } : undefined}
        project={(place,reference)=>{
            setComplaintText(old=>old?old+"\n"+reference:reference);
            setSelectedTaluka(place.taluka);
            setSelectedLocality(place.locality);
            setWelcome(false);setLookup(false);setStep(1);
          }}
        start={(choice) => {
          setWelcome(false);
          setLookup(choice === "track");
          if (choice === "voice" && profile?.complete) void voice.toggleVoiceRecording();
          else
            requestAnimationFrame(() =>
              document
                .getElementById(choice === "edit" ? "citizen-complaint-text" : "citizen-track-id")
                ?.focus({ preventScroll: true }),
            );
        }}
      /></>
    );

  if(!lookup && !record && !profile?.complete)return <main className="pc-book">
    <button onClick={()=>setWelcome(true)}>← {copy("Home","होम","मुख्यपृष्ठ")}</button>
    <h2>{copy("Complete your profile to report","शिकायत से पहले प्रोफ़ाइल भरें","तक्रारीपूर्वी प्रोफाइल भरा")}</h2>
    {account.session?profile===undefined?<progress/>:<Residence token={account.session.token} picture={account.session.picture} t={copy}/>:<CaseSession account={receiptAccount} t={copy} close={()=>setWelcome(true)} profileOnly/>}
  </main>;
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
  // The describe screen shares the demo report screen's layout and classes.
  const composing = step === 1 && !lookup;
  const goHome = () => {
    voice.cancelRecording();
    if (step === 3) resetToNewGrievance();
    else {
      setStep(1);
      setWelcome(true);
      setLookup(false);
    }
  };
  return (
    <section aria-label={copy("Citizen Grievance Intake","नागरिक शिकायत दर्ज करें","नागरिक तक्रार नोंदवा")} className={composing ? "pc-flow pc-flow-report rv-shell pc-desk" : "pc-flow"}>
      {composing ? (
        <div className="rv-flex pj-nav">
          <button type="button" className="pc-return" disabled={submitting || savingPatch || analyzing || tracking} onClick={goHome}>
            <ArrowLeft size={16} />
            {copy("Home", "मुख्य पृष्ठ", "मुख्यपृष्ठ")}
          </button>
          <button type="button" aria-pressed="true">{copy("New report", "नई शिकायत", "नवीन तक्रार")}</button>
          <button
            type="button"
            aria-pressed="false"
            disabled={submitting || savingPatch || analyzing}
            onClick={() => {
              voice.cancelRecording();
              setLookup(true);
            }}
          >
            {copy("Track a report", "शिकायत की स्थिति", "तक्रार तपासा")}
          </button>
        </div>
      ) : (
        <div className="pc-flow-intro">
          <button className="pc-home" disabled={submitting || savingPatch || analyzing || tracking} onClick={goHome}>
            ← {{ en: "Home", hi: "मुख्य पृष्ठ", mr: "मुख्यपृष्ठ" }[lang]}
          </button>
          <h1>{title}</h1>
          <div
            key={art}
            className={"pc-object pc-" + art}
            aria-hidden="true"
            style={{ backgroundImage: "url(/paper/" + art + ".webp)" }}
          />
        </div>
      )}
      {reviewing && composing && <ConfirmReport
        t={copy}
        text={complaintText.trim()}
        problem={category ? catalogLabel(copy, category, categories?.find(c=>c.id===category)?.name ?? category) : ""}
        place={[selectedLocality,selectedTaluka].filter(Boolean).join(", ")}
        photos={attachments.length+(site.local?.photo?1:0)}
        shared={attachments.filter(item=>item.share).length+(site.proof?.photo?1:0)}
        pinned={site.proof?.latitude!==undefined||!!site.proof?.landmark}
        back={() => setReviewing(false)}
        addPlace={() => {
          setReviewing(false);
          const options = document.querySelector<HTMLDetailsElement>(".pj-evidence details.pc-options");
          if (options) options.open = true;
          setTimeout(() => document.getElementById("citizen-taluka")?.focus());
        }}
        send={() => void registerReport()}
        repeat={!record && !offDevice && account.session ? {
          // Most people never open the dropdowns, so the words fill in what is missing.
          ...repeatPlace(complaintText, selectedTaluka, selectedLocality),
          token: account.session.token,
          category: category || suggestCategory(complaintText) || null,
          added: () => { setReviewing(false); resetToNewGrievance(); },
        } : undefined}
      />}
      <div className="pc-form-stack">
        {notice}
        {(!lookup || step === 3) && (
          <>
            {step === 1 && speech && (
              <section className="rv-preview" aria-label={copy("Voice review","रिकॉर्डिंग जाँचें","ध्वनिमुद्रण तपासा")}>
                <strong>
                  {{ en: "Review dictation", hi: "आवाज़ की समीक्षा करें", mr: "मजकूर तपासा" }[lang]}
                </strong>
                {speech.clarify && (
                  <p role="status">
                    {
                      {
                        en: "Which details should we keep? Confirm or edit below.",
                        hi: "कौन सी जानकारी रखें? नीचे जाँचें।",
                        mr: "कोणते तपशील ठेवायचे? खाली तपासा.",
                      }[lang]
                    }
                  </p>
                )}
                <textarea
                  aria-label={copy("Edit dictation","बोला गया पाठ सुधारें","बोललेला मजकूर सुधारा")}
                  value={speech.draft}
                  onChange={(e) => setSpeech({ ...speech, draft: e.target.value })}
                />
                <details>
                  <summary>
                    {{ en: "Original transcript", hi: "मूल पाठ", mr: "मूळ मजकूर" }[lang]}
                  </summary>
                  {speech.original}
                </details>
                <button
                  type="button"
                  disabled={!speech.draft.trim()}
                  onClick={() => appendSpeech(speech.draft.trim())}
                >
                  {
                    { en: "Use reviewed text", hi: "संपादित पाठ लें", mr: "तपासलेला मजकूर वापरा" }[
                      lang
                    ]
                  }
                </button>
                <button type="button" onClick={() => appendSpeech(speech.original)}>
                  {{ en: "Use original", hi: "मूल पाठ लें", mr: "मूळ वापरा" }[lang]}
                </button>
                <button type="button" onClick={() => setSpeech(null)}>
                  {{ en: "Discard", hi: "हटाएँ", mr: "रद्द करा" }[lang]}
                </button>
              </section>
            )}
            {step === 1 && !speech && voiceUndo?.after === complaintText && (
              <button
                type="button"
                className="pc-more"
                onClick={() => {
                  setComplaintText(voiceUndo.before);
                  setVoiceUndo(null);
                  setPlace(null);
                }}
              >
                {{ en: "Undo voice input", hi: "आवाज़ वापस लें", mr: "आवाज इनपुट मागे घ्या" }[lang]}
              </button>
            )}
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
                    className="rv-primary civic-focus min-h-11 rounded-lg px-3"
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
                {copy("Demo simulation","प्रदर्शन","प्रात्यक्षिक")} · {demoFailures[simulation]}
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
                aria-label={copy("Grievance submission progress","शिकायत दर्ज करने की प्रगति","तक्रार नोंदणीची प्रगती")}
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
                        !active && !completed && "text-[var(--ink-secondary)]",
                      )}
                    >
                      <span className="truncate">{item.label}</span>
                    </div>
                  );
                })}
              </nav>
            )}

            {/* Main Step Card */}
            {resolution && !lookup && (
              <>
                <details className="pc-options" hidden={multiple||step!==2||analyzing||!!record?.category_id} open={step===2}><summary>{copy("More options","और विकल्प","आणखी पर्याय")}</summary>
                {step === 2 && !analyzing && !record?.category_id && (
                  <div className="rv-card">
                    <label>
                      {copy("Report category", "श्रेणी", "तक्रार वर्ग")}
                      <select
                        className="w-full min-h-11 rounded-lg border px-3"
                        name="report-category"
                        value={category}
                        disabled={savingPatch || submitting}
                        onChange={(e) => setCategory(e.target.value)}
                      >
                        <option value="">{copy("Select a category", "श्रेणी चुनें", "वर्ग निवडा")}</option>
                        {categories?.map((c) => (
                          <option key={c.id} value={c.id}>
                            {catalogLabel(copy, c.id, c.name)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <p>
                      {copy(
                        "Check the category before sending to the officer.",
                        "भेजने से पहले श्रेणी जाँचें।",
                        "पाठवण्यापूर्वी वर्ग तपासा.",
                      )}
                    </p>
                  </div>
                )}
                </details>
              </>
            )}
            <div
              className={
                composing
                  ? "pj-compose-host"
                  : "pc-sheet pc-sheet-" + art + " rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 civic-card-shadow sm:p-5"
              }
            >
              <div className={composing ? "pj-compose" : undefined}>
                {composing && <div className="pj-description">
                  <h1>{copy("Report a problem", "समस्या बताएँ", "समस्या सांगा")}</h1>
                  <p>{copy("Tell us what happened in your own words. You can check it before it is registered.", "अपने शब्दों में बताएँ। दर्ज होने से पहले आप जाँच सकते हैं।", "तुमच्या शब्दांत सांगा. नोंदवण्यापूर्वी तुम्ही तपासू शकता.")}</p>
                  <div className="pj-town" aria-hidden="true" />
                  <div className="rv-card">
                    <ReportChat ai={ai} split={multiple} dialogue={dialogue} voice={voice} t={copy} check={setSentMessage} category={category} choose={resolution?setCategory:undefined} protect={protectVoice} attached={attachments.length} suggestion={suggestCategory(complaintText)} site={selectedLocality} text={complaintText} limit={5000} change={setComplaintText}>{resolution&&<Evidence t={copy} items={attachments} change={attach}/>}{!multiple&&!protectVoice&&attachments.map((file,index)=><Check key={index} index={index} file={file} change={attach} category={category} text={complaintText} t={copy} access={account.session?.token}/>)}</ReportChat>
                  </div>
                </div>}
                <div className={composing ? "rv-card pj-evidence" : undefined}>
                  {!multiple&&draftPanel}
                  {composing && (multiple
                    ? <Issues initial={ai.answer?.issues} turns={dialogue.turns} update={attach} key={complaintText} text={complaintText} t={copy} files={attachments} catalog={categories??[]} language={lang} access={account.session?.token} protectedVoice={protectVoice} merge={()=>merge(complaintText)} pending={!!dialogue.reply||voice.recording||voice.transcribing}/>
                    : <>
                      <LiveReport text={complaintText} t={copy} site={[selectedLocality,selectedTaluka].filter(Boolean).join(", ")} category={category} attached={attachments.length+(site.local?.photo?1:0)} catalog={categories??[]}/>
                      <CitizenStep1Describe
                        label={copy("Your description", "समस्या लिखें", "समस्या लिहा")}
                        placeholder={copy("Write here or use the assistant.", "यहाँ लिखें या सहायक का उपयोग करें।", "इथे लिहा किंवा सहाय्यक वापरा.")}
                        complaintText={complaintText}
                        onComplaintChange={(text) => {
                          setComplaintText(text);
                          if (step1Error) setStep1Error(null);
                        }}
                        step1Error={step1Error}
                        shakeTrigger={shakeTrigger}
                        onSubmit={handleSaveAndAnalyze}
                      />
                    </>)}
                  {/* Stays mounted on every step so a consented location is not lost. */}
                  {!lookup && (
                    <div hidden={step !== 1 || multiple}>
                      <details className="pc-options">
                        <summary>{copy("More options", "और विकल्प", "आणखी पर्याय")}</summary>
                        {resolution && step === 1 && (
                          <label>
                            {copy("Type of problem", "सुझाई श्रेणी", "सुचवलेला वर्ग")}
                            <select className="w-full" name="report-category" value={category} disabled={savingPatch || submitting} onChange={(e) => setCategory(e.target.value)}>
                              <option value="">{copy("Suggest automatically", "स्वचालित सुझाव", "आपोआप सुचवा")}</option>
                              {categories?.map((c) => <option key={c.id} value={c.id}>{catalogLabel(copy, c.id, c.name)}</option>)}
                            </select>
                          </label>
                        )}
                        <CitizenStep1Place
                          t={t}
                          selectedTaluka={selectedTaluka}
                          onTalukaChange={(taluka) => {
                            setSelectedTaluka(taluka);
                            setSelectedLocality("");
                          }}
                          selectedLocality={selectedLocality}
                          onLocalityChange={setSelectedLocality}
                          availableLocalities={availableLocalities}
                          onApplyPreset={applySamplePreset}
                        />
                        {resolution && <>
                          <SiteInput key={restored.version} initial={restored.proof} onChange={setSite} t={copy} protect={offDevice} />
                          <p>
                            {copy(
                              "Only the assigned team can see the location you agree to share. We leave it out of protected reports.",
                              "सुरक्षित शिकायतों में स्थल विवरण नहीं भेजा जाएगा।",
                              "संरक्षित तक्रारींसाठी स्थळाचा तपशील पाठवला जाणार नाही.",
                            )}
                          </p>
                        </>}
                      </details>
                    </div>
                  )}
                  {composing && !multiple && <>
                    {site.pending && <p role="status">{copy("Open More options to finish or remove the location.", "स्थान जाँचने या हटाने के लिए और विकल्प खोलें।", "ठिकाण तपासण्यासाठी किंवा काढण्यासाठी आणखी पर्याय उघडा.")}</p>}
                    <div className="rv-flex">
                      <button
                        type="submit"
                        form="citizen-step-1"
                        className="rv-primary"
                        disabled={!complaintText.trim() || submitting || !!outbox.waiting || ai.pending || !!dialogue.reply.trim() || voice.recording || voice.transcribing}
                      >
                        {submitting ? t.savingBtn : copy("Review & confirm", "जाँचें और दर्ज करें", "तपासा व नोंदवा")}
                      </button>
                    </div>
                  </>}
                </div>
              </div>
              <AnimatePresence mode="wait">
                {step === 2 && record && (
                  <CitizenStep2QuickCheck
                    manualCategory={category && catalogLabel(copy,category)}
                    displayCategory={record.category_id ? catalogLabel(copy,record.category_id,record.subcategory??record.category??record.category_id) : undefined}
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
              {step === 3 && record && (
                <>
                  {association}
                  <MyCases account={receiptAccount} t={copy} {...(receiptSecret && !record.identity_hiding && !record.sensitive
                    ? { id: record.grievance_id, secret: receiptSecret } : {})} />
                </>
              )}
              {resolution && step === 3 && record && lookup && !receiptSecret && (
                <form
                  className="rv-card"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const secret = String(new FormData(e.currentTarget).get("private"));
                    setTracking(true);
                    try {
                      const row = await api<Row>(
                        { op: "track", report: record.grievance_id },
                        secret,
                      );
                      if (row.report === record.grievance_id) {
                        setReceiptSecret(secret);
                        setTrackError(null);
                      }
                    } catch {
                      setTrackError(
                        copy(
                          "Check your private code and managed receipt ID.",
                          "निजी कोड और रसीद जाँचें।",
                          "खाजगी कोड आणि पावती तपासा.",
                        ),
                      );
                    } finally {
                      setTracking(false);
                    }
                  }}
                >
                  <label>
                    {copy("Private access code", "निजी कोड", "खाजगी कोड")}
                    <input required type="password" name="private" pattern="[a-f0-9]{64}" />
                  </label>
                  <button type="submit" disabled={tracking} className="rv-primary">
                    {copy(
                      "Unlock repair updates",
                      "मरम्मत की जानकारी खोलें",
                      "दुरुस्तीची माहिती उघडा",
                    )}
                  </button>
                </form>
              )}
            </div>
          </>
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
