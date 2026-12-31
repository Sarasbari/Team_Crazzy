"use client";
/**
 * The last look before a report is registered, in place of the browser's own confirm box.
 * A signed-in citizen is told here about their own open report on the same problem.
 */
import { useEffect, useRef, useState } from "react";

import type { OwnReport } from "@/lib/services/own-reports";

type Copy = (en: string, hi: string, mr: string) => string;

interface ConfirmReportProps {
  t: Copy;
  text: string;
  problem: string;
  place: string;
  photos: number;
  shared: number;
  pinned: boolean;
  back: () => void;
  addPlace: () => void;
  send: () => void;
  /** Set for a new, unprotected report by a signed-in citizen. */
  repeat?: RepeatCheck;
}

export interface RepeatCheck {
  token: string;
  taluka: string | null;
  locality: string | null;
  category: string | null;
  /** The words were added to an existing report, so no new one is needed. */
  added: () => void;
}

/** Long enough for a slow phone, short enough never to hold up a report. */
const CHECK_MS = 4000;

async function ask<T>(token: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const response = await fetch("/api/v1/citizen/repeats", {
    method: "POST",
    signal,
    // Local no-login mode has no token; the server then knows the citizen by the port.
    headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw Error(((await response.json().catch(() => ({}))) as { error?: string }).error ?? "");
  return response.json() as Promise<T>;
}

export function ConfirmReport({ t, text, problem, place, photos, shared, pinned, back, addPlace, send, repeat }: ConfirmReportProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [own, setOwn] = useState<OwnReport[]>([]);
  const [checking, setChecking] = useState(!!repeat);
  const [adding, setAdding] = useState(false);
  const [addedTo, setAddedTo] = useState("");
  const [error, setError] = useState("");
  const { token = "", taluka = null, locality = null, category = null } = repeat ?? {};
  const enabled = !!repeat;

  useEffect(() => {
    if (!enabled) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), CHECK_MS);
    // A failed check never stops a report: it just goes without the warning.
    ask<{ reports: OwnReport[] }>(token, { op: "open", taluka, locality, category }, ctrl.signal)
      .then((data) => setOwn(data.reports))
      .catch(() => {})
      .finally(() => { clearTimeout(timer); setChecking(false); });
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [enabled, token, taluka, locality, category]);

  async function addTo(report: string) {
    if (!enabled) return;
    setAdding(true);
    setError("");
    try {
      await ask(token, { op: "add", report, note: text });
      setAddedTo(report);
    } catch (e) {
      setError(e instanceof Error && e.message === "private"
        ? t("This mentions private details. Register it as its own report.",
            "इसमें निजी जानकारी है। इसे अलग शिकायत के रूप में दर्ज करें।",
            "यात खाजगी माहिती आहे. ही स्वतंत्र तक्रार म्हणून नोंदवा.")
        : t("Could not add it. You can register it as a new report.",
            "जोड़ा नहीं जा सका। नई शिकायत दर्ज कर सकते हैं।",
            "जोडता आले नाही. नवीन तक्रार नोंदवू शकता."));
    } finally {
      setAdding(false);
    }
  }

  const filed = (value: string) => new Date(value).toLocaleDateString(t("en-IN", "hi-IN", "mr-IN"),
    { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog ref={dialog} className="pc-confirm" aria-labelledby="pc-confirm-title" onCancel={(e) => { e.preventDefault(); (addedTo ? repeat!.added : back)(); }}>
      {addedTo ? <>
        <h2 id="pc-confirm-title">{t(`Added to ${addedTo}`, `${addedTo} में जोड़ा गया`, `${addedTo} मध्ये जोडले`)}</h2>
        <p role="status">{t("Your officer can see it. No new report was made.",
          "अधिकारी इसे देख सकते हैं। नई शिकायत नहीं बनाई गई।",
          "अधिकारी ते पाहू शकतात. नवीन तक्रार तयार केलेली नाही.")}</p>
        <div className="pc-confirm-actions">
          <button type="button" className="pc-confirm-send" onClick={repeat!.added}>{t("Done", "हो गया", "झाले")}</button>
        </div>
      </> : <>
      <h2 id="pc-confirm-title">{t("Check before you send", "भेजने से पहले जाँचें", "पाठवण्यापूर्वी तपासा")}</h2>
      <blockquote dir="auto">{text}</blockquote>
      <dl>
        <div><dt>{t("Problem", "समस्या", "समस्या")}</dt>
          <dd>{problem || t("Suggested after you send", "भेजने के बाद सुझाया जाएगा", "पाठवल्यानंतर सुचवले जाईल")}</dd></div>
        <div><dt>{t("Village or locality", "गाँव या इलाका", "गाव किंवा परिसर")}</dt>
          <dd>{place || <button type="button" className="pc-confirm-add" onClick={addPlace}>
            {t("Not selected · add", "नहीं चुना · जोड़ें", "निवडले नाही · जोडा")}</button>}</dd></div>
        {photos > 0 && <div><dt>{t("Photo or video", "फोटो या वीडियो", "फोटो किंवा व्हिडिओ")}</dt>
          <dd>{photos} · {shared
            ? t(`${shared} shared with the field team`, `${shared} मैदानी टीम को दिखेंगे`, `${shared} क्षेत्र पथकाला दिसतील`)
            : t("not shared with the field team", "मैदानी टीम को नहीं दिखेंगे", "क्षेत्र पथकाला दिसणार नाही")}</dd></div>}
        {pinned && <div><dt>{t("Map location", "नक्शे पर स्थान", "नकाशावरील ठिकाण")}</dt>
          <dd>{t("Added", "जोड़ा गया", "जोडले")}</dd></div>}
      </dl>
      {own.length > 0 && <section className="pc-confirm-repeat" aria-label={t("Your open reports", "आपकी खुली शिकायतें", "तुमच्या खुल्या तक्रारी")}>
        <strong>{t("You already have an open report like this here", "यहाँ ऐसी आपकी शिकायत पहले से खुली है", "येथे अशी तुमची तक्रार आधीच खुली आहे")}</strong>
        <ul>{own.map((item) => <li key={item.report}>
          <span>{[item.report, item.categoryName, filed(item.filed)].filter(Boolean).join(" · ")}</span>
          <button type="button" disabled={adding} onClick={() => void addTo(item.report)}>
            {t(`Add this to ${item.report}`, `${item.report} में जोड़ें`, `${item.report} मध्ये जोडा`)}
          </button>
        </li>)}</ul>
        {photos > 0 && <small>{t("Only your words are added, not the photos.", "केवल आपके शब्द जुड़ेंगे, फोटो नहीं।", "फक्त तुमचे शब्द जोडले जातील, फोटो नाहीत.")}</small>}
      </section>}
      {error && <p role="alert">{error}</p>}
      <div className="pc-confirm-actions">
        <button type="button" onClick={back}>{t("Go back and edit", "वापस जाकर बदलें", "मागे जाऊन बदला")}</button>
        <button type="button" className="pc-confirm-send" disabled={checking || adding} onClick={send}>
          {checking
            ? t("Checking your reports…", "आपकी शिकायतें जाँच रहे हैं…", "तुमच्या तक्रारी तपासत आहोत…")
            : own.length
              ? t("It is a different problem · register", "यह अलग समस्या है · दर्ज करें", "ही वेगळी समस्या आहे · नोंदवा")
              : t("Register report", "शिकायत दर्ज करें", "तक्रार नोंदवा")}
        </button>
      </div>
      </>}
    </dialog>
  );
}
