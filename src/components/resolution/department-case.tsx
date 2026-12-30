"use client";
/** The department's one job on a new case: put a field worker on it, in one step. */
import { useRef, useState } from "react";
import { api, explain, type Copy, type Membership, type Row } from "./model";
import { staffName } from "./staff-copy";

/** Stages the banner headline covers; anything else falls back to the stage name. */
export function departmentHeadline(t: Copy, row: Row, fallback: string, person?: string): string {
  const who = person ? staffName(t, person) : t("the field worker", "कर्मचारी", "कर्मचारी");
  switch (row.stage) {
    case "ASSIGNED": return t("New case. Send it to a field worker.", "नया मामला। कर्मचारी को भेजें।", "नवीन प्रकरण. कर्मचाऱ्याकडे पाठवा.");
    case "ACKNOWLEDGED": return t("Accepted. Pick a field worker.", "स्वीकृत। कर्मचारी चुनें।", "स्वीकारले. कर्मचारी निवडा.");
    case "BLOCKED": return t("Work is blocked. Help or reassign.", "काम रुका है। मदद करें या फिर सौंपें।", "काम थांबले आहे. मदत करा किंवा पुन्हा द्या.");
    case "ALLOCATED": return t(`Waiting for ${who} to start`, `${who} के काम शुरू करने की प्रतीक्षा`, `${who} ने काम सुरू करण्याची प्रतीक्षा`);
    case "STARTED": return t(`${who} is working on it`, `${who} काम कर रहे हैं`, `${who} काम करत आहेत`);
    case "RETURNED": return t(`Sent back to ${who} to redo`, `${who} को दोबारा काम के लिए लौटाया`, `${who} कडे पुन्हा कामासाठी पाठवले`);
    case "VERIFY": return t("With the officer to check the proof", "अधिकारी प्रमाण जाँच रहे हैं", "अधिकारी पुरावा तपासत आहेत");
    case "RESPONSE": return t("Waiting for the citizen to reply", "नागरिक के उत्तर की प्रतीक्षा", "नागरिकाच्या प्रतिसादाची प्रतीक्षा");
    case "CLOSED": return t("Case closed", "मामला बंद", "प्रकरण बंद");
    default: return fallback;
  }
}

interface AssignWorkerProps {
  t: Copy;
  row: Row;
  /** Permitted field workers, least busy first. */
  workers: readonly Membership[];
  loads: Readonly<Record<string, number>>;
  /** Whether this kind of problem is proved with before and after photos. */
  photos: boolean;
  done: () => void;
  dirty: (flag: boolean) => void;
  /** Opens the "return to officer" form for a case not yet accepted. */
  decline: () => void;
}

export function AssignWorker({ t, row, workers, loads, photos, done, dirty, decline }: AssignWorkerProps) {
  const [picked, pick] = useState("");
  const [note, setNote] = useState("");
  const [site, setSite] = useState("");
  const [relation, setRelation] = useState("NEW");
  /** The revision after accepting, kept when assigning then failed so a retry does not accept twice. */
  const [accepted, setAccepted] = useState<number>();
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const keys = useRef<{ accept?: string; assign?: string }>({});

  const worker = workers.some((w) => w.id === picked) ? picked : (workers[0]?.id ?? "");
  const mustAccept = row.stage === "ASSIGNED" && accepted === undefined;
  const needSite = !row.job && row.category === "C007" && row.department === "D003" && !row.protected;
  const needNote = needSite && relation === "REINSPECT";
  const shown = showAll ? workers : workers.filter((w, i) => i < 4 || w.id === worker);
  const changed = () => {
    keys.current = {};
    dirty(true);
  };

  const ready = [
    t("Check the site first and report what you find.", "पहले स्थल जाँचें और बताएँ क्या मिला।", "आधी जागा तपासा व काय आढळले ते कळवा."),
    t("Make the spot safe first.", "पहले स्थान को सुरक्षित करें।", "आधी जागा सुरक्षित करा."),
    ...(photos ? [t("Take before and after photos.", "पहले और बाद के फोटो लें।", "आधीचे आणि नंतरचे फोटो घ्या.")] : []),
    t("Finish before the due date.", "समय सीमा से पहले पूरा करें।", "मुदतीपूर्वी पूर्ण करा."),
  ];
  const lines = note.split("\n").filter(Boolean);
  const toggle = (line: string) => {
    changed();
    setNote((lines.includes(line) ? lines.filter((x) => x !== line) : [...lines, line]).join("\n").slice(0, 800));
  };

  async function send() {
    if (busy || !worker) return;
    setBusy(true);
    setError("");
    let revision = accepted ?? row.revision;
    let tookOn = accepted !== undefined;
    try {
      if (mustAccept) {
        keys.current.accept ??= crypto.randomUUID();
        const result = await api<{ revision?: number }>({
          op: "command", report: row.report, revision, key: keys.current.accept, action: "ACCEPT", note: "",
        });
        revision = result.revision ?? revision + 1;
        tookOn = true;
        setAccepted(revision);
      }
      keys.current.assign ??= crypto.randomUUID();
      await api({
        op: "command", report: row.report, revision, key: keys.current.assign, action: "ALLOCATE",
        note, worker, ...(needSite ? { site, relation } : {}),
      });
      dirty(false);
      done();
    } catch (e) {
      // The general message says nothing was saved, which is wrong once the case is accepted.
      setError(tookOn && row.stage === "ASSIGNED"
        ? t("The case is accepted, but the worker was not assigned. Press Assign to try again.",
            "मामला स्वीकृत हो गया, पर कर्मचारी नियुक्त नहीं हुआ। फिर से सौंपें।",
            "प्रकरण स्वीकारले, पण कर्मचारी नेमला गेला नाही. पुन्हा सोपवा.")
        : explain(e, t));
    } finally {
      setBusy(false);
    }
  }

  if (!workers.length) {
    return <>
      <p role="status">{t("No field worker is available. Ask the administrator.", "कोई कर्मचारी उपलब्ध नहीं। प्रशासक से कहें।", "कर्मचारी उपलब्ध नाही. प्रशासकाला सांगा.")}</p>
      {mustAccept && <div className="rv-flex">
        <button type="button" data-action="RETURN" onClick={decline}>{t("Return to officer", "अधिकारी को लौटाएँ", "अधिकाऱ्याकडे परत पाठवा")}</button>
      </div>}
    </>;
  }

  return (
    <form className="oc-assign" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <fieldset>
        <legend>{t("Field worker", "क्षेत्र कर्मचारी", "क्षेत्र कर्मचारी")}</legend>
        {shown.map((w) => <label key={w.id} className="oc-worker">
          <input type="radio" name="worker" value={w.id} data-worker={w.person} checked={worker === w.id}
            onChange={() => { pick(w.id); changed(); }} />
          <span><b>{staffName(t, w.person)}</b>
            <small>{t(`${loads[w.id]} active jobs`, `${loads[w.id]} सक्रिय काम`, `${loads[w.id]} सक्रिय कामे`)}</small></span>
          {w.id === workers[0]?.id && <span className="oc-chip" data-tone="ok">{t("Least busy", "सबसे कम काम", "सर्वात कमी काम")}</span>}
          {w.id === row.worker && <span className="oc-chip">{t("Current", "अभी नियुक्त", "सध्या नियुक्त")}</span>}
        </label>)}
        {workers.length > shown.length && <button type="button" onClick={() => setShowAll(true)}>
          {t(`Show all ${workers.length}`, `सभी ${workers.length} दिखाएँ`, `सर्व ${workers.length} दाखवा`)}</button>}
      </fieldset>
      {needSite && <>
        <label>{t("Confirmed landmark and entrance", "सटीक स्थान", "नेमके ठिकाण")}
          <input name="site" required minLength={2} maxLength={100} value={site}
            onChange={(e) => { setSite(e.target.value); changed(); }} /></label>
        <label>{t("Site decision", "स्थान निर्णय", "स्थळ निर्णय")}
          <select name="relation" value={relation} onChange={(e) => { setRelation(e.target.value); changed(); }}>
            <option value="NEW">{t("Separate job", "अलग कार्य", "स्वतंत्र काम")}</option>
            <option value="SHARE">{t("Same site and active crew", "वही स्थान और दल", "तेच ठिकाण आणि पथक")}</option>
            <option value="RECUR">{t("Returned after verified cleanup", "सफाई के बाद फिर आया", "सफाईनंतर पुन्हा आले")}</option>
            <option value="REINSPECT">{t("Reinspection", "दोबारा जाँच", "पुन्हा तपासणी")}</option>
          </select></label>
      </>}
      <div className="oc-ready" role="group" aria-label={t("Ready-made instructions", "तैयार निर्देश", "तयार सूचना")}>
        {ready.map((line) => <button type="button" key={line} aria-pressed={lines.includes(line)} onClick={() => toggle(line)}>{line}</button>)}
      </div>
      <label>{t("Instructions to the worker", "कर्मचारी के लिए निर्देश", "कर्मचाऱ्यासाठी सूचना")}{needNote ? " *" : ""}
        <textarea name="note" rows={3} maxLength={800} required={needNote} value={note}
          onChange={(e) => { setNote(e.target.value); changed(); }} /></label>
      <div className="rv-flex">
        <button className="rv-primary" data-action="ALLOCATE" disabled={busy || !worker || (needNote && !note.trim())}>
          {busy ? "…"
            : mustAccept ? t("Accept and assign", "स्वीकारें और सौंपें", "स्वीकारा आणि सोपवा")
            : row.worker ? t("Assign again", "फिर सौंपें", "पुन्हा सोपवा")
            : t("Assign", "सौंपें", "सोपवा")}
        </button>
        {mustAccept && <button type="button" data-action="RETURN" disabled={busy} onClick={decline}>
          {t("Not our job? Return to officer", "हमारा काम नहीं? अधिकारी को लौटाएँ", "आपले काम नाही? अधिकाऱ्याकडे परत पाठवा")}</button>}
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
