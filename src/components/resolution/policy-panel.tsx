"use client";
/** The rule book: see which rules are in force, check an update in plain words, then apply it. */
import { useCallback, useEffect, useState } from "react";
import { BookOpen } from "lucide-react";

import type { ActivationResult } from "@/lib/policy-pack/activate";
import type { PolicyCheck, PolicyOverview } from "@/lib/policy-pack/admin";
import type { PolicyError, PolicyFiles } from "@/lib/policy-pack/parse";
import type { Change } from "@/lib/policy-pack/preview";
import { publicLabel } from "../citizen/public-label";
import { trainingHeaders, type Copy } from "./model";

/** Which of the four files this is, judged by its columns so that any file name works. */
function fileKind(text: string): keyof PolicyFiles | undefined {
  const columns = new Set(text.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0]!.split(",").map((c) => c.trim()));
  if (columns.has("subcategory")) return "categories";
  if (columns.has("department_name")) return "departments";
  if (columns.has("taluka")) return "localRules";
  if (columns.has("field_id")) return "fields";
  return undefined;
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const response = await fetch("/api/v1/resolution/policy", {
    method: "POST",
    headers: { "content-type": "application/json", ...trainingHeaders() },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(String(response.status));
  return (await response.json()) as T;
}

const byReport = (changes: readonly Change[]) => {
  const reports = new Map<string, Change[]>();
  for (const change of changes) reports.set(change.id, [...(reports.get(change.id) ?? []), change]);
  return [...reports];
};

export function PolicyPanel({ t, reload }: { t: Copy; reload: () => void }) {
  const [overview, setOverview] = useState<PolicyOverview | null>(null);
  const [version, setVersion] = useState(2);
  const [files, setFiles] = useState<Partial<PolicyFiles>>({});
  // Remounts the file input so it never shows files that are no longer held.
  const [picker, setPicker] = useState(0);
  const [check, setCheck] = useState<PolicyCheck | null>(null);
  const [errors, setErrors] = useState<PolicyError[]>([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<"apply" | "reset" | null>(null);
  const [report, setReport] = useState("");
  const [submittedOn, setSubmittedOn] = useState("");

  const load = useCallback(
    () =>
      call<PolicyOverview>({ op: "overview" })
        .then((data) => {
          setOverview(data);
          setVersion((v) => (v > data.version ? v : Math.min(data.version + 1, Math.max(...data.available))));
        })
        .catch(() => setOverview(null)),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  if (!overview) return null;
  if (!overview.installed)
    return (
      <article className="dv-card">
        <p>{t("Rule updates are not installed on this database.", "इस डेटाबेस पर नीति अद्यतन स्थापित नहीं है।", "या डेटाबेसवर धोरण अद्यतन बसवलेले नाही.")}</p>
      </article>
    );

  const locale = t("en-IN", "hi-IN", "mr-IN");
  const name = (id: string | null) => (id ? (check?.names?.[id] ?? publicLabel(t, id)) : "—");
  const date = (day: string) =>
    day ? new Date(day + "T00:00:00Z").toLocaleDateString(locale, { day: "numeric", month: "short", timeZone: "UTC" }) : "—";

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setStatus("");
    setErrors([]);
    try {
      await work();
    } catch (error: unknown) {
      const code = error instanceof Error ? error.message : "";
      setStatus(
        code === "409"
          ? t("Cases changed just now. Try again.", "मामले अभी बदले। फिर कोशिश करें।", "प्रकरणे आत्ताच बदलली. पुन्हा प्रयत्न करा.")
          : code === "422"
            ? t("Check the report ID and date.", "शिकायत क्रमांक और तारीख जाँचें।", "तक्रार क्रमांक आणि तारीख तपासा.")
            : t("That did not work. Nothing changed.", "यह नहीं हुआ। कुछ नहीं बदला।", "हे झाले नाही. काहीही बदलले नाही."),
      );
    } finally {
      setBusy(false);
      setConfirming(null);
    }
  }

  const choose = (next: number) => {
    setVersion(next);
    setCheck(null);
    setErrors([]);
    setStatus("");
    setConfirming(null);
  };

  const checkUpdate = () =>
    run(async () => {
      const result = await call<PolicyCheck>({ op: "preview", version, files });
      setCheck(result.preview ? result : null);
      setErrors(result.errors);
      if (!result.preview)
        setStatus(t("This file has a mistake. The rules in use have not changed.", "फ़ाइल में गलती है। मौजूदा नियम वही हैं।", "फाइलमध्ये चूक आहे. सध्याचे नियम तसेच आहेत."));
    });

  const finish = async (result: ActivationResult) => {
    setCheck(null);
    setErrors(result.errors);
    if (result.outcome !== "REJECTED") {
      setFiles({});
      setPicker((n) => n + 1);
    }
    setStatus(
      result.outcome === "REJECTED"
        ? t("Refused. The rules in use have not changed.", "अस्वीकार। मौजूदा नियम वही हैं।", "नाकारले. सध्याचे नियम तसेच आहेत.")
        : result.outcome === "UNCHANGED"
          ? t("Already in use. Nothing changed.", "पहले से लागू। कुछ नहीं बदला।", "आधीच लागू. काहीही बदलले नाही.")
          : `${t("Done. Open reports decided again:", "हो गया। दोबारा तय शिकायतें:", "झाले. पुन्हा ठरवलेल्या तक्रारी:")} ${result.casesChanged}`,
    );
    await load();
    reload();
  };

  async function pickFiles(list: FileList | null) {
    const next: Partial<PolicyFiles> = {};
    for (const file of Array.from(list ?? [])) {
      const text = await file.text();
      const key = fileKind(text);
      if (key) next[key] = text;
      else setStatus(`${file.name}: ${t("not a rule file", "यह नीति फ़ाइल नहीं है", "ही धोरण फाइल नाही")}`);
    }
    setFiles(next);
    setCheck(null);
  }

  const preview = check?.preview;
  const moved = byReport(preview?.cases ?? []);
  const tiles = preview
    ? [
        [preview.addedDepartments.length, t("new departments", "नए विभाग", "नवे विभाग")],
        [preview.addedCategories.length, t("new problem types", "नई समस्या श्रेणियाँ", "नवे समस्या प्रकार")],
        [preview.localRules, t("local rules", "स्थानीय नियम", "स्थानिक नियम")],
        [moved.length, t("open reports change", "खुली शिकायतें बदलेंगी", "खुल्या तक्रारी बदलतील")],
      ]
    : [];
  const outcomes: Record<string, string> = {
    ACTIVATED: t("Applied", "लागू", "लागू"),
    REJECTED: t("Refused", "अस्वीकार", "नाकारले"),
    UNCHANGED: t("No change", "कोई बदलाव नहीं", "बदल नाही"),
    RESET: t("Returned", "वापस", "परत"),
  };

  return (
    <article className="dv-card dv-rules" aria-busy={busy}>
      <header>
        <h3>
          <BookOpen size={20} />
          {t("Rule book", "नियम पुस्तिका", "नियम पुस्तिका")}
        </h3>
        <strong className="dv-chip">
          {t("In use now: version", "अभी लागू: संस्करण", "सध्या लागू: आवृत्ती")} {overview.version}
        </strong>
      </header>
      <p className="dv-note">
        {t(
          "1. Pick an update, 2. check it, 3. apply it. Checking changes nothing.",
          "1. अद्यतन चुनें, 2. जाँचें, 3. लागू करें। जाँच से कुछ नहीं बदलता।",
          "1. अद्यतन निवडा, 2. तपासा, 3. लागू करा. तपासल्याने काहीही बदलत नाही.",
        )}
      </p>
      <div className="dv-row">
        {overview.available.map((v) => (
          <button type="button" key={v} aria-pressed={v === version} disabled={busy} onClick={() => choose(v)}>
            V{v}
            {v === overview.version ? ` · ${t("in use", "लागू", "लागू")}` : ""}
          </button>
        ))}
        <button type="button" disabled={busy} onClick={checkUpdate}>
          {t("Check this update", "यह अद्यतन जाँचें", "हे अद्यतन तपासा")}
        </button>
      </div>
      <details>
        <summary>{t("Upload my own rule files", "अपनी नियम फ़ाइलें डालें", "स्वतःच्या नियम फाइल टाका")}</summary>
        <input key={picker} type="file" accept=".csv" multiple aria-label={t("Rule files", "नियम फ़ाइलें", "नियम फाइल")} onChange={(e) => void pickFiles(e.target.files)} />
      </details>

      {status && <p role="status">{status}</p>}
      {errors.length > 0 && (
        <ul role="alert">
          {errors.slice(0, 20).map((e, i) => (
            <li key={i}>
              {e.file}, {t("line", "पंक्ति", "ओळ")} {e.row}: {e.cause}
            </li>
          ))}
        </ul>
      )}

      {preview && (
        <section>
          <h4>
            {t("If you apply version", "अगर आप लागू करें संस्करण", "तुम्ही लागू केल्यास आवृत्ती")} {version}
          </h4>
          <div className="dv-tiles">
            {tiles.map(([count, label]) => (
              <p key={label}>
                <b>{count}</b>
                {label}
              </p>
            ))}
          </div>
          {moved.length > 0 && (
            <ul>
              {moved.map(([id, changes]) => (
                <li key={id}>
                  <strong>{id}</strong>
                  {changes.map((c) => (
                    <span key={c.field}>
                      {" · "}
                      {c.field === "departmentId"
                        ? `${t("goes to", "जाएगी", "जाईल")} ${name(c.to)}`
                        : `${t("due", "नियत", "देय")} ${date(c.to)} ${t("instead of", "की जगह", "ऐवजी")} ${date(c.from)}`}
                    </span>
                  ))}
                </li>
              ))}
            </ul>
          )}
          {!!check?.questions?.length && (
            <>
              <h4>{t("Citizens will also be asked", "नागरिकों से यह भी पूछा जाएगा", "नागरिकांना हेही विचारले जाईल")}</h4>
              <ul>
                {check.questions.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ul>
            </>
          )}
          {preview.changedCategories.length > 0 && (
            <details>
              <summary>
                {preview.changedCategories.length} {t("rule changes in detail", "नियम बदलाव विस्तार से", "नियम बदल सविस्तर")}
              </summary>
              <ul>
                {preview.changedCategories.map((c) => (
                  <li key={c.id + c.field}>
                    {publicLabel(t, c.id)}: {c.field === "departmentId" ? `${t("department", "विभाग", "विभाग")} ${name(c.from)} → ${name(c.to)}` : `${c.field === "slaDays" ? t("days allowed", "दिन", "दिवस") : c.field === "evidenceMode" ? t("proof needed", "प्रमाण", "पुरावा") : c.field === "requiredFields" ? t("questions", "प्रश्न", "प्रश्न") : t("automatic answers", "स्वचालित उत्तर", "आपोआप उत्तरे")} ${c.from || "—"} → ${c.to || "—"}`}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {version !== overview.version && (
            <div className="dv-row">
              {confirming === "apply" ? (
                <>
                  <span>
                    {t("This changes real open reports.", "इससे खुली शिकायतें बदलेंगी।", "यामुळे खुल्या तक्रारी बदलतील.")}
                  </span>
                  <button type="button" disabled={busy} onClick={() => run(async () => finish(await call<ActivationResult>({ op: "activate", version, files })))}>
                    {t("Yes, apply version", "हाँ, लागू करें संस्करण", "होय, लागू करा आवृत्ती")} {version}
                  </button>
                  <button type="button" onClick={() => setConfirming(null)}>
                    {t("Cancel", "रद्द करें", "रद्द करा")}
                  </button>
                </>
              ) : (
                <button type="button" disabled={busy} onClick={() => setConfirming("apply")}>
                  {t("Apply version", "लागू करें संस्करण", "लागू करा आवृत्ती")} {version}…
                </button>
              )}
            </div>
          )}
        </section>
      )}

      <details>
        <summary>{t("History and rehearsal", "इतिहास और अभ्यास", "इतिहास आणि सराव")}</summary>
        {overview.log.length > 0 && (
          <ul>
            {overview.log.map((entry) => (
              <li key={entry.id}>
                {new Date(entry.created_at).toLocaleString(locale)} · V{entry.version} · {outcomes[entry.outcome] ?? entry.outcome} · {entry.actor}
                {entry.errors.length > 0 && ` · ${entry.errors[0]!.file} ${entry.errors[0]!.row}: ${entry.errors[0]!.cause}`}
              </li>
            ))}
          </ul>
        )}
        {overview.decisions.length > 0 && (
          <ul>
            {overview.decisions.map((d) => (
              <li key={d.id}>
                <strong>{d.report}</strong> V{d.version}:{" "}
                {d.held
                  ? `${t("Held for an officer", "अधिकारी के लिए रोका", "अधिकाऱ्यासाठी थांबवले")} (${d.held})`
                  : d.decision && `${name(d.previous.department)} → ${name(d.decision.departmentId)}, ${t("due", "नियत", "देय")} ${date(d.decision.dueOn)}`}
              </li>
            ))}
          </ul>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await call({ op: "mark", report: report.trim().toUpperCase(), submittedOn: submittedOn || null });
              setStatus(t("Added. It follows the next update.", "जोड़ा गया।", "जोडले."));
              setReport("");
            });
          }}
        >
          <label>
            {t("Add a report to decide again", "दोबारा तय करने के लिए शिकायत", "पुन्हा ठरवण्यासाठी तक्रार")}
            <input required value={report} onChange={(e) => setReport(e.target.value)} placeholder="GRV-00801" />
          </label>
          <label>
            {t("Earlier filing date (demo only)", "पहले की तारीख (केवल डेमो)", "आधीची तारीख (फक्त डेमो)")}
            <input type="date" value={submittedOn} onChange={(e) => setSubmittedOn(e.target.value)} />
          </label>
          <button type="submit" disabled={busy}>
            {t("Add report", "शिकायत जोड़ें", "तक्रार जोडा")}
          </button>
        </form>
        <button
          type="button"
          disabled={busy}
          onClick={() => (confirming === "reset" ? void run(async () => finish(await call<ActivationResult>({ op: "reset" }))) : setConfirming("reset"))}
        >
          {confirming === "reset"
            ? t("Press again to go back to version 1", "V1 पर लौटने के लिए फिर दबाएँ", "V1 वर परतण्यासाठी पुन्हा दाबा")
            : t("Go back to version 1", "संस्करण 1 पर लौटें", "आवृत्ती 1 वर परता")}
        </button>
      </details>
    </article>
  );
}
