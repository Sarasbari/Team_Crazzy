"use client";
import { useEffect, useState, type FormEvent } from "react";

import { publicLabel } from "../citizen/public-label";
import { trainingHeaders, type Catalog, type Copy } from "./model";

interface Step {
  at: string;
  actor: string;
  action: string;
  from: string | null;
  to: string | null;
  note: string | null;
}

interface LinkedTask {
  id: string;
  report: string;
  department: string;
  title: string;
  due: string;
  required: boolean;
  state: "OPEN" | "ACTIVE" | "DONE" | "FROZEN" | "CANCELLED";
  revision: number;
  ready: boolean;
  waitingFor: string[];
  senior: string | null;
  history: Step[];
}

interface Listing {
  role: string;
  level: string;
  seniorNamed: boolean;
  tasks: LinkedTask[];
}

const send = (body: Record<string, unknown>, signal?: AbortSignal) =>
  fetch("/api/v1/resolution/tasks", {
    method: "POST",
    signal,
    headers: { "content-type": "application/json", ...trainingHeaders() },
    body: JSON.stringify(body),
  });

const stateText = (t: Copy, task: LinkedTask): string =>
  task.state === "DONE"
    ? t("Done", "पूरा", "पूर्ण")
    : task.state === "CANCELLED"
      ? t("Cancelled", "रद्द", "रद्द")
    : task.state === "FROZEN"
      ? `${t("Stopped: waiting for a decision", "रुका: निर्णय की प्रतीक्षा", "थांबले: निर्णयाची प्रतीक्षा")} ${task.senior ?? ""}`
      : !task.ready
        ? `${t("Waiting for", "प्रतीक्षा", "प्रतीक्षेत")}: ${task.waitingFor.join(", ")}`
        : task.state === "ACTIVE"
          ? t("In progress", "काम जारी", "काम सुरू")
          : t("Can start", "शुरू हो सकता है", "सुरू करता येईल");

const stepText = (t: Copy, action: string): string =>
  ({
    ADDED: t("Added", "जोड़ा", "जोडले"),
    STARTED: t("Started", "शुरू", "सुरू"),
    PROGRESS: t("Work note", "काम की टिप्पणी", "कामाची नोंद"),
    DONE: t("Done", "पूरा", "पूर्ण"),
    TRANSFERRED: t("Sent", "भेजा", "पाठवले"),
    LOOP_STOPPED: t("Loop stopped", "चक्कर रोका", "फेरा थांबवला"),
    CANCELLED: t("Cancelled", "रद्द", "रद्द"),
    SENIOR_DECIDED: t("Senior officer decided", "वरिष्ठ अधिकारी का निर्णय", "वरिष्ठ अधिकाऱ्याचा निर्णय"),
  })[action] ?? action;

/**
 * With a report: that case's tasks, and the officer can add more.
 * Without: a department's own tasks, or the officer's stopped hand-offs.
 */
export function LinkedTasks({ report, t, catalog }: { report: string | null; t: Copy; catalog: Catalog }) {
  const [list, setList] = useState<Listing | null>(null);
  const [turn, setTurn] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(() => crypto.randomUUID());

  useEffect(() => {
    const ctrl = new AbortController();
    send({ op: "list", report }, ctrl.signal)
      .then((response) => (response.ok ? response.json() : null))
      .then((data: Listing | null) => setList(data))
      .catch(() => {});
    return () => ctrl.abort();
  }, [report, turn]);

  if (!list) return null;
  const officer = list.role === "officer";
  if (!list.tasks.length && !(officer && report)) return null;
  const dept = (id: string) => publicLabel(t, id);
  const open = list.tasks.filter((task) => task.required && task.state !== "DONE" && task.state !== "CANCELLED").length;

  async function run(body: Record<string, unknown>): Promise<boolean> {
    setBusy(true);
    setError("");
    try {
      const response = await send(body);
      if (response.ok) return true;
      setError(
        response.status === 409
          ? t("This task changed. Try again.", "कार्य बदल गया। फिर कोशिश करें।", "काम बदलले. पुन्हा प्रयत्न करा.")
          : response.status === 403
            ? t("You are not allowed to do this.", "आपको अनुमति नहीं है।", "तुम्हाला परवानगी नाही.")
            : t("Not allowed right now. Check the dates, note and what it waits for.", "अभी नहीं हो सकता। तारीख, टिप्पणी और प्रतीक्षा जाँचें।", "आत्ता करता येत नाही. तारीख, नोंद आणि प्रतीक्षा तपासा."),
      );
      return false;
    } finally {
      setBusy(false);
      setTurn((n) => n + 1);
    }
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const done = await run({
      op: "add",
      report,
      key,
      department: data.get("department"),
      title: data.get("title"),
      due: new Date(String(data.get("due"))).toISOString(),
      required: data.get("required") === "on",
      after: data.getAll("after"),
    });
    if (done) {
      form.reset();
      setKey(crypto.randomUUID());
    }
  }

  /** One form per task; the pressed button names the action. */
  async function act(event: FormEvent<HTMLFormElement>, task: LinkedTask) {
    event.preventDefault();
    const form = event.currentTarget;
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
    const data = new FormData(form);
    const note = String(data.get("note") ?? "").trim();
    const target = String(data.get("department") ?? "");
    const done = await run({
      op: "act",
      task: task.id,
      revision: task.revision,
      action,
      ...(note ? { note } : {}),
      ...(target && (action === "TRANSFER" || action === "RESOLVE") ? { department: target } : {}),
    });
    if (done) form.reset();
  }

  const departments = (
    <>
      <option value="">{t("Choose a department", "विभाग चुनें", "विभाग निवडा")}</option>
      {catalog.departments.map((d) => <option key={d.id} value={d.id}>{dept(d.id)}</option>)}
    </>
  );

  return (
    <section className="rv-card" aria-busy={busy}>
      <h3>
        {report
          ? t("Linked tasks", "जुड़े कार्य", "जोडलेली कामे")
          : officer
            ? t("Stopped hand-offs", "रुके हुए कार्य", "थांबलेली हस्तांतरणे")
            : t("Department tasks", "विभाग के कार्य", "विभागाची कामे")}
      </h3>
      {report && open > 0 && (
        <p>{t("The case stays open. Required tasks left:", "मामला खुला रहेगा। बाकी ज़रूरी कार्य:", "प्रकरण खुले राहील. उरलेली आवश्यक कामे:")} {open}</p>
      )}
      {error && <p role="alert">{error}</p>}
      {list.tasks.map((task) => {
        const mine = list.role === "department" && (task.state === "OPEN" || task.state === "ACTIVE");
        const decide = officer && (list.level === "senior" || !list.seniorNamed) && task.state === "FROZEN";
        const cancellable = officer && task.state !== "DONE" && task.state !== "CANCELLED";
        return (
          <article key={task.id} data-task={task.title}>
            <p>
              <strong>{task.title}</strong> · {report ? dept(task.department) : task.report}
              {!task.required && ` · ${t("optional", "वैकल्पिक", "ऐच्छिक")}`}
              <br />
              {stateText(t, task)} · {t("due", "नियत", "देय")} {new Date(task.due).toLocaleString()}
            </p>
            {(mine || decide) && (
              <form onSubmit={(e) => void act(e, task)}>
                <label>
                  {t("Note", "टिप्पणी", "नोंद")}
                  <input name="note" maxLength={500} />
                </label>
                <label>
                  {decide
                    ? t("Responsible department", "ज़िम्मेदार विभाग", "जबाबदार विभाग")
                    : t("Send to another department", "दूसरे विभाग को भेजें", "दुसऱ्या विभागाकडे पाठवा")}
                  <select name="department">{departments}</select>
                </label>
                {decide ? (
                  <button type="submit" value="RESOLVE" disabled={busy}>{t("Assign responsibility", "ज़िम्मेदारी सौंपें", "जबाबदारी सोपवा")}</button>
                ) : (
                  <>
                    {task.state === "OPEN" && <button type="submit" value="START" disabled={busy || !task.ready}>{t("Start", "शुरू करें", "सुरू करा")}</button>}
                    {task.state === "ACTIVE" && <button type="submit" value="DONE" disabled={busy}>{t("Mark done", "पूरा करें", "पूर्ण करा")}</button>}
                    <button type="submit" value="NOTE" disabled={busy}>{t("Save work note", "टिप्पणी सहेजें", "नोंद जतन करा")}</button>
                    <button type="submit" value="TRANSFER" disabled={busy}>{t("Send task", "कार्य भेजें", "काम पाठवा")}</button>
                  </>
                )}
              </form>
            )}
            {officer && task.state === "FROZEN" && !list.seniorNamed && (
              <p>{t("No senior officer is named, so any officer can decide.", "कोई वरिष्ठ अधिकारी तय नहीं है, इसलिए कोई भी अधिकारी निर्णय ले सकता है।", "वरिष्ठ अधिकारी नेमलेला नाही, म्हणून कोणताही अधिकारी निर्णय घेऊ शकतो.")}</p>
            )}
            {cancellable && (
              <details>
                <summary>{t("Cancel this task", "यह कार्य रद्द करें", "हे काम रद्द करा")}</summary>
                <form onSubmit={(e) => void act(e, task)}>
                  <label>
                    {t("Reason", "कारण", "कारण")}
                    <input name="note" maxLength={500} required />
                  </label>
                  <button type="submit" value="CANCEL" disabled={busy}>{t("Cancel task", "कार्य रद्द करें", "काम रद्द करा")}</button>
                </form>
              </details>
            )}
            <details>
              <summary>{t("History", "इतिहास", "इतिहास")} · {task.history.length}</summary>
              <ol>
                {task.history.map((step, i) => (
                  <li key={i}>
                    {new Date(step.at).toLocaleString()} · {step.actor} · {stepText(t, step.action)}
                    {step.from && step.to ? ` ${dept(step.from)} → ${dept(step.to)}` : step.to ? ` ${dept(step.to)}` : ""}
                    {step.note ? ` · ${step.note}` : ""}
                  </li>
                ))}
              </ol>
            </details>
          </article>
        );
      })}
      {officer && report && (
        <details>
          <summary>{t("Add a linked task", "जुड़ा कार्य जोड़ें", "जोडलेले काम जोडा")}</summary>
          <form onSubmit={(e) => void add(e)}>
            <label>{t("Task", "कार्य", "काम")}<input name="title" required minLength={2} maxLength={150} /></label>
            <label>{t("Department", "विभाग", "विभाग")}<select name="department" required>{departments}</select></label>
            <label>{t("Deadline", "समय सीमा", "मुदत")}<input name="due" type="datetime-local" required /></label>
            {list.tasks.length > 0 && (
              <fieldset>
                <legend>{t("Waits for", "इनके बाद", "यांनंतर")}</legend>
                {list.tasks.map((task) => (
                  <label key={task.id}><input type="checkbox" name="after" value={task.id} /> {task.title}</label>
                ))}
              </fieldset>
            )}
            <label><input type="checkbox" name="required" defaultChecked /> {t("Required to close the case", "मामला बंद करने के लिए ज़रूरी", "प्रकरण बंद करण्यासाठी आवश्यक")}</label>
            <button type="submit" disabled={busy}>{t("Add task", "कार्य जोड़ें", "काम जोडा")}</button>
          </form>
        </details>
      )}
    </section>
  );
}
