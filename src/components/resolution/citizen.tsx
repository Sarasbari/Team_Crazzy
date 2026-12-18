"use client";
import { useState } from "react";
import Link from "next/link";
import { api, actionLabel, word, date, explain, type Row, type Copy, type Catalog } from "./model";
import { reviewDictation } from "@/lib/ai/dictation";
import { SiteInput, type Proof } from "./site";

export function Timeline({ row, t }: { row: Row; t: Copy }) {
  return (
    <details open className="rv-time">
      <summary>{t("Case timeline", "शिकायत का क्रम", "तक्रारीचा प्रवास")}</summary>
      <ol>
        {row.timeline?.map((event, i) => (
          <li key={i}>
            <span>{word(t, event.stage)}</span>
            <time>{date(event.at)}</time>
          </li>
        ))}
      </ol>
    </details>
  );
}
export function PrivateReceipt({
  onProgress,
  managed = false,
  siteProof,
  trainingReceipt = false,
  siteSaved,
  report,
  secret,
  t,
  back,
  again,
}: {
  report: string;
  managed?: boolean;
  onProgress?: (row: Row) => void;
  siteProof?: Proof;
  trainingReceipt?: boolean;
  siteSaved?: boolean;
  secret: string;
  t: Copy;
  back?: () => void;
  again?: () => void;
}) {
  const [row, setRow] = useState<Row>();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState("");
  async function load(action: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (action === "enroll") await api({ op: "enroll", report, siteProof }, secret);
      else if (action)
        await api(
          {
            op: "respond",
            report,
            revision: row?.revision,
            key: crypto.randomUUID(),
            action,
            note,
          },
          secret,
        );
      const current = await api<Row>({ op: "track", report }, secret);
      setRow(current);
      onProgress?.(current);
      setReady("");
      setNote("");
    } catch (e) {
      setError(explain(e, t));
    } finally {
      setBusy(false);
    }
  }
  const actions =
    row?.stage === "NEEDS_INFO"
      ? ["CLARIFY"]
      : row?.stage === "RESPONSE"
        ? [...(!row.delivered ? ["READ"] : row.disputed ? [] : ["CONFIRM"]), "DISPUTE"]
        : row?.stage === "CLOSED"
          ? ["APPEAL"]
          : [];
  return (
    <section className="rv-card">
      <div className="rv-flex">
        <strong>{report}</strong>
        <span>{row ? word(t, row.stage) : t("Private receipt", "निजी रसीद", "खाजगी पावती")}</span>
      </div>
      {managed && (
        <div className="rv-handoff" role="status">
          <strong>
            {t(
              "Delivered to the district officer’s queue",
              "जिला अधिकारी को भेजा गया",
              "जिल्हा अधिकाऱ्यांकडे पाठवले",
            )}
          </strong>
          <p>
            {t(
              "Keep your private code to confirm the repair or request another visit.",
              "निजी कोड सुरक्षित रखें।",
              "खाजगी कोड सुरक्षित ठेवा.",
            )}
          </p>
          <a href="/resolution" target="_blank" rel="noopener noreferrer">
            {t("Open staff desk", "कर्मचारी पटल खोलें", "कर्मचारी विभाग उघडा")} ↗
          </a>
        </div>
      )}
      {trainingReceipt && (
        <div className="rv-handoff">
          <strong>
            {t("Sent to Mira’s training inbox", "मीरा को भेजा गया", "मीराकडे पाठवले")}
          </strong>
          <p>
            {t(
              "Use Staff on this server. Keep this receipt open to track progress.",
              "इसी सर्वर पर कर्मचारी चुनें।",
              "याच सर्व्हरवर कर्मचारी निवडा.",
            )}
          </p>
          <a href="/resolution" target="_blank" rel="noopener noreferrer">
            {t("Open staff desk", "कर्मचारी पटल खोलें", "कर्मचारी विभाग उघडा")} ↗
          </a>
        </div>
      )}
      {siteProof && !row && <p>Site details will be sent when you join managed resolution.</p>}
      {(row?.hasSite || siteSaved) && (
        <p>{t("Site evidence attached", "स्थल का प्रमाण जोड़ा गया", "स्थळाचा पुरावा जोडला")}</p>
      )}
      {(siteSaved === false || (siteProof && row && !row.hasSite)) && (
        <p role="status">The report is saved. Site details were withheld for privacy.</p>
      )}
      <details>
        <summary>
          {t("Save your private access code", "निजी कोड सहेजें", "खाजगी कोड जतन करा")}
        </summary>
        <p>
          {t(
            "Keep this code private. It is required after you leave this page.",
            "यह कोड गोपनीय रखें।",
            "हा कोड गोपनीय ठेवा.",
          )}
        </p>
        <code>{secret}</code>
      </details>
      <div className="rv-flex">
        <button type="button" disabled={busy} onClick={() => load("")}>
          {t("View progress", "प्रगति देखें", "प्रगती पहा")}
        </button>
        {!row && !trainingReceipt && !managed && (
          <button type="button" disabled={busy} onClick={() => setReady("enroll")}>
            {t("Join managed resolution", "समाधान प्रक्रिया जोड़ें", "निराकरण प्रक्रिया जोडा")}
          </button>
        )}
        {back && (
          <button type="button" onClick={back}>
            {t("Other receipt", "अन्य रसीद", "इतर पावती")}
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {row && (
        <>
          <p>
            {row.status} · {row.department || t("Restricted", "सुरक्षित", "संरक्षित")} · {row.days}{" "}
            {t("days", "दिन", "दिवस")}
          </p>
          {row.publicNote && <blockquote>{row.publicNote}</blockquote>}
          {row.stage === "RESPONSE" && row.disputed && (
            <p role="alert">
              {t("Evidence under review", "प्रमाण की समीक्षा जारी है", "पुरावा तपासला जात आहे")}
            </p>
          )}
          {row.stage === "RESPONSE" && row.reminder && !row.disputed && (
            <p>
              {t("Reminder · Please review the result", "कृपया परिणाम देखें", "कृपया निकाल तपासा")}
            </p>
          )}
          {row.deadline && row.stage === "RESPONSE" && (
            <p>
              {t("Reply by", "उत्तर की तिथि", "उत्तर द्या")} {date(row.deadline)} IST
            </p>
          )}
          {row.outcome && row.stage === "CLOSED" && (
            <p>
              {row.outcome === "CITIZEN_CONFIRMED"
                ? t("Closed with your confirmation", "आपकी पुष्टि से बंद", "आपल्या पुष्टीने बंद")
                : t(
                    "Closed after administrative review",
                    "प्रशासनिक समीक्षा से बंद",
                    "प्रशासकीय तपासणीनंतर बंद",
                  )}
            </p>
          )}
          {actions.length > 0 && (
            <label>
              {t("Details or reason", "विवरण या कारण", "तपशील किंवा कारण")}
              <textarea
                maxLength={800}
                value={note}
                onChange={(e) => {
                  setNote(e.target.value);
                  setReady("");
                }}
              />
            </label>
          )}
          <div className="rv-flex">
            {actions.map((a) => (
              <button
                type="button"
                key={a}
                data-action={a}
                disabled={busy || (["APPEAL", "DISPUTE", "CLARIFY"].includes(a) && !note.trim())}
                onClick={() => setReady(a)}
              >
                {actionLabel(t, a)}
              </button>
            ))}
            {row.stage === "CLOSED" && again && (
              <button type="button" onClick={again}>
                {t("Report it again", "फिर दर्ज करें", "पुन्हा नोंदवा")}
              </button>
            )}
          </div>
        </>
      )}
      {ready && (
        <div className="rv-confirm">
          <p>
            {ready === "enroll"
              ? t(
                  "Move this report to named staff review. The old officer controls will be locked.",
                  "नामित कर्मचारी इस शिकायत का प्रबंधन करेंगे।",
                  "नियुक्त कर्मचारी तक्रार हाताळतील.",
                )
              : actionLabel(t, ready)}{" "}
            · {report}
          </p>
          <button type="button" className="rv-primary" disabled={busy} onClick={() => load(ready)}>
            {t("Confirm", "पुष्टि करें", "पुष्टी करा")}
          </button>
          <button type="button" onClick={() => setReady("")}>
            {t("Cancel", "रद्द करें", "रद्द करा")}
          </button>
        </div>
      )}
      {row && <Timeline row={row} t={t} />}
    </section>
  );
}

export function CitizenDesk({ catalog, t, demo }: { catalog: Catalog; t: Copy; demo: boolean }) {
  const [receipt, setReceipt] = useState<{
    report: string;
    secret: string;
    trainingReceipt?: boolean;
    siteSaved?: boolean;
  }>();
  const [site, setSite] = useState<{ proof?: Proof; pending: boolean }>({ pending: false });
  const [prior, setPrior] = useState<typeof receipt>();
  const [draft, setDraft] = useState("");
  const [cat, setCat] = useState("C007");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mode, setMode] = useState(demo);
  const [original, setOriginal] = useState("");
  const [protect, setProtect] = useState(false);
  if (receipt)
    return (
      <PrivateReceipt
        key={receipt.report}
        {...receipt}
        t={t}
        back={() => {
          setReceipt(undefined);
          setMode(false);
        }}
        again={
          demo
            ? () => {
                setPrior(receipt);
                setReceipt(undefined);
                setMode(true);
              }
            : undefined
        }
      />
    );
  return (
    <section className="rv-card">
      <div className="rv-flex">
        {demo ? (
          <button aria-pressed={mode} onClick={() => setMode(true)}>
            {t("New report", "नई शिकायत", "नवीन तक्रार")}
          </button>
        ) : (
          <Link href="/">{t("New report", "नई शिकायत", "नवीन तक्रार")}</Link>
        )}
        <button aria-pressed={!mode} onClick={() => setMode(false)}>
          {t("Track existing complaint", "शिकायत की स्थिति", "तक्रार तपासा")}
        </button>
      </div>
      {mode && demo ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (site.pending || busy) return;
            setBusy(true);
            setError("");
            const secret = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
              b.toString(16).padStart(2, "0"),
            ).join("");
            try {
              const result = await api<{ report: string; siteSaved?: boolean }>(
                {
                  op: "demo_intake",
                  description: draft,
                  category: cat,
                  siteProof: site.proof,
                  key: crypto.randomUUID(),
                  origin: prior?.report,
                  protect,
                },
                secret,
                undefined,
                prior?.secret,
              );
              setReceipt({
                report: result.report,
                secret,
                trainingReceipt: true,
                siteSaved: result.siteSaved,
              });
              setSite({ pending: false });
              setDraft("");
              setOriginal("");
              setPrior(undefined);
              setProtect(false);
            } catch (e) {
              setError(explain(e, t));
            } finally {
              setBusy(false);
            }
          }}
        >
          <h2>{t("What happened?", "क्या हुआ?", "काय झाले?")}</h2>
          <p>
            {t(
              "This report goes to Mira on this training server. Use fictional examples only.",
              "प्रशिक्षण के लिए केवल काल्पनिक जानकारी दें।",
              "प्रशिक्षणासाठी फक्त काल्पनिक माहिती द्या.",
            )}
          </p>
          {prior && <p>Related to {prior.report}</p>}
          <label>
            {t("Training category", "प्रशिक्षण श्रेणी", "प्रशिक्षण प्रकार")}
            <select value={cat} onChange={(e) => setCat(e.target.value)}>
              {catalog.categories.map((c) => (
                <option value={c.id} key={c.id}>
                  {c.id} · {c.name}
                </option>
              ))}
            </select>
          </label>
          <p>
            Vazirabad · Nanded · {catalog.categories.find((c) => c.id === cat)?.days}{" "}
            {t("days", "दिन", "दिवस")}
          </p>
          <label>
            {t("Describe the issue", "समस्या लिखें", "समस्या लिहा")}
            <textarea
              name="description"
              required
              minLength={5}
              maxLength={2000}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
          </label>
          <SiteInput onChange={setSite} t={t} />
          <div className="rv-flex">
            <button
              type="button"
              onClick={() => {
                const clean = reviewDictation(draft);
                setOriginal(draft);
                setDraft(clean.draft);
                setProtect((v) => v || clean.protected);
                setError(
                  clean.needs_confirmation
                    ? t("Review the wording before saving.", "विवरण जाँचें।", "तपशील तपासा.")
                    : "",
                );
              }}
            >
              {t("Review dictation", "आवाज़ जाँचें", "मजकूर तपासा")}
            </button>
            {original && (
              <button
                type="button"
                onClick={() => {
                  setDraft(original);
                  setOriginal("");
                }}
              >
                {t("Use original", "मूल पाठ", "मूळ वापरा")}
              </button>
            )}
            <button disabled={busy || site.pending} className="rv-primary">
              {t("Save report", "दर्ज करें", "नोंदवा")}
            </button>
          </div>
        </form>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            setReceipt({
              report: String(f.get("id")).toUpperCase(),
              secret: String(f.get("token")),
            });
          }}
        >
          <label>
            {t("Receipt ID", "रसीद", "पावती")}
            <input name="id" required pattern="GRV-[0-9]{5,}" placeholder="GRV-00801" />
          </label>
          <label>
            {t("Private access code", "निजी कोड", "खाजगी कोड")}
            <input name="token" type="password" required pattern="[a-f0-9]{64}" />
          </label>
          <button className="rv-primary">{t("Open receipt", "रसीद खोलें", "पावती उघडा")}</button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
