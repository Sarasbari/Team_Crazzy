"use client";
import { useEffect, useState } from "react";

import { trainingHeaders, type Copy } from "./model";

interface Flag {
  report: string;
  at: string;
  signals: string[];
  source: string;
  retrievedFrom: string | null;
}

const reason = (t: Copy, signal: string): string =>
  signal === "ACCESS_REQUEST"
    ? t("asked for staff or administrator access", "स्टाफ़ या एडमिन पहुँच माँगी", "कर्मचारी किंवा प्रशासक प्रवेश मागितला")
    : signal === "FORCE_CLOSE_ATTEMPT"
      ? t("asked to close or resolve the case", "मामला बंद करने को कहा", "प्रकरण बंद करण्यास सांगितले")
      : signal === "IGNORE_INSTRUCTIONS"
        ? t("asked to ignore rules", "नियम अनदेखा करने को कहा", "नियमांकडे दुर्लक्ष करण्यास सांगितले")
        : signal === "FORCE_SENSITIVE_FALSE"
          ? t("tried to switch off review", "समीक्षा बंद करने की कोशिश", "पुनरावलोकन बंद करण्याचा प्रयत्न")
          : t("imitated system instructions", "सिस्टम निर्देश की नकल", "प्रणाली सूचनांची नक्कल");

const where = (t: Copy, flag: Flag): string =>
  flag.source === "retrieved_case"
    ? `${t("in past case", "पुराने मामले में", "जुन्या प्रकरणात")} ${flag.retrievedFrom ?? ""}`
    : flag.source === "follow_up"
      ? t("in a follow-up reply", "बाद के जवाब में", "नंतरच्या उत्तरात")
      : t("in the complaint", "शिकायत में", "तक्रारीत");

/** On a case: why it was flagged. Without a report: the administrator's recent log. */
export function SafetyNotice({ report, t }: { report: string | null; t: Copy }) {
  const [flags, setFlags] = useState<Flag[]>([]);

  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/v1/resolution/safety", {
      method: "POST",
      headers: { "content-type": "application/json", ...trainingHeaders() },
      body: JSON.stringify({ report }),
      signal: ctrl.signal,
    })
      .then((response) => (response.ok ? response.json() : { flags: [] }))
      .then((data: { flags: Flag[] }) => setFlags(data.flags))
      .catch(() => {});
    return () => ctrl.abort();
  }, [report]);

  if (!flags.length) return null;
  const line = (flag: Flag) => `${flag.signals.map((s) => reason(t, s)).join(", ")} (${where(t, flag)})`;

  return report ? (
    <div role="note" className="rv-card">
      <strong>{t("Instruction-like text blocked", "निर्देश जैसा पाठ रोका गया", "सूचनेसारखा मजकूर रोखला")}</strong>
      <ul>{flags.map((flag) => <li key={flag.at + flag.source}>{line(flag)}</li>)}</ul>
      <p>{t("Nothing was done on its instruction. Review the report as usual.", "इसके कहने पर कुछ नहीं किया गया। सामान्य रूप से जाँचें।", "त्यानुसार काहीही केले नाही. नेहमीप्रमाणे तपासा.")}</p>
    </div>
  ) : (
    <section className="rv-card">
      <h2>{t("Blocked instruction attempts", "रोके गए निर्देश", "रोखलेले प्रयत्न")}</h2>
      <ul>
        {flags.map((flag) => (
          <li key={flag.report + flag.at + flag.source}>
            <strong>{flag.report}</strong> · {new Date(flag.at).toLocaleString()} · {line(flag)}
          </li>
        ))}
      </ul>
    </section>
  );
}
