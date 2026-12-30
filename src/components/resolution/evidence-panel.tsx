"use client";
import { useEffect, useState, type FormEvent } from "react";

import { completionBlockers } from "@/lib/engines/capture";
import { trainingHeaders, type Copy } from "./model";

interface Finding {
  code: string;
  level: "matched" | "suspicious" | "uncertain";
  meters?: number;
}

interface Photo {
  id: string;
  kind: "before" | "after";
  checked: boolean;
  taken: string | null;
  locationSource: "photo" | "device" | null;
  findings: Finding[];
}

interface Evidence {
  role: string;
  stage: string;
  doubtful: boolean;
  photos: Photo[];
  ai: { findings: Finding[]; summary: string | null } | null;
  decision: { reason: string; reviewer: string; at: string } | null;
}

const send = (body: Record<string, unknown>, signal?: AbortSignal) =>
  fetch("/api/v1/resolution/evidence", {
    method: "POST",
    signal,
    headers: { "content-type": "application/json", ...trainingHeaders() },
    body: JSON.stringify(body),
  });

function findingText(t: Copy, { code, meters }: Finding): string {
  const away = meters === undefined ? "" : ` · ${meters >= 1000 ? (meters / 1000).toFixed(1) + " km" : meters + " m"}`;
  const text: Record<string, string> = {
    NO_COPY_FOUND: t("No copy of this photo found", "इस फ़ोटो की कोई प्रति नहीं मिली", "या फोटोची प्रत आढळली नाही"),
    REUSED_OTHER_CASE: t("Same photo was used on another case", "यही फ़ोटो दूसरी शिकायत में लगी थी", "हाच फोटो दुसऱ्या तक्रारीत वापरला होता"),
    SIMILAR_OTHER_CASE: t("Almost identical to a photo on another case", "दूसरी शिकायत की फ़ोटो जैसी", "दुसऱ्या तक्रारीतील फोटोसारखा"),
    SAME_AS_OTHER_PHOTO: t("Before and after are the same picture", "पहले और बाद की तस्वीर एक ही है", "पूर्वीचा व नंतरचा फोटो एकच आहे"),
    SAME_AS_CITIZEN_PHOTO: t("This is the citizen's own photo", "यह नागरिक की ही फ़ोटो है", "हा नागरिकाचाच फोटो आहे"),
    CROPPED_COPY: t("Looks like a cut-out of an earlier photo", "पुरानी फ़ोटो का कटा हिस्सा लगता है", "जुन्या फोटोचा कापलेला भाग वाटतो"),
    UNCLEAR_IMAGE: t("Image too plain or unclear to compare", "तुलना के लिए तस्वीर अस्पष्ट", "तुलनेसाठी फोटो अस्पष्ट"),
    LOCATION_MATCH: t("Location matches the complaint", "स्थान शिकायत से मेल खाता है", "ठिकाण तक्रारीशी जुळते"),
    LOCATION_FAR: t("Location is away from the complaint", "स्थान शिकायत से दूर है", "ठिकाण तक्रारीपासून दूर आहे"),
    LOCATION_MISSING: t("No location with this photo", "फ़ोटो के साथ स्थान नहीं", "फोटोसोबत ठिकाण नाही"),
    NO_COMPLAINT_PIN: t("The complaint has no map pin to compare", "शिकायत में नक्शा-पिन नहीं", "तक्रारीत नकाशा-पिन नाही"),
    TIME_AFTER_COMPLAINT: t("Taken after the complaint was filed", "शिकायत के बाद ली गई", "तक्रारीनंतर घेतला"),
    TAKEN_BEFORE_COMPLAINT: t("Taken before the complaint was filed", "शिकायत से पहले ली गई", "तक्रारीपूर्वी घेतला"),
    TIME_IN_FUTURE: t("Camera time is in the future", "कैमरे का समय भविष्य में है", "कॅमेऱ्याची वेळ भविष्यातील आहे"),
    TIME_MISSING: t("No capture time in the photo", "फ़ोटो में लेने का समय नहीं", "फोटोत घेतल्याची वेळ नाही"),
    NOT_CHECKED: t("This photo was not checked", "इस फ़ोटो की जाँच नहीं हुई", "या फोटोची तपासणी झाली नाही"),
    AI_SAME_PLACE: t("AI: appears to be the same place", "AI: वही जगह लगती है", "AI: तीच जागा वाटते"),
    AI_DIFFERENT_PLACE: t("AI: appears to be a different place", "AI: अलग जगह लगती है", "AI: वेगळी जागा वाटते"),
    AI_PLACE_UNCLEAR: t("AI: cannot tell if it is the same place", "AI: जगह स्पष्ट नहीं", "AI: जागा स्पष्ट नाही"),
    AI_REPAIR_VISIBLE: t("AI: the repair appears visible", "AI: मरम्मत दिखाई देती है", "AI: दुरुस्ती दिसते"),
    AI_NO_CHANGE: t("AI: the problem appears unchanged", "AI: समस्या पहले जैसी लगती है", "AI: समस्या तशीच वाटते"),
    AI_CHANGE_UNCLEAR: t("AI: cannot tell what changed", "AI: बदलाव स्पष्ट नहीं", "AI: बदल स्पष्ट नाही"),
  };
  return (text[code] ?? code) + away;
}

/** What matched, what looks suspicious and what is uncertain, with the officer's decision. */
export function EvidencePanel({ report, t }: { report: string; t: Copy }) {
  const [data, setData] = useState<Evidence | null>(null);
  const [turn, setTurn] = useState(0);
  const [comparing, setComparing] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const language = t("en", "hi", "mr");

  useEffect(() => {
    const ctrl = new AbortController();
    const load = async () => {
      const response = await send({ op: "view", report }, ctrl.signal);
      const view: Evidence | null = response.ok ? await response.json() : null;
      setData(view);
      if (view?.role !== "officer" || view.ai || !view.photos.some((p) => p.kind === "after")) return;
      setComparing(true);
      await send({ op: "assess", report, language }, ctrl.signal);
      const after = await send({ op: "view", report }, ctrl.signal);
      if (after.ok) setData(await after.json());
      setComparing(false);
    };
    load().catch(() => setComparing(false));
    return () => ctrl.abort();
  }, [report, turn, language]);

  if (!data?.photos.length) return null;

  const kindName = (kind: Photo["kind"]) =>
    kind === "before" ? t("Before", "पहले", "पूर्वी") : t("After", "बाद", "नंतर");
  const lines = [
    ...data.photos.flatMap((photo) =>
      (photo.checked ? photo.findings : [{ code: "NOT_CHECKED", level: "uncertain" as const }]).map((f) => ({
        level: f.level,
        text: `${kindName(photo.kind)}: ${findingText(t, f)}${
          f.code.startsWith("LOCATION") && photo.locationSource === "device"
            ? ` (${t("phone location at upload", "अपलोड के समय फ़ोन का स्थान", "अपलोडवेळचे फोनचे ठिकाण")})`
            : ""
        }`,
      })),
    ),
    ...(data.ai?.findings ?? []).map((f) => ({ level: f.level, text: findingText(t, f) })),
  ];
  const groups = [
    ["matched", t("Matched", "मेल खाता है", "जुळते"), "#165b50"],
    ["suspicious", t("Looks suspicious", "संदिग्ध", "संशयास्पद"), "#a43819"],
    ["uncertain", t("Uncertain", "अनिश्चित", "अनिश्चित"), "#8a5a00"],
  ] as const;

  async function accept(event: FormEvent) {
    event.preventDefault();
    setError("");
    const response = await send({ op: "accept", report, reason });
    if (!response.ok) {
      setError(t("Could not record the reason.", "कारण दर्ज नहीं हुआ।", "कारण नोंदवता आले नाही."));
      return;
    }
    setReason("");
    setTurn((value) => value + 1);
  }

  return (
    <section className="rv-guidance" aria-label={t("Repair evidence check", "मरम्मत प्रमाण जाँच", "दुरुस्ती पुरावा तपासणी")}>
      <h3>{t("Repair evidence check", "मरम्मत प्रमाण जाँच", "दुरुस्ती पुरावा तपासणी")}</h3>
      {groups.map(([level, title, color]) => {
        const items = lines.filter((line) => line.level === level);
        if (!items.length) return null;
        return (
          <div key={level} data-level={level}>
            <strong style={{ color }}>{title}</strong>
            <ul>
              {items.map((item) => (
                <li key={item.text}>{item.text}</li>
              ))}
            </ul>
          </div>
        );
      })}
      {comparing && <p role="status">{t("AI is comparing the photos…", "AI तस्वीरें देख रहा है…", "AI फोटो तपासत आहे…")}</p>}
      {data.ai?.summary && (
        <p>
          <strong>{t("What appears to have changed", "क्या बदला लगता है", "काय बदलले वाटते")}: </strong>
          {data.ai.summary}
        </p>
      )}
      <small>
        {t(
          "These checks do not prove that a repair happened or that anyone cheated.",
          "ये जाँच मरम्मत या धोखाधड़ी साबित नहीं करतीं।",
          "या तपासण्या दुरुस्ती किंवा फसवणूक सिद्ध करत नाहीत.",
        )}
      </small>
      {completionBlockers(data.photos).length > 0 && ["VERIFY", "APPEAL"].includes(data.stage) ? (
        <p role="alert">
          <strong>
            {t("These photos cannot complete the case.", "इन फ़ोटो से मामला पूरा नहीं हो सकता।", "या फोटोंवर प्रकरण पूर्ण करता येत नाही.")}
          </strong>{" "}
          {t(
            "Send it back for rework. The worker must take new photos with the app camera at the site.",
            "इसे दोबारा काम के लिए लौटाएँ। कर्मचारी को स्थल पर ऐप के कैमरे से नए फ़ोटो लेने होंगे।",
            "पुन्हा कामासाठी परत पाठवा. कर्मचाऱ्याने स्थळी ॲपच्या कॅमेऱ्याने नवीन फोटो घेणे आवश्यक आहे.",
          )}
        </p>
      ) : data.decision ? (
        <p>
          <strong>{t("Accepted by", "स्वीकार किया", "स्वीकारले")} {data.decision.reviewer}: </strong>
          {data.decision.reason}
        </p>
      ) : (
        data.doubtful &&
        data.role === "officer" &&
        ["VERIFY", "APPEAL"].includes(data.stage) && (
          <form className="rv-form" onSubmit={accept}>
            <div role="alert">
              <p>
                {t(
                  "Completion is on hold. Ask for more evidence, or record why you accept it. Reason for the hold:",
                  "पूर्णता रुकी है। और प्रमाण माँगें, या स्वीकार करने का कारण लिखें। रोकने का कारण:",
                  "पूर्णता थांबली आहे. अधिक पुरावा मागा, किंवा स्वीकारण्याचे कारण लिहा. थांबवण्याचे कारण:",
                )}
              </p>
              <ul>
                {lines.filter((line) => line.level !== "matched").map((line) => (
                  <li key={line.text}>{line.text}</li>
                ))}
              </ul>
            </div>
            <label>
              {t("Reason for accepting", "स्वीकार करने का कारण", "स्वीकारण्याचे कारण")}
              <textarea value={reason} minLength={5} maxLength={500} required onChange={(e) => setReason(e.target.value)} />
            </label>
            <button disabled={reason.trim().length < 5}>{t("Record reason", "कारण दर्ज करें", "कारण नोंदवा")}</button>
          </form>
        )
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
