"use client";
/** Closing a repeat report as a duplicate of an earlier one, and reopening it. */
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { trainingHeaders, word, type Copy } from "./model";

export interface DuplicateCandidate {
  report: string;
  categoryName: string;
  locality: string | null;
  filed: string;
  stage: string;
}

export interface DuplicateView {
  duplicateOf: string | null;
  reason: string | null;
  canClose: boolean;
  canReopen: boolean;
  /** Reports closed as duplicates of this one. */
  duplicates: string[];
  candidates: DuplicateCandidate[];
}

async function send<T>(body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const response = await fetch("/api/v1/resolution/duplicates", {
    method: "POST",
    signal,
    headers: { "content-type": "application/json", ...trainingHeaders() },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw Error(String(response.status));
  return response.json();
}

/** Null until the database answers, so nothing shows where the change is not applied. Pass null for roles that cannot close. */
export function useDuplicate(report: string | null, revision: number): DuplicateView | null {
  const [loaded, setLoaded] = useState<{ report: string; view: DuplicateView }>();
  useEffect(() => {
    if (!report) return;
    const ctrl = new AbortController();
    send<DuplicateView>({ op: "view", report }, ctrl.signal)
      .then((view) => setLoaded({ report, view }))
      .catch(() => {});
    return () => ctrl.abort();
  }, [report, revision]);
  return report && loaded?.report === report ? loaded.view : null;
}

interface DuplicatePanelProps {
  report: string;
  revision: number;
  view: DuplicateView;
  t: Copy;
  dirty: (flag: boolean) => void;
  done: () => void;
}

export function DuplicatePanel({ report, revision, view, t, dirty, done }: DuplicatePanelProps) {
  const [chosen, setChosen] = useState("");
  const [reason, setReason] = useState("");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const edit = useCallback((apply: () => void) => {
    apply();
    dirty(true);
    setKey(crypto.randomUUID());
  }, [dirty]);

  async function change(event: FormEvent, body: Record<string, unknown>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await send(body);
      dirty(false);
      setReason("");
      setChosen("");
      done();
    } catch (e) {
      const status = e instanceof Error ? e.message : "";
      setError(status === "409"
        ? t("The record changed. Refresh and review again.", "रिकॉर्ड बदला। फिर से देखें।", "नोंद बदलली. पुन्हा पहा.")
        : status === "422"
          ? t("Not saved. The earlier report must still be open, in this district, and not protected.",
              "सहेजा नहीं गया। पहली शिकायत खुली, इसी ज़िले की और गैर-सुरक्षित होनी चाहिए।",
              "जतन झाले नाही. आधीची तक्रार खुली, याच जिल्ह्यातील आणि असंरक्षित असावी.")
          : t("Not saved. Try again.", "सहेजा नहीं गया। फिर कोशिश करें।", "जतन झाले नाही. पुन्हा प्रयत्न करा."));
    } finally {
      setBusy(false);
    }
  }

  const reasonField = (label: string) => (
    <label>
      {label}
      <textarea required minLength={5} maxLength={400} value={reason} onChange={(e) => edit(() => setReason(e.target.value))} />
    </label>
  );

  // A filing date has no time of day, so none is shown.
  const day = (value: string) => new Date(value).toLocaleDateString(t("en-IN", "hi-IN", "mr-IN"),
    { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

  if (!view.duplicateOf && !view.canClose && !view.duplicates.length) return null;

  return (
    <section className="oc-block oc-duplicate" aria-label={t("Duplicate reports", "दोहरी शिकायतें", "दुबार तक्रारी")}>
      {view.duplicates.length > 0 && (
        <p>
          {t("Closed as duplicates of this report", "इस शिकायत की दोहरी मानकर बंद", "या तक्रारीच्या दुबार म्हणून बंद")}:{" "}
          {view.duplicates.join(", ")}
        </p>
      )}
      {view.duplicateOf && (
        <>
          <h3>{t("Duplicate of", "किसकी दोहरी", "कोणाची दुबार")} {view.duplicateOf}</h3>
          <p className="oc-quiet" dir="auto">{view.reason}</p>
        </>
      )}
      {view.canReopen && (
        <details>
          <summary>{t("Reopen: it is a different problem", "फिर खोलें: समस्या अलग है", "पुन्हा उघडा: समस्या वेगळी आहे")}</summary>
          <form onSubmit={(e) => void change(e, { op: "reopen", report, reason: reason.trim(), revision })}>
            {reasonField(t("Why it is different", "अलग क्यों है", "वेगळी का आहे"))}
            <button type="submit" disabled={busy}>{t("Reopen report", "शिकायत फिर खोलें", "तक्रार पुन्हा उघडा")}</button>
          </form>
        </details>
      )}
      {view.canClose && (
        <details>
          <summary>{t("Close as duplicate", "दोहरी मानकर बंद करें", "दुबार म्हणून बंद करा")}</summary>
          <form onSubmit={(e) => void change(e, { op: "close", report, original: chosen.trim().toUpperCase(), reason: reason.trim(), revision, key })}>
            {view.candidates.length > 0 && (
              <fieldset>
                <legend>{t("Open reports of the same type here", "यहाँ इसी प्रकार की खुली शिकायतें", "येथील याच प्रकारच्या खुल्या तक्रारी")}</legend>
                {view.candidates.map((item) => (
                  <label key={item.report} className="oc-pick">
                    <input type="radio" name="original" checked={chosen === item.report} onChange={() => edit(() => setChosen(item.report))} />
                    <span>{[item.report, item.categoryName, item.locality, day(item.filed), word(t, item.stage)].filter(Boolean).join(" · ")}</span>
                  </label>
                ))}
              </fieldset>
            )}
            <label>
              {t("Earlier report number", "पहली शिकायत का क्रमांक", "आधीच्या तक्रारीचा क्रमांक")}
              <input required pattern="[Gg][Rr][Vv]-[0-9]{5,}" placeholder="GRV-00801" value={chosen} onChange={(e) => edit(() => setChosen(e.target.value))} />
            </label>
            {reasonField(t("Reason shown to the citizen", "नागरिक को दिखने वाला कारण", "नागरिकाला दिसणारे कारण"))}
            <p className="oc-quiet">
              {t("The citizen is told and can contest it. Do not include anyone’s private details.",
                "नागरिक को बताया जाएगा और वह आपत्ति कर सकता है। किसी की निजी जानकारी न लिखें।",
                "नागरिकाला कळवले जाईल आणि तो आक्षेप घेऊ शकतो. कोणाचीही खाजगी माहिती लिहू नका.")}
            </p>
            <button type="submit" disabled={busy}>{t("Close as duplicate", "दोहरी मानकर बंद करें", "दुबार म्हणून बंद करा")}</button>
          </form>
        </details>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
