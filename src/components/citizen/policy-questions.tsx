"use client";
import { useEffect, useState } from "react";

import type { PolicyField } from "@/lib/policy-pack/parse";
import type { Copy } from "../resolution/model";

/** Hindi and Marathi for the organizer's fields. Other fields show their own prompt. */
const PROMPTS: Record<string, [hi: string, mr: string]> = {
  landmark: ["नज़दीकी पहचान स्थल", "जवळची ओळखीची खूण"],
  affected_sites: ["कितनी जगहें प्रभावित हैं?", "किती ठिकाणे बाधित आहेत?"],
  recurring: ["क्या ऐसा पहले हुआ है?", "हे आधी घडले आहे का?"],
  impact: ["समस्या कितनी फैली है?", "समस्या किती पसरली आहे?"],
  time_band: ["यह कब हुआ?", "हे कधी घडले?"],
  access_blocked: ["क्या रास्ता बंद है?", "रस्ता बंद आहे का?"],
  days_seen: ["कितने दिनों से है?", "किती दिवसांपासून आहे?"],
  channel: ["जवाब कहाँ चाहिए?", "उत्तर कुठे हवे?"],
};

const value = (field: PolicyField, text: string): string | number | boolean =>
  field.type === "integer" ? Number(text) : field.type === "boolean" ? text === "true" : text;

/** Follow-up questions of the active policy. The report is already saved without them. */
export function PolicyQuestions({ report, secret, t }: { report: string; secret: string; t: Copy }) {
  const [questions, setQuestions] = useState<PolicyField[]>([]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const url = `/api/v1/grievances/${encodeURIComponent(report)}/questions`;

  useEffect(() => {
    const ctrl = new AbortController();
    fetch(url, { headers: { "x-receipt-token": secret }, signal: ctrl.signal })
      .then((response) => (response.ok ? response.json() : { questions: [] }))
      .then((data: { questions: PolicyField[] }) => setQuestions(data.questions))
      .catch(() => {});
    return () => ctrl.abort();
  }, [url, secret]);

  if (!questions.length) return null;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const answers = Object.fromEntries(
      questions.flatMap((q) => (draft[q.id]?.trim() ? [[q.id, value(q, draft[q.id]!)]] : [])),
    );
    if (!Object.keys(answers).length) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-receipt-token": secret },
        body: JSON.stringify({ answers }),
      });
      if (!response.ok) throw new Error();
      setQuestions(((await response.json()) as { questions: PolicyField[] }).questions);
    } catch {
      setError(t("Could not save. Check your answers and try again.", "सहेजा नहीं गया। फिर कोशिश करें।", "जतन झाले नाही. पुन्हा प्रयत्न करा."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="rv-card" onSubmit={save}>
      <h3>{t("A few more details", "कुछ और जानकारी", "आणखी थोडी माहिती")}</h3>
      <p>{t("Your report is already saved.", "आपकी शिकायत सहेजी जा चुकी है।", "तुमची तक्रार जतन झाली आहे.")}</p>
      {questions.map((q) => {
        const set = (next: string) => setDraft((current) => ({ ...current, [q.id]: next }));
        const choices =
          q.type === "boolean"
            ? [["true", t("Yes", "हाँ", "होय")], ["false", t("No", "नहीं", "नाही")]]
            : q.type === "enum"
              ? q.choices.map((c) => [c, c])
              : null;
        const label = PROMPTS[q.id] ? t(q.prompt, ...PROMPTS[q.id]!) : q.prompt;
        return (
          <label key={q.id}>
            {label}
            {choices ? (
              <select value={draft[q.id] ?? ""} onChange={(e) => set(e.target.value)}>
                <option value="">{t("Choose", "चुनें", "निवडा")}</option>
                {choices.map(([id, name]) => (
                  <option key={id} value={id}>{name}</option>
                ))}
              </select>
            ) : (
              <input
                type={q.type === "integer" ? "number" : "text"}
                {...(q.type === "integer" ? { min: q.min, max: q.max, step: 1 } : { maxLength: 300 })}
                value={draft[q.id] ?? ""}
                onChange={(e) => set(e.target.value)}
              />
            )}
          </label>
        );
      })}
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={busy}>{t("Send details", "जानकारी भेजें", "माहिती पाठवा")}</button>
    </form>
  );
}
