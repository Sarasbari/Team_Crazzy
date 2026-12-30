"use client";
import { useCallback, useEffect, useState } from "react";

import { explain, trainingHeaders, word, type Copy } from "./model";

interface Step {
  level: 1 | 2 | 3;
  trigger: "DISPUTE" | "DEADLINE";
  at: string;
  previousDue: string | null;
  due: string | null;
  owner: string | null;
  reason: string | null;
}

interface Listed {
  report: string;
  stage: string;
  filed: string;
  originalDue: string | null;
  demo: boolean;
  mine: boolean;
  steps: Step[];
  timeline: { action: string; stage: string; at: string }[];
}

async function escalation<T>(body: Record<string, unknown>, receipt?: string): Promise<T> {
  const response = await fetch("/api/v1/resolution/escalation", {
    method: "POST",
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

/** Cases can be years old, so every date carries its year. */
const date = (value: string, t: Copy) =>
  new Date(value).toLocaleString(t("en-IN", "hi-IN", "mr-IN"), {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });

const levelName = (t: Copy, level: Step["level"]) =>
  ({
    1: t("Supervisor", "पर्यवेक्षक", "पर्यवेक्षक"),
    2: t("Senior officer", "वरिष्ठ अधिकारी", "वरिष्ठ अधिकारी"),
    3: t("Needs human intervention", "मानवीय हस्तक्षेप आवश्यक", "मानवी हस्तक्षेप आवश्यक"),
  })[level];

const triggerName = (t: Copy, trigger: Step["trigger"]) =>
  trigger === "DISPUTE"
    ? t("Citizen disputed the result", "नागरिक ने परिणाम पर आपत्ति की", "नागरिकाने निकालावर आक्षेप घेतला")
    : t("Deadline missed", "समय सीमा चूकी", "मुदत चुकली");

const ageInDays = (filed: string) => Math.max(0, Math.floor((Date.now() - Date.parse(filed)) / 86_400_000));

function History({
  t,
  filed,
  originalDue,
  steps,
}: {
  t: Copy;
  filed: string;
  originalDue: string | null;
  steps: Step[];
}) {
  return (
    <>
      <p>
        {t("Filed", "दर्ज", "नोंद")} {date(filed, t)} · {t("age", "आयु", "वय")} {ageInDays(filed)}{" "}
        {t("days", "दिन", "दिवस")}
        {originalDue && ` · ${t("service deadline", "सेवा की समय सीमा", "सेवेची मुदत")} ${date(originalDue, t)}`}
      </p>
      <ol>
        {steps.map((step) => (
          <li key={step.level}>
            <strong>{levelName(t, step.level)}</strong>
            {step.owner && ` · ${step.owner}`} · {date(step.at, t)}
            <br />
            {triggerName(t, step.trigger)}
            {step.trigger === "DISPUTE" && step.reason && `: ${step.reason}`}
            <br />
            {step.previousDue && `${t("Deadline before this step", "इस चरण से पहले की समय सीमा", "या टप्प्यापूर्वीची मुदत")} ${date(step.previousDue, t)}`}
            {step.due && ` → ${t("this officer must act by", "इस अधिकारी को तब तक कार्रवाई करनी है", "या अधिकाऱ्याने तोपर्यंत कार्यवाही करावी")} ${date(step.due, t)}`}
          </li>
        ))}
      </ol>
    </>
  );
}

/** Shown on the private receipt once the case has moved up. */
export function EscalationHistory({
  report,
  secret,
  revision,
  t,
}: {
  report: string;
  secret: string;
  revision?: number;
  t: Copy;
}) {
  const [data, setData] = useState<{ filed: string; originalDue: string | null; steps: Step[] }>();
  useEffect(() => {
    let active = true;
    escalation<{ filed: string; originalDue: string | null; steps: Step[] }>({ op: "mine", report }, secret)
      .then((next) => {
        if (active) setData(next);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [report, secret, revision]);
  if (!data?.steps.length) return null;
  return (
    <div className="rv-card" data-escalation="citizen">
      <h3>{t("Your case has moved up", "आपका मामला ऊपर भेजा गया", "तुमचे प्रकरण वर पाठवले")} · {report}</h3>
      <History t={t} {...data} />
    </div>
  );
}

/** Officers' list of escalated cases, their own first. */
export function Escalations({ t }: { t: Copy }) {
  const [cases, setCases] = useState<Listed[]>([]);
  const [report, setReport] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (body: Record<string, unknown>) => {
      setBusy(true);
      setError("");
      try {
        setCases((await escalation<{ cases: Listed[] }>(body)).cases);
      } catch (e) {
        setError(explain(e, t));
      } finally {
        setBusy(false);
      }
    },
    [t],
  );

  useEffect(() => {
    let active = true;
    escalation<{ cases: Listed[] }>({ op: "list" })
      .then((data) => {
        if (active) setCases(data.cases);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const mine = cases.filter((c) => c.mine).length;
  const valid = /^GRV-\d{5,}$/.test(report.trim().toUpperCase());
  return (
    <details className="rv-card" data-escalation="officer" open={mine > 0}>
      <summary>
        {t("Escalations", "आगे भेजे गए मामले", "वर पाठवलेली प्रकरणे")} ({cases.length})
        {mine > 0 && ` · ${mine} ${t("to me", "मेरे पास", "माझ्याकडे")}`}
      </summary>
      {cases.map((item) => (
        <details key={item.report} data-report={item.report}>
          <summary>
            <strong>{item.report}</strong> · {levelName(t, item.steps.at(-1)!.level)}
            {item.mine && ` · ${t("Escalated to me", "मुझे भेजा गया", "माझ्याकडे पाठवले")}`}
            {item.stage === "CLOSED" && ` · ${word(t, item.stage)}`}
          </summary>
          <History t={t} {...item} />
          <details>
            <summary>{t("Complete case timeline", "पूरा क्रम", "संपूर्ण घटनाक्रम")}</summary>
            <ol>
              {item.timeline.map((event, index) => (
                <li key={index}>
                  {date(event.at, t)} ·{" "}
                  {event.action === "ESCALATE"
                    ? t("Escalated", "आगे भेजा", "वर पाठवले")
                    : word(t, event.stage)}
                </li>
              ))}
            </ol>
          </details>
          {item.demo && item.stage !== "CLOSED" && item.steps.at(-1)!.level < 3 && (
            <button type="button" disabled={busy} onClick={() => void load({ op: "jump", report: item.report })}>
              {t("Demo: jump past deadline", "डेमो: समय सीमा पार करें", "डेमो: मुदत ओलांडा")}
            </button>
          )}
        </details>
      ))}
      <label>
        {t("Demo clock for a report number", "शिकायत संख्या के लिए डेमो घड़ी", "तक्रार क्रमांकासाठी डेमो घड्याळ")}
        <input value={report} maxLength={20} placeholder="GRV-00801" onChange={(e) => setReport(e.target.value)} />
      </label>
      <div className="rv-flex">
        <button
          type="button"
          disabled={busy || !valid}
          onClick={() => void load({ op: "jump", report: report.trim().toUpperCase() })}
        >
          {t("Jump past deadline", "समय सीमा पार करें", "मुदत ओलांडा")}
        </button>
        <button type="button" disabled={busy} onClick={() => void load({ op: "list" })}>
          {t("Refresh", "रीफ़्रेश", "रिफ्रेश")}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
