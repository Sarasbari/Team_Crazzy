"use client";
import { useCallback, useEffect, useState } from "react";

import type { ActivationResult } from "@/lib/policy-pack/activate";
import type { PolicyOverview } from "@/lib/policy-pack/admin";
import type { PolicyError, PolicyFiles } from "@/lib/policy-pack/parse";
import type { PolicyPreview } from "@/lib/policy-pack/preview";
import { publicLabel } from "../citizen/public-label";
import type { Copy } from "./model";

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
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(String(response.status));
  return (await response.json()) as T;
}

/** Policy versions: check, activate, see what was rejected and which cases were decided again. */
export function PolicyPanel({ t, reload }: { t: Copy; reload: () => void }) {
  const [overview, setOverview] = useState<PolicyOverview | null>(null);
  const [version, setVersion] = useState(2);
  const [files, setFiles] = useState<Partial<PolicyFiles>>({});
  // Remounts the file input so it never shows files that are no longer held.
  const [picker, setPicker] = useState(0);
  const [preview, setPreview] = useState<PolicyPreview | null>(null);
  const [errors, setErrors] = useState<PolicyError[]>([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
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
    return <section className="rv-card"><p>{t("Policy updates are not installed on this database.", "इस डेटाबेस पर नीति अद्यतन स्थापित नहीं है।", "या डेटाबेसवर धोरण अद्यतन बसवलेले नाही.")}</p></section>;

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setStatus("");
    setErrors([]);
    try {
      await work();
    } catch (error: unknown) {
      const code = (error as Error).message;
      setStatus(
        code === "409"
          ? t("Cases changed just now. Try again.", "मामले अभी बदले। फिर कोशिश करें।", "प्रकरणे आत्ताच बदलली. पुन्हा प्रयत्न करा.")
          : code === "422"
            ? t("Check the report ID and date.", "शिकायत क्रमांक और तारीख जाँचें।", "तक्रार क्रमांक आणि तारीख तपासा.")
            : t("That did not work. Nothing changed.", "यह नहीं हुआ। कुछ नहीं बदला।", "हे झाले नाही. काहीही बदलले नाही."),
      );
    } finally {
      setBusy(false);
      setConfirmReset(false);
    }
  }

  const check = () =>
    run(async () => {
      const result = await call<{ errors: PolicyError[]; preview: PolicyPreview | null }>({ op: "preview", version, files });
      setPreview(result.preview);
      setErrors(result.errors);
    });

  const finish = async (result: ActivationResult) => {
    setPreview(null);
    setErrors(result.errors);
    if (result.outcome !== "REJECTED") {
      setFiles({});
      setPicker((n) => n + 1);
    }
    setStatus(
      result.outcome === "REJECTED"
        ? t("Rejected. The active version is unchanged.", "अस्वीकार। सक्रिय संस्करण वही है।", "नाकारले. सक्रिय आवृत्ती तीच आहे.")
        : result.outcome === "UNCHANGED"
          ? t("Already active. Nothing changed.", "पहले से सक्रिय। कुछ नहीं बदला।", "आधीच सक्रिय. काहीही बदलले नाही.")
          : `${t("Done. Cases decided again:", "हो गया। दोबारा तय मामले:", "झाले. पुन्हा ठरवलेली प्रकरणे:")} ${result.casesChanged}`,
    );
    await load();
    reload();
  };

  async function pick(list: FileList | null) {
    const next: Partial<PolicyFiles> = {};
    for (const file of Array.from(list ?? [])) {
      const text = await file.text();
      const key = fileKind(text);
      if (key) next[key] = text;
      else setStatus(`${file.name}: ${t("not a policy file", "यह नीति फ़ाइल नहीं है", "ही धोरण फाइल नाही")}`);
    }
    setFiles(next);
    setPreview(null);
  }

  const name = (id: string | null) => (id ? publicLabel(t, id) : "—");

  return (
    <section className="rv-card" aria-busy={busy}>
      <h2>{t("Policy updates", "नीति अद्यतन", "धोरण अद्यतने")}</h2>
      <p>{t("Active version", "सक्रिय संस्करण", "सक्रिय आवृत्ती")}: <strong>V{overview.version}</strong></p>
      <label>
        {t("Version to apply", "लागू करने का संस्करण", "लागू करायची आवृत्ती")}
        <select value={version} onChange={(e) => { setVersion(Number(e.target.value)); setPreview(null); }}>
          {overview.available.map((v) => <option key={v} value={v}>V{v}</option>)}
        </select>
      </label>
      <label>
        {t("Replace files (optional)", "फ़ाइलें बदलें (वैकल्पिक)", "फाइल बदला (ऐच्छिक)")}
        <input key={picker} type="file" accept=".csv" multiple onChange={(e) => void pick(e.target.files)} />
      </label>
      <button type="button" disabled={busy} onClick={check}>{t("Check changes", "बदलाव जाँचें", "बदल तपासा")}</button>
      <button type="button" disabled={busy} onClick={() => run(async () => finish(await call<ActivationResult>({ op: "activate", version, files })))}>
        {t("Activate", "सक्रिय करें", "सक्रिय करा")} V{version}
      </button>
      {status && <p role="status">{status}</p>}
      {errors.length > 0 && (
        <ul role="alert">
          {errors.slice(0, 20).map((e, i) => (
            <li key={i}>{e.file} {t("line", "पंक्ति", "ओळ")} {e.row}: {e.cause}</li>
          ))}
        </ul>
      )}
      {preview && (
        <div>
          <h3>{t("If activated", "सक्रिय करने पर", "सक्रिय केल्यास")}</h3>
          <p>
            {t("New departments", "नए विभाग", "नवे विभाग")}: {preview.addedDepartments.length} ·{" "}
            {t("New categories", "नई श्रेणियाँ", "नव्या श्रेणी")}: {preview.addedCategories.length} ·{" "}
            {t("Category changes", "श्रेणी बदलाव", "श्रेणी बदल")}: {preview.changedCategories.length} ·{" "}
            {t("Local rules", "स्थानीय नियम", "स्थानिक नियम")}: {preview.localRules}
          </p>
          <ul>
            {preview.changedCategories.slice(0, 10).map((c) => (
              <li key={c.id + c.field}>{name(c.id)}: {c.field} {c.from || "—"} → {c.to || "—"}</li>
            ))}
          </ul>
          {preview.cases.length > 0 && (
            <ul>
              {preview.cases.map((c) => (
                <li key={c.id + c.field}>
                  <strong>{c.id}</strong>: {c.field === "departmentId" ? `${name(c.from)} → ${name(c.to)}` : `${c.from || "—"} → ${c.to}`}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <h3>{t("Cases to decide again", "दोबारा तय होने वाले मामले", "पुन्हा ठरवायची प्रकरणे")}</h3>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await call({ op: "mark", report: report.trim().toUpperCase(), submittedOn: submittedOn || null });
            setStatus(t("Added. It follows the next activation.", "जोड़ा गया।", "जोडले."));
            setReport("");
          });
        }}
      >
        <label>{t("Report ID", "शिकायत क्रमांक", "तक्रार क्रमांक")}
          <input required value={report} onChange={(e) => setReport(e.target.value)} placeholder="GRV-00801" />
        </label>
        <label>{t("Earlier filing date (demo only)", "पहले की तारीख (केवल डेमो)", "आधीची तारीख (फक्त डेमो)")}
          <input type="date" value={submittedOn} onChange={(e) => setSubmittedOn(e.target.value)} />
        </label>
        <button type="submit" disabled={busy}>{t("Add case", "मामला जोड़ें", "प्रकरण जोडा")}</button>
      </form>

      {overview.decisions.length > 0 && (
        <>
          <h3>{t("Recent decisions", "हाल के निर्णय", "अलीकडील निर्णय")}</h3>
          <ul>
            {overview.decisions.map((d) => (
              <li key={d.id}>
                <strong>{d.report}</strong> V{d.version}:{" "}
                {d.held
                  ? `${t("Held for an officer", "अधिकारी के लिए रोका", "अधिकाऱ्यासाठी थांबवले")} (${d.held})`
                  : d.decision && `${name(d.previous.department)} → ${name(d.decision.departmentId)}, ${t("due", "नियत", "देय")} ${d.decision.dueOn}`}
              </li>
            ))}
          </ul>
        </>
      )}

      <h3>{t("Change log", "बदलाव लॉग", "बदल नोंद")}</h3>
      <ul>
        {overview.log.map((entry) => (
          <li key={entry.id}>
            {new Date(entry.created_at).toLocaleString()} · V{entry.version} · {entry.outcome} · {entry.actor}
            {entry.errors.length > 0 && ` · ${entry.errors[0]!.file} ${entry.errors[0]!.row}: ${entry.errors[0]!.cause}`}
          </li>
        ))}
      </ul>
      <button
        type="button"
        disabled={busy}
        onClick={() => (confirmReset ? void run(async () => finish(await call<ActivationResult>({ op: "reset" }))) : setConfirmReset(true))}
      >
        {confirmReset
          ? t("Press again to return to V1", "V1 पर लौटने के लिए फिर दबाएँ", "V1 वर परतण्यासाठी पुन्हा दाबा")
          : t("Reset for rehearsal", "अभ्यास के लिए रीसेट", "सरावासाठी रीसेट")}
      </button>
    </section>
  );
}
