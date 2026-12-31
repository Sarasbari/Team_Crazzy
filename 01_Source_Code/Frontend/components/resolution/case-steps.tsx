"use client";
/** One complaint, several departments in turn: plan, hand over, and follow progress. */
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { publicLabel } from "../citizen/public-label";
import { trainingHeaders, type Catalog, type Copy } from "./model";

export interface CaseStep {
  id: number;
  report: string;
  department: string;
  from: string | null;
  title: string;
  days: number;
  state: "WAITING" | "SENT";
}

interface Suggestion {
  department: string;
  title: string;
  days: number;
}

async function send<T>(body: Record<string, unknown>, signal?: AbortSignal, receipt?: string): Promise<T> {
  const response = await fetch("/api/v1/resolution/steps", {
    method: "POST",
    signal,
    headers: {
      "content-type": "application/json",
      ...trainingHeaders(),
      ...(receipt ? { "x-receipt-token": receipt } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw Error(String(response.status));
  return response.json();
}

const problem = (t: Copy, error: unknown): string =>
  (error as Error).message === "409"
    ? t("The record changed. Refresh and review again.", "रिकॉर्ड बदला। फिर से देखें।", "नोंद बदलली. पुन्हा पहा.")
    : t("Not saved. Check the details and try again.", "सहेजा नहीं गया। विवरण जाँचें।", "जतन झाले नाही. तपशील तपासा.");

/** The planned and finished hand-overs of one case. Pass null for roles that do not plan. */
export function useCaseSteps(report: string | null, revision: number) {
  const [loaded, setLoaded] = useState<{ report: string; steps: CaseStep[] }>();
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!report) return;
    const ctrl = new AbortController();
    send<{ steps: CaseStep[] }>({ op: "list", report }, ctrl.signal)
      .then((data) => setLoaded({ report, steps: data.steps }))
      .catch(() => {});
    return () => ctrl.abort();
  }, [report, revision, turn]);
  // Not ready until the database answers, so nothing shows where the hand-over change is not applied.
  const ready = !!report && loaded?.report === report;
  const steps = ready ? loaded.steps : [];
  const reload = useCallback(() => setTurn((n) => n + 1), []);
  return { ready, steps, waiting: steps.find((step) => step.state === "WAITING"), reload };
}

/** The officer accepts the finished work and passes the case to the next department. */
export function HandOver({ step, revision, t, dirty, done }: {
  step: CaseStep;
  revision: number;
  t: Copy;
  dirty: (flag: boolean) => void;
  done: () => void;
}) {
  const [note, setNote] = useState("");
  const [key] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const next = publicLabel(t, step.department);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await send({ op: "send", report: step.report, revision, key, note: note.trim() });
      dirty(false);
      done();
    } catch (e) {
      setError((e as Error).message === "422"
        ? t(
            "Not sent. If the photos are flagged, record why you accept them under the evidence photos, then send. Whoever accepted or did the work cannot check it.",
            "नहीं भेजा गया। यदि फ़ोटो पर आपत्ति चिह्न है, तो प्रमाण फ़ोटो के नीचे स्वीकार करने का कारण दर्ज करें, फिर भेजें। काम करने या स्वीकारने वाला जाँच नहीं कर सकता।",
            "पाठवले नाही. फोटोंवर शंका नोंदवली असल्यास पुरावा फोटोंखाली स्वीकारण्याचे कारण नोंदवा, मग पाठवा. काम करणारा किंवा स्वीकारणारा तपासू शकत नाही.",
          )
        : problem(t, e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="rv-confirm" onSubmit={(e) => void submit(e)}>
      <p>
        {t("Next", "आगे", "पुढे")}: <strong>{step.title}</strong> · {next}
      </p>
      <label>
        {t("What did you check?", "आपने क्या जाँचा?", "तुम्ही काय तपासले?")}
        <input
          value={note}
          required
          maxLength={500}
          onChange={(e) => {
            setNote(e.target.value);
            dirty(!!e.target.value);
          }}
        />
      </label>
      <button type="submit" className="rv-primary" disabled={busy || !note.trim()}>
        {t(`Accept and send to ${next}`, `स्वीकारें और ${next} को भेजें`, `स्वीकारा आणि ${next} कडे पाठवा`)}
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

/** The officer's plan for which departments work after the current one. */
export function CaseSteps({ report, stage, steps, reload, catalog, t, language }: {
  report: string;
  stage: string;
  steps: CaseStep[];
  reload: () => void;
  catalog: Catalog;
  t: Copy;
  language: string;
}) {
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const open = stage !== "CLOSED" && stage !== "RESPONSE";
  const planned = steps.length;

  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    send<{ suggestion: Suggestion | null }>({ op: "suggest", report, language }, ctrl.signal)
      .then((data) => setSuggestion(data.suggestion))
      .catch(() => {});
    return () => ctrl.abort();
  }, [report, open, language]);

  async function change(body: Record<string, unknown>): Promise<boolean> {
    setBusy(true);
    setError("");
    try {
      await send(body);
      setKey(crypto.randomUUID());
      reload();
      return true;
    } catch (e) {
      setError(problem(t, e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const saved = await change({
      op: "add",
      report,
      key,
      department: data.get("department"),
      title: data.get("title"),
      days: Number(data.get("days")),
    });
    if (saved) form.reset();
  }

  async function remove(event: FormEvent<HTMLFormElement>, step: CaseStep) {
    event.preventDefault();
    const note = String(new FormData(event.currentTarget).get("note") ?? "").trim();
    await change({ op: "remove", report, step: step.id, note });
  }

  if (!open && !planned) return null;
  const days = (n: number) => t(`${n} days`, `${n} दिन`, `${n} दिवस`);

  return (
    <section className="oc-block">
      <h3>{t("Departments in turn", "बारी-बारी से विभाग", "क्रमाने विभाग")}</h3>
      {planned > 0 && (
        <ol>
          {steps.map((step) => (
            <li key={step.id}>
              <strong>{step.title}</strong> · {publicLabel(t, step.department)} · {days(step.days)} ·{" "}
              {step.state === "SENT"
                ? t("Handed over", "सौंपा गया", "सोपवले")
                : t("Waiting for the work before it", "पहले के काम की प्रतीक्षा", "आधीच्या कामाची प्रतीक्षा")}
              {step.state === "WAITING" && (
                <details>
                  <summary>{t("Remove this step", "यह चरण हटाएँ", "हा टप्पा काढा")}</summary>
                  <form onSubmit={(e) => void remove(e, step)}>
                    <label>
                      {t("Reason", "कारण", "कारण")}
                      <input name="note" required maxLength={500} />
                    </label>
                    <button type="submit" disabled={busy}>{t("Remove", "हटाएँ", "काढा")}</button>
                  </form>
                </details>
              )}
            </li>
          ))}
        </ol>
      )}
      {open && !planned && suggestion && (
        <div className="rv-guidance" role="status">
          <p>
            {t("Suggested next step", "सुझाया गया अगला चरण", "सुचवलेला पुढचा टप्पा")}: <strong>{suggestion.title}</strong>
            {" · "}{publicLabel(t, suggestion.department)} · {days(suggestion.days)}
          </p>
          <div className="rv-flex">
            <button type="button" disabled={busy} onClick={() => void change({ op: "add", report, key, ...suggestion })}>
              {t("Add this step", "यह चरण जोड़ें", "हा टप्पा जोडा")}
            </button>
            <button type="button" onClick={() => setSuggestion(null)}>{t("Dismiss", "हटाएँ", "दुर्लक्ष करा")}</button>
          </div>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {open && (
        <details>
          <summary>{t("Add a department to work after this one", "इसके बाद काम करने वाला विभाग जोड़ें", "यानंतर काम करणारा विभाग जोडा")}</summary>
          <form onSubmit={(e) => void add(e)}>
            <label>
              {t("Department", "विभाग", "विभाग")}
              <select name="department" required defaultValue="">
                <option value="" disabled>{t("Choose a department", "विभाग चुनें", "विभाग निवडा")}</option>
                {catalog.departments.map((d) => <option key={d.id} value={d.id}>{publicLabel(t, d.id)}</option>)}
              </select>
            </label>
            <label>{t("What it must do", "क्या करना है", "काय करायचे")}<input name="title" required minLength={2} maxLength={150} /></label>
            <label>{t("Days allowed after hand-over", "सौंपने के बाद दिन", "सोपवल्यानंतर दिवस")}<input name="days" type="number" min={1} max={90} defaultValue={5} required /></label>
            <button type="submit" disabled={busy}>{t("Add step", "चरण जोड़ें", "टप्पा जोडा")}</button>
          </form>
        </details>
      )}
    </section>
  );
}

/** A department's read-only view of work that will reach it later. */
export function ComingUp({ t }: { t: Copy }) {
  const [steps, setSteps] = useState<CaseStep[]>([]);
  useEffect(() => {
    const ctrl = new AbortController();
    const load = () =>
      send<{ steps: CaseStep[] }>({ op: "list", report: null }, ctrl.signal)
        .then((data) => setSteps(data.steps))
        .catch(() => {});
    void load();
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 30_000);
    return () => {
      clearInterval(timer);
      ctrl.abort();
    };
  }, []);
  if (!steps.length) return null;
  return (
    <section className="rv-card">
      <h3>{t("Coming up", "आने वाला काम", "येणारे काम")} · {steps.length}</h3>
      <ul>
        {steps.map((step) => (
          <li key={step.id}>
            <code>{step.report}</code> <strong>{step.title}</strong>
            <br />
            {t("After", "इसके बाद", "यानंतर")} {step.from ? publicLabel(t, step.from) : t("routing", "विभाग तय होने", "विभाग ठरल्यावर")}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What the citizen sees: how many departments are done, with no staff detail. */
export function CaseProgress({ report, secret, revision, t }: {
  report: string;
  secret: string;
  revision: number;
  t: Copy;
}) {
  const [progress, setProgress] = useState<{ total: number; done: number; department?: string | null }>();
  useEffect(() => {
    const ctrl = new AbortController();
    send<{ total: number; done: number; department?: string | null }>({ op: "mine", report }, ctrl.signal, secret)
      .then(setProgress)
      .catch(() => {});
    return () => ctrl.abort();
  }, [report, secret, revision]);
  if (!progress || progress.total < 2) return null;
  return (
    <p className="rv-guidance" role="status">
      {t(
        `${progress.done} of ${progress.total} steps done`,
        `${progress.total} में से ${progress.done} चरण पूरे`,
        `${progress.total} पैकी ${progress.done} टप्पे पूर्ण`,
      )}
      {progress.done < progress.total && progress.department
        ? ` · ${t("now with", "अभी", "सध्या")} ${publicLabel(t, progress.department)}`
        : ""}
    </p>
  );
}
