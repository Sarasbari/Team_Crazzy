"use client";
/** Everything not needed for the demo's four presses: rule changes, own files, history. */
import { useState } from "react";

import type { PolicyCheck, PolicyOverview } from "@/lib/policy-pack/admin";
import { publicLabel } from "../../citizen/public-label";
import type { Copy } from "../model";
import { formatDay } from "./words";

interface DetailsProps {
  t: Copy;
  overview: PolicyOverview;
  check: PolicyCheck | null;
  picker: number;
  busy: boolean;
  onFiles: (files: FileList | null) => void;
  onBackdate: (report: string, submittedOn: string | null) => Promise<boolean>;
}

export function Details({ t, overview, check, picker, busy, onFiles, onBackdate }: DetailsProps) {
  const [report, setReport] = useState("");
  const [submittedOn, setSubmittedOn] = useState("");
  const locale = t("en-IN", "hi-IN", "mr-IN");
  const name = (id: string) => (id ? (check?.names?.[id] ?? publicLabel(t, id)) : "—");
  const outcomes: Record<string, string> = {
    ACTIVATED: t("Applied", "लागू", "लागू"),
    REJECTED: t("Refused", "अस्वीकार", "नाकारले"),
    UNCHANGED: t("No change", "कोई बदलाव नहीं", "बदल नाही"),
    RESET: t("Returned", "वापस", "परत"),
  };
  const field = (key: string) =>
    ({
      slaDays: t("days allowed", "दिन", "दिवस"),
      evidenceMode: t("proof needed", "प्रमाण", "पुरावा"),
      requiredFields: t("questions", "प्रश्न", "प्रश्न"),
    })[key] ?? t("automatic answers", "स्वचालित उत्तर", "आपोआप उत्तरे");
  const preview = check?.preview;

  return (
    <div className="rb-more">
      {preview && (
        <details>
          <summary>{t("What changes in the rules", "नियमों में क्या बदलता है", "नियमांत काय बदलते")}</summary>
          <p>
            {preview.addedDepartments.length} {t("new departments", "नए विभाग", "नवे विभाग")} · {preview.addedCategories.length}{" "}
            {t("new problem types", "नई समस्या श्रेणियाँ", "नवे समस्या प्रकार")} · {preview.localRules}{" "}
            {t("local rules", "स्थानीय नियम", "स्थानिक नियम")}
          </p>
          {!!check.questions?.length && (
            <p>
              {t("Citizens will also be asked", "नागरिकों से यह भी पूछा जाएगा", "नागरिकांना हेही विचारले जाईल")}: {check.questions.join(" · ")}
            </p>
          )}
          <ul>
            {preview.changedCategories.map((c) => (
              <li key={c.id + c.field}>
                {publicLabel(t, c.id)}:{" "}
                {c.field === "departmentId"
                  ? `${t("department", "विभाग", "विभाग")} ${name(c.from)} → ${name(c.to)}`
                  : `${field(c.field)} ${c.from || "—"} → ${c.to || "—"}`}
              </li>
            ))}
          </ul>
        </details>
      )}
      <details>
        <summary>{t("Upload my own rule files", "अपनी नियम फ़ाइलें डालें", "स्वतःच्या नियम फाइल टाका")}</summary>
        <input
          key={picker}
          type="file"
          accept=".csv"
          multiple
          aria-label={t("Rule files", "नियम फ़ाइलें", "नियम फाइल")}
          onChange={(e) => onFiles(e.target.files)}
        />
      </details>
      <details>
        <summary>{t("History", "इतिहास", "इतिहास")}</summary>
        <ul>
          {overview.log.map((entry) => (
            <li key={entry.id}>
              {new Date(entry.created_at).toLocaleString(locale)} · V{entry.version} · {outcomes[entry.outcome] ?? entry.outcome} · {entry.actor}
              {entry.errors.length > 0 && ` · ${entry.errors[0]!.file} ${entry.errors[0]!.row}: ${entry.errors[0]!.cause}`}
            </li>
          ))}
        </ul>
        <ul>
          {overview.decisions.map((d) => (
            <li key={d.id}>
              <strong>{d.report}</strong> V{d.version}: {name(d.previous.department ?? "")} → {d.decision ? name(d.decision.departmentId) : "—"}
              {d.decision && `, ${t("due", "नियत", "देय")} ${formatDay(t, d.decision.dueOn)}`}
            </li>
          ))}
        </ul>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onBackdate(report.trim().toUpperCase(), submittedOn || null).then((done) => done && setReport(""));
          }}
        >
          <label>
            {t("Backdate a report (demo only)", "शिकायत की तारीख पीछे करें (केवल डेमो)", "तक्रारीची तारीख मागे करा (फक्त डेमो)")}
            <input required value={report} onChange={(e) => setReport(e.target.value)} placeholder="GRV-00801" />
          </label>
          <label>
            {t("Earlier filing date", "पहले की तारीख", "आधीची तारीख")}
            <input required type="date" value={submittedOn} onChange={(e) => setSubmittedOn(e.target.value)} />
          </label>
          <button type="submit" disabled={busy}>
            {t("Backdate", "तारीख बदलें", "तारीख बदला")}
          </button>
        </form>
      </details>
    </div>
  );
}
