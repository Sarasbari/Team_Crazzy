"use client";
/** The field worker's job sheet: where to go, what to do, what proof to take, then finish. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Camera, Check, CircleStop, Mic, Navigation, Ruler, Volume2 } from "lucide-react";
import { CameraPick, type Shot } from "@/components/camera/camera";
import { useVoiceRecorder } from "@/components/citizen/use-voice-recorder";
import { farFromSpot } from "@/lib/engines/capture";
import { instructionLines, jobStep, jobSteps, metersBetween, type JobStep } from "@/lib/engines/work-job";
import { caseHeading } from "@/lib/i18n/catalog";
import type { ChecklistState } from "@/lib/services/work-checklist";
import { api, explain, word, type Copy, type Row } from "./model";
import { DueChip, placeLabel } from "./officer-case";
import { SiteView } from "./site";

const ACTIVE = new Set(["ALLOCATED", "STARTED", "BLOCKED", "RETURNED"]);

/** The department's instructions as a checklist; the worker ticks, the department watches. */
export function Checklist({ t, row, editable }: { t: Copy; row: Row; editable: boolean }) {
  const list = instructionLines(row.instructions);
  const [done, setDone] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const count = list.lines.length;

  useEffect(() => {
    if (!count) return;
    const controller = new AbortController();
    api<ChecklistState>({ op: "checklist", report: row.report }, undefined, controller.signal)
      .then((state) => { if (!controller.signal.aborted) setDone(state.done); })
      .catch(() => undefined); // The instructions still show; only earlier ticks are missing.
    return () => controller.abort();
  }, [row.report, list.since, count]);

  if (!count) return null;

  async function toggle(index: number) {
    const before = done;
    const next = before.includes(index) ? before.filter((i) => i !== index) : [...before, index];
    setDone(next);
    setBusy(true);
    setError("");
    try {
      const state = await api<ChecklistState>({ op: "tick", report: row.report, since: list.since, done: next });
      setDone(state.done);
    } catch (e) {
      setDone(before);
      setError(explain(e, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className="wk-list">
      <legend>{editable ? t("To do", "करने के काम", "करायची कामे") : t("Worker’s checklist", "कर्मचारी की जाँच सूची", "कर्मचाऱ्याची तपासणी यादी")}
        <small> · {t(`${done.length} of ${count} done`, `${count} में से ${done.length} पूरे`, `${count} पैकी ${done.length} पूर्ण`)}</small>
      </legend>
      {list.lines.map((line, index) => (
        <label key={index} data-done={done.includes(index)}>
          <input type="checkbox" checked={done.includes(index)} disabled={!editable || busy} onChange={() => void toggle(index)} />
          <span dir="auto">{line}</span>
        </label>
      ))}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}

const READY_REASONS = (t: Copy) => [
  t("The road or access is blocked.", "रास्ता बंद है।", "रस्ता बंद आहे."),
  t("I need material or equipment.", "सामान या औज़ार चाहिए।", "साहित्य किंवा अवजार हवे."),
  t("I cannot find the spot.", "जगह नहीं मिल रही।", "ठिकाण सापडत नाही."),
  t("It is unsafe to work here.", "यहाँ काम करना सुरक्षित नहीं।", "येथे काम करणे सुरक्षित नाही."),
  t("This is not our department’s work.", "यह हमारे विभाग का काम नहीं।", "हे आमच्या विभागाचे काम नाही."),
];

/** Fills the note without typing: ready reasons when stuck, and speech in any of the three languages. */
export function NoteHelpers({ t, blocked, note, change }: { t: Copy; blocked: boolean; note: string; change: (value: string) => void }) {
  const lang = t("en", "hi", "mr") as "en" | "hi" | "mr";
  const voice = useVoiceRecorder({
    lang,
    errMicDenied: t("Microphone unavailable. Type instead.", "माइक उपलब्ध नहीं। लिखें।", "माइक उपलब्ध नाही. लिहा."),
    onTranscript: (spoken) => change((note.trim() ? note.trim() + " " : "") .concat(spoken).slice(0, 800)),
  });
  return (
    <div className="wk-helpers">
      {blocked && <div className="oc-ready" role="group" aria-label={t("Ready reasons", "तैयार कारण", "तयार कारणे")}>
        {READY_REASONS(t).map((reason) => <button type="button" key={reason} aria-pressed={note === reason} onClick={() => change(reason)}>{reason}</button>)}
      </div>}
      <button type="button" className="wk-speak" disabled={voice.transcribing || voice.phase === "requesting_mic"}
        onClick={() => void voice.toggleVoiceRecording()}>
        {voice.recording ? <CircleStop size={18} aria-hidden="true" /> : <Mic size={18} aria-hidden="true" />}
        {voice.recording ? t("Stop", "रोकें", "थांबा") + " · " + voice.recordSeconds + "s"
          : voice.transcribing ? t("Typing what you said…", "आपकी बात लिख रहे हैं…", "तुम्ही बोललेले लिहित आहोत…")
          : blocked ? t("Speak the reason", "कारण बोलें", "कारण बोला") : t("Speak what you did", "क्या किया, बोलें", "काय केले ते बोला")}
      </button>
      {voice.voiceError && <p role="alert">{voice.voiceError}</p>}
    </div>
  );
}

function ReadAloud({ t, text }: { t: Copy; text: string }) {
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => () => window.speechSynthesis?.cancel(), []);
  function toggle() {
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    if (speaking) return setSpeaking(false);
    const speech = new SpeechSynthesisUtterance(text);
    speech.lang = t("en-IN", "hi-IN", "mr-IN");
    speech.onend = () => setSpeaking(false);
    speech.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(speech);
    setSpeaking(true);
  }
  return <button type="button" aria-pressed={speaking} onClick={toggle}>
    {speaking ? <CircleStop size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
    {speaking ? t("Stop", "रोकें", "थांबा") : t("Read aloud", "पढ़कर सुनाएँ", "वाचून दाखवा")}
  </button>;
}

const mapSearch = (query: string) => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(query);

/** Directions by the written address, then by the citizen's pin once the worker asks how far it is. */
function Travel({ t, row, place }: { t: Copy; row: Row; place: string }) {
  const [distance, setDistance] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  async function measure() {
    setBusy(true);
    setDistance("");
    try {
      const site = await api<{ latitude?: number | null; longitude?: number | null }>({ op: "site_view", report: row.report });
      const { latitude, longitude } = site;
      if (latitude == null || longitude == null) {
        setDistance(t("The citizen did not share a map pin.", "नागरिक ने नक्शे पर स्थान नहीं दिया।", "नागरिकाने नकाशावर ठिकाण दिले नाही."));
        return;
      }
      setPin(latitude + "," + longitude);
      const here = await new Promise<GeolocationPosition>((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 10000 }));
      const meters = metersBetween(here.coords, { latitude, longitude });
      const away = meters < 1000 ? meters + " m" : (meters / 1000).toFixed(1) + " km";
      setDistance(t(`About ${away} in a straight line from the citizen’s pin.`,
        `नागरिक के चिह्न से सीधी दूरी लगभग ${away}।`, `नागरिकाच्या खुणेपासून सरळ अंतर सुमारे ${away}.`));
    } catch {
      setDistance(t("Your location is unavailable. Use Directions.", "आपका स्थान उपलब्ध नहीं। रास्ता देखें।", "तुमचे ठिकाण उपलब्ध नाही. मार्ग पहा."));
    } finally {
      setBusy(false);
    }
  }
  return <>
    <div className="rv-flex">
      {(pin || place) && <a className="wk-directions" target="_blank" rel="noreferrer" href={mapSearch(pin || place + ", Nanded, Maharashtra")}>
        <Navigation size={18} aria-hidden="true" />{t("Directions", "रास्ता", "मार्ग")}</a>}
      {row.hasSite && <button type="button" disabled={busy} onClick={() => void measure()}>
        <Ruler size={16} aria-hidden="true" />{busy ? "…" : t("How far am I?", "मैं कितनी दूर हूँ?", "मी किती दूर आहे?")}</button>}
    </div>
    {distance && <p role="status" className="oc-quiet">{distance}</p>}
  </>;
}

interface WorkerPhotoProps {
  t: Copy;
  row: Row;
  kind: string;
  /** The picture waiting to be confirmed. */
  image: string;
  /** Facts from the camera; absent until a shot is taken. */
  shot?: Omit<Shot, "image">;
  shoot: (shot: Shot) => void;
}

/** Takes the before or after photo with the camera, and says when and how close it was taken. */
export function WorkerPhoto({ t, row, kind, image, shot, shoot }: WorkerPhotoProps) {
  const [ghost, setGhost] = useState<string>();
  const [spot, setSpot] = useState<{ latitude?: number | null; longitude?: number | null }>();
  const before = kind === "after" ? row.photos?.find((photo) => photo.kind === "before")?.id : undefined;

  useEffect(() => {
    if (!before) return;
    const controller = new AbortController();
    api<{ image: string }>({ op: "image", report: row.report, image: before }, undefined, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setGhost("data:image/jpeg;base64," + data.image); })
      .catch(() => undefined); // The camera still works without the overlay.
    return () => controller.abort();
  }, [before, row.report]);

  const pinned = row.hasSite && !row.protected;
  useEffect(() => {
    if (!pinned) return;
    const controller = new AbortController();
    api<{ latitude?: number | null; longitude?: number | null }>({ op: "site_view", report: row.report }, undefined, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setSpot(data); })
      .catch(() => undefined); // Only the distance line is missing.
    return () => controller.abort();
  }, [pinned, row.report]);

  const location = shot?.location;
  const meters = location && spot?.latitude != null && spot.longitude != null
    ? metersBetween(location, { latitude: spot.latitude, longitude: spot.longitude })
    : undefined;
  const time = shot && new Date(shot.takenAt).toLocaleTimeString(t("en-IN", "hi-IN", "mr-IN"), { hour: "numeric", minute: "2-digit" });

  return (
    <div className="wk-helpers">
      <CameraPick key={kind} t={t} autoOpen={!image} locate={!row.protected} ghost={before ? ghost : undefined}
        label={image ? t("Retake photo", "फोटो फिर लें", "फोटो पुन्हा घ्या") : t("Open camera", "कैमरा खोलें", "कॅमेरा उघडा")}
        shoot={shoot} />
      {image && shot && <p role="status">
        {t("Taken", "लिया गया", "घेतला")} {time}
        {location
          ? " · ±" + Math.round(location.accuracy) + " m"
          : !row.protected && " · " + t("no location", "स्थान नहीं", "ठिकाण नाही")}
        {meters !== undefined && " · " + t(`${meters} m from the complaint spot`, `शिकायत की जगह से ${meters} मी`, `तक्रारीच्या ठिकाणापासून ${meters} मी`)}
      </p>}
      {meters !== undefined && farFromSpot(meters, location?.accuracy) && <p className="wk-alert">
        {t("This is far from the complaint spot. Retake it at the site, or say why in your note.",
          "यह शिकायत की जगह से दूर है। स्थल पर फिर लें, या कारण लिखें।",
          "हे तक्रारीच्या ठिकाणापासून दूर आहे. स्थळी पुन्हा घ्या, किंवा कारण लिहा.")}
      </p>}
    </div>
  );
}

interface WorkerCardProps {
  t: Copy;
  row: Row;
  member: string;
  now: number;
  late: number;
  /** Whether this kind of problem is proved with before and after photos. */
  photos: boolean;
  /** Actions the worker may take on this case now. */
  actions: readonly string[];
  busy: boolean;
  /** The open confirmation form, when an action is being completed. */
  form: ReactNode;
  error: string;
  start: () => void;
  begin: (action: string, photo?: "before" | "after") => void;
  proof: ReactNode;
  checks: ReactNode;
  details: ReactNode;
  guide: ReactNode;
}

export function WorkerCard({ t, row, member, now, late, photos, actions, busy, form, error, start, begin, proof, checks, details, guide }: WorkerCardProps) {
  const taken = row.photos?.map((photo) => photo.kind) ?? [];
  const steps = jobSteps(photos);
  const current = jobStep(row.stage, photos, taken);
  const [picked, pick] = useState<JobStep>();
  const open = picked && steps.includes(picked as Exclude<JobStep, "done">) ? picked : current;
  const place = placeLabel(row.location);
  const lines = instructionLines(row.instructions).lines;
  const officer = row.instructions?.find((item) => item.action === "ASSIGN")?.note;
  const rework = row.instructions?.find((item) => ["REWORK", "SEND_BACK", "REINSPECT"].includes(item.action));
  const editable = row.worker === member && ACTIVE.has(row.stage);
  const names: Record<Exclude<JobStep, "done">, string> = {
    go: t("Go", "पहुँचें", "पोहोचा"),
    before: t("Before", "पहले", "आधी"),
    fix: t("Do the work", "काम करें", "काम करा"),
    finish: t("Finish", "पूरा करें", "पूर्ण करा"),
  };
  const reached = (step: Exclude<JobStep, "done">) =>
    current === "done" || steps.indexOf(step) < steps.indexOf(current as Exclude<JobStep, "done">);
  const spoken = [caseHeading(t, row), place, officer, ...lines].filter(Boolean).join(". ");
  const formRef = useRef<HTMLDivElement>(null);
  const confirming = Boolean(form);
  useEffect(() => { if (confirming) formRef.current?.scrollIntoView({ block: "nearest" }); }, [confirming]);
  // Retake or add a photo when the big button is not already asking for that one.
  const extraKind = open === "before" ? "before" : open === "fix" || taken.includes("before") ? "after" : "before";
  const extra = actions.includes("PHOTO") && !form && open !== "go" && (current === "finish" || (current === "fix" && open === "before"));
  const checklist = <Checklist key={row.report + row.revision} t={t} row={row} editable={editable} />;

  const primary = current === "go" && actions.includes("START")
    ? <button type="button" data-action="START" className="rv-primary" disabled={busy} onClick={start}>{t("Start work", "काम शुरू करें", "काम सुरू करा")}</button>
    : (current === "before" || current === "fix") && actions.includes("PHOTO")
      ? <button type="button" data-action="PHOTO" className="rv-primary" disabled={busy} onClick={() => begin("PHOTO", current === "before" ? "before" : "after")}>
          <Camera size={18} aria-hidden="true" />{current === "before" ? t("Take before photo", "पहले का फोटो लें", "आधीचा फोटो घ्या") : t("Take after photo", "बाद का फोटो लें", "नंतरचा फोटो घ्या")}</button>
      : actions.includes("SUBMIT")
        ? <button type="button" data-action="SUBMIT" className="rv-primary" disabled={busy} onClick={() => begin("SUBMIT")}>{t("Finish and send", "पूरा करके भेजें", "पूर्ण करून पाठवा")}</button>
        : null;

  return (
    <section className="rv-card rv-detail oc wk" aria-label={t("Work order", "कार्य आदेश", "कामाचा आदेश")}>
      <div className="oc-top">
        <span><code>{row.report}</code> <span className="rv-status">{word(t, row.stage)}</span></span>
        <DueChip row={row} late={late} now={now} t={t} />
      </div>
      <h2>{caseHeading(t, row)}</h2>
      <div className="rv-flex"><ReadAloud t={t} text={spoken} /></div>

      {row.stage === "BLOCKED" && row.note && <p className="wk-alert"><b>{t("You reported", "आपने बताया", "तुम्ही कळवले")}</b> · <span dir="auto">{row.note}</span></p>}
      {(row.stage === "RETURNED" || row.disputed) && rework && <p className="wk-alert"><b>{t("Sent back", "लौटाया गया", "परत पाठवले")}</b> · <span dir="auto">{rework.note}</span></p>}
      {row.protected && <p role="note">{t("Protected referral. Use the approved specialist channel. Do not attach identifying evidence.", "सुरक्षित मामला। निजी जानकारी न जोड़ें।", "संरक्षित प्रकरण. वैयक्तिक माहिती देऊ नका.")}</p>}

      {current === "done"
        ? <p className={row.stage === "VERIFY" ? "wk-done p9-stamp" : "wk-done"} role="status"><Check size={18} aria-hidden="true" />{row.stage === "CLOSED" ? t("Case closed", "मामला बंद", "प्रकरण बंद") : t("Sent to the officer. Nothing more to do now.", "अधिकारी को भेजा। अभी कुछ नहीं करना।", "अधिकाऱ्याकडे पाठवले. आता काही करायचे नाही.")}</p>
        : <ol className="wk-steps">
            {steps.map((step, index) => <li key={step} data-state={step === current ? "current" : reached(step) ? "done" : "next"}>
              <button type="button" aria-expanded={open === step} onClick={() => pick(step)}>
                <b>{reached(step) ? <Check size={14} aria-hidden="true" /> : index + 1}</b>{names[step]}
              </button>
            </li>)}
          </ol>}

      {open === "go" && <div className="wk-panel">
        <p className="wk-place" dir="auto">{place || t("Place not given", "स्थान नहीं बताया", "ठिकाण सांगितले नाही")}</p>
        {!row.protected && <Travel key={row.report} t={t} row={row} place={place} />}
        {row.hasSite && !row.protected && <div>
          <h3>{t("What to look for", "क्या देखना है", "काय शोधायचे")}</h3>
          <SiteView report={row.report} t={t} />
        </div>}
        {row.description && <blockquote dir="auto">{row.description}</blockquote>}
        <small>{t("Citizen’s identity is hidden.", "नागरिक की पहचान गोपनीय है।", "नागरिकाची ओळख गोपनीय आहे.")}</small>
        {officer && <p><b>{t("Officer’s note", "अधिकारी की टिप्पणी", "अधिकाऱ्यांची टीप")}</b> · <span dir="auto">{officer}</span></p>}
        {checklist}
      </div>}
      {open === "before" && <div className="wk-panel">
        <p>{taken.includes("before")
          ? t("Before photo added.", "पहले का फोटो जुड़ गया।", "आधीचा फोटो जोडला.")
          : t("Take one photo before you touch anything.", "कुछ भी छूने से पहले एक फोटो लें।", "काहीही हलवण्यापूर्वी एक फोटो घ्या.")}</p>
      </div>}
      {open === "fix" && <div className="wk-panel">
        {photos && <p>{t("Do the repair, then take the after photo from the same spot.", "मरम्मत करें, फिर उसी जगह से बाद का फोटो लें।", "दुरुस्ती करा, मग त्याच जागेवरून नंतरचा फोटो घ्या.")}</p>}
        {checklist}
        {!lines.length && !photos && <p>{t("Do the work, then finish.", "काम करें, फिर पूरा करें।", "काम करा, मग पूर्ण करा.")}</p>}
      </div>}
      {open === "finish" && <div className="wk-panel">
        <p>{t("Say or type what you did. It goes to the officer to check.", "क्या किया, बोलें या लिखें। अधिकारी जाँचेंगे।", "काय केले ते बोला किंवा लिहा. अधिकारी तपासतील.")}</p>
      </div>}

      {extra && <div className="rv-flex">
        <button type="button" data-action="PHOTO" disabled={busy} onClick={() => begin("PHOTO", extraKind)}>
          <Camera size={16} aria-hidden="true" />{taken.includes(extraKind)
            ? t("Add another photo", "एक और फोटो जोड़ें", "आणखी एक फोटो जोडा")
            : t("Add a photo (optional)", "फोटो जोड़ें (वैकल्पिक)", "फोटो जोडा (ऐच्छिक)")}</button>
      </div>}
      {proof}
      {checks}
      <div ref={formRef}>{form}</div>
      {error && <p role="alert">{error}</p>}

      {!form && (primary || actions.includes("BLOCK")) && <div className="wk-bar">
        {primary}
        {actions.includes("BLOCK") && <button type="button" data-action="BLOCK" disabled={busy} onClick={() => begin("BLOCK")}>{t("I’m stuck", "अटक गया हूँ", "अडचण आहे")}</button>}
      </div>}

      {details}
      {guide}
    </section>
  );
}
