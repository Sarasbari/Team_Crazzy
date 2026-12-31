"use client";
/** The last look before a report is registered, in place of the browser's own confirm box. */
import { useEffect, useRef } from "react";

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
}

export function ConfirmReport({ t, text, problem, place, photos, shared, pinned, back, addPlace, send }: ConfirmReportProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog ref={dialog} className="pc-confirm" aria-labelledby="pc-confirm-title" onCancel={(e) => { e.preventDefault(); back(); }}>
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
      <div className="pc-confirm-actions">
        <button type="button" onClick={back}>{t("Go back and edit", "वापस जाकर बदलें", "मागे जाऊन बदला")}</button>
        <button type="button" className="pc-confirm-send" onClick={send}>{t("Register report", "शिकायत दर्ज करें", "तक्रार नोंदवा")}</button>
      </div>
    </dialog>
  );
}
