"use client";
import { useCallback, useEffect, useState } from "react";

import { date, explain, trainingHeaders, type Copy } from "./model";

interface Waiting {
  report: string;
  reason: "QUESTION" | "CONFIRMATION" | "DETAILS";
  since: string;
  remindedAt: string;
  flaggedAt: string | null;
  demo: boolean;
}

async function followup<T>(body: Record<string, unknown>, receipt?: string): Promise<T> {
  const response = await fetch("/api/v1/resolution/followup", {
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

const reasonText = (t: Copy, reason: Waiting["reason"]) =>
  ({
    QUESTION: t("The office asked you a question", "कार्यालय ने आपसे प्रश्न पूछा है", "कार्यालयाने तुम्हाला प्रश्न विचारला आहे"),
    CONFIRMATION: t("Please tell us if the problem is fixed", "बताएँ कि समस्या ठीक हुई या नहीं", "समस्या सुटली का ते सांगा"),
    DETAILS: t("Some details are still needed", "कुछ विवरण अभी चाहिए", "काही तपशील अजून हवेत"),
  })[reason];

/** Shown on the private receipt once a reply is overdue. */
export function ReplyReminder({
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
  const [waiting, setWaiting] = useState<Waiting | null>(null);
  useEffect(() => {
    let active = true;
    followup<{ waiting: Waiting | null }>({ op: "mine", report }, secret)
      .then((data) => {
        if (active) setWaiting(data.waiting);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [report, secret, revision]);
  if (!waiting) return null;
  return (
    <p role="status" className="rv-card" data-followup="reminder">
      <strong>{t("Reminder", "अनुस्मारक", "स्मरणपत्र")}</strong> · {reasonText(t, waiting.reason)}.{" "}
      {t(
        "No reply is never treated as agreement.",
        "उत्तर न देने को सहमति नहीं माना जाता।",
        "उत्तर न देणे म्हणजे संमती मानली जात नाही.",
      )}
    </p>
  );
}

/** The officer's list of citizens who have not replied. */
export function SilentCitizens({ t }: { t: Copy }) {
  const [rows, setRows] = useState<Waiting[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (body: Record<string, unknown>) => {
      setBusy(true);
      setError("");
      try {
        setRows((await followup<{ waiting: Waiting[] }>(body)).waiting);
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
    followup<{ waiting: Waiting[] }>({ op: "list" })
      .then((data) => {
        if (active) setRows(data.waiting);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const flagged = rows.filter((row) => row.flaggedAt).length;
  return (
    <details className="rv-card" data-followup="officer" open={flagged > 0}>
      <summary>
        {t("No reply from citizen", "नागरिक का उत्तर नहीं", "नागरिकाचे उत्तर नाही")} ({rows.length})
        {flagged > 0 && ` · ${flagged} ${t("need a person", "पर ध्यान आवश्यक", "साठी लक्ष आवश्यक")}`}
      </summary>
      <ul>
        {rows.map((row) => (
          <li key={row.report + row.reason}>
            <strong>{row.report}</strong> · {reasonText(t, row.reason)}
            <br />
            {t("Waiting since", "प्रतीक्षा", "प्रतीक्षा")} {date(row.since, t)} ·{" "}
            {t("Reminder sent", "अनुस्मारक भेजा", "स्मरणपत्र पाठवले")}
            {row.flaggedAt && (
              <strong> · {t("Urgent: contact the citizen", "तत्काल: नागरिक से संपर्क करें", "तातडीचे: नागरिकाशी संपर्क साधा")}</strong>
            )}
          </li>
        ))}
      </ul>
      <p>
        {t(
          "Silence does not confirm a repair or close anything.",
          "चुप्पी से न मरम्मत की पुष्टि होती है, न मामला बंद होता है।",
          "शांततेमुळे दुरुस्तीची पुष्टी होत नाही किंवा प्रकरण बंद होत नाही.",
        )}
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="rv-flex">
        {[25, 49, 192].map((hours) => (
          <button type="button" key={hours} disabled={busy} onClick={() => void load({ op: "advance", hours })}>
            {t("Demo clock", "डेमो घड़ी", "डेमो घड्याळ")} +{hours}h
          </button>
        ))}
        <button type="button" disabled={busy} onClick={() => void load({ op: "list" })}>
          {t("Refresh", "रीफ़्रेश", "रिफ्रेश")}
        </button>
      </div>
    </details>
  );
}
