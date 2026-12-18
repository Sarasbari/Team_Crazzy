"use client";
import { useEffect, useState } from "react";
import {
  api,
  actionLabel,
  word,
  date,
  explain,
  type Row,
  type Desk,
  type Copy,
  type Catalog,
} from "./model";
import { Timeline } from "./citizen";
import { SiteView } from "./site";
import { TaskList } from "./operations";

function actions(d: Desk, r: Row): string[] {
  if (d.role === "admin") return r.stage === "CLOSED" ? [] : ["ESCALATE"];
  const workflow: Record<string, Record<string, string[]>> = {
    officer: {
      ROUTING: r.protected ? ["ASSIGN"] : ["ASSIGN", "ASK"],
      MISROUTED: ["ASSIGN"],
      VERIFY: r.disputed ? ["REWORK"] : ["VERIFY", "REWORK"],
      DISPUTED: ["REINSPECT", "REWORK"],
      APPEAL: ["REINSPECT", "REWORK"],
      INSPECTION: ["REWORK"],
      RESPONSE: [
        ...(r.deadline &&
        Date.parse(r.deadline) <= Date.now() &&
        !r.protected &&
        !r.escalated &&
        !r.disputed
          ? ["ADMIN_CLOSE"]
          : []),
        "REINSPECT",
      ],
    },
    department: {
      ASSIGNED: ["ACCEPT", "RETURN"],
      ACKNOWLEDGED: ["ALLOCATE"],
      BLOCKED: ["ALLOCATE"],
      ALLOCATED: ["ALLOCATE"],
      QUALITY: ["QUALITY_OK", "SEND_BACK"],
    },
    worker: {
      ALLOCATED: ["START", "BLOCK"],
      RETURNED: ["START"],
      BLOCKED: ["START"],
      STARTED: [
        "SUBMIT",
        "BLOCK",
        ...(!r.protected && /^C0(01|02|03|06|07|08|09|16|23)$/.test(r.category) ? ["PHOTO"] : []),
      ],
    },
  };
  return workflow[d.role]?.[r.stage] ?? [];
}
export function CaseActions({
  desk,
  row,
  t,
  catalog,
  reload,
  dirty,
}: {
  desk: Desk;
  row: Row;
  t: Copy;
  catalog: Catalog;
  reload: () => void;
  dirty: (flag: boolean) => void;
}) {
  const [action, setAction] = useState("");
  const [hours, setHours] = useState(48);
  const [outcome, setOutcome] = useState("UNKNOWN");
  const [note, setNote] = useState("");
  const def = catalog.categories.find((c) => c.id === row.category)?.department;
  const [dept, setDept] = useState(def);
  const [worker, setWorker] = useState("");
  const [site, setSite] = useState("");
  const [relation, setRelation] = useState("NEW");
  const [image, setImage] = useState("");
  const [kind, setKind] = useState("before");
  const [view, setView] = useState("");
  useEffect(() => {
    if (!view) return;
    const hide = () => setView("");
    const timer = setTimeout(hide, 60000);
    document.addEventListener("visibilitychange", hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [view]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [key, setKey] = useState("");
  const mustNote =
    [
      "CHECK",
      "ASK",
      "RETURN",
      "REWORK",
      "SUBMIT",
      "SEND_BACK",
      "BLOCK",
      "VERIFY",
      "REINSPECT",
      "ADMIN_CLOSE",
      "ESCALATE",
    ].includes(action) ||
    (action === "ASSIGN" && (dept !== def || ["C028", "C029"].includes(row.category))) ||
    (action === "ALLOCATE" && relation === "REINSPECT");
  const needSite =
    action === "ALLOCATE" &&
    !row.job &&
    row.category === "C007" &&
    row.department === "D003" &&
    !row.protected;
  function begin(a: string) {
    setError("");
    setAction(a);
    dirty(!!a);
    setNote("");
    setKey(crypto.randomUUID());
    setImage("");
  }
  async function submit() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api({
        op: "command",
        report: row.report,
        revision: row.revision,
        key,
        action,
        note,
        ...(action === "CHECK" ? { hours, outcome } : {}),
        ...(action === "ASSIGN" ? { department: dept } : {}),
        ...(action === "ALLOCATE" ? { worker } : {}),
        ...(needSite ? { site, relation } : {}),
        ...(action === "PHOTO" ? { image, kind } : {}),
      });
      begin("");
      reload();
    } catch (e) {
      setError(explain(e, t));
    } finally {
      setBusy(false);
    }
  }
  const list = actions(desk, row);
  return (
    <section className="rv-card rv-detail" aria-label="Case detail">
      <div className="rv-flex">
        <code>{row.report}</code>
        <span className="rv-status">{word(t, row.stage)}</span>
      </div>
      <h2>{row.title}</h2>
      <p>
        {[row.category, row.department, row.location].filter(Boolean).join(" · ")} · {row.days}{" "}
        {t("days", "दिन", "दिवस")}
      </p>
      {row.description && <blockquote>{row.description}</blockquote>}
      {row.hasSite && !row.protected && desk.role !== "admin" && (
        <SiteView report={row.report} t={t} />
      )}
      {row.protected && (
        <p role="note">
          {t(
            "Protected referral. Use the approved specialist channel. Do not attach identifying evidence.",
            "सुरक्षित मामला। निजी जानकारी न जोड़ें।",
            "संरक्षित प्रकरण. वैयक्तिक माहिती देऊ नका.",
          )}
        </p>
      )}
      <dl>
        <dt>{t("Observed", "घटना", "घटना")}</dt>
        <dd>{date(row.observed)} IST</dd>
        <dt>{t("Due", "अंतिम तिथि", "अंतिम मुदत")}</dt>
        <dd>{date(row.due)}</dd>
        {row.job && (
          <>
            <dt>{t("Work order", "कार्य आदेश", "कामाचा आदेश")}</dt>
            <dd>
              #{row.job.slice(0, 8)} {row.site}
            </dd>
          </>
        )}
        {row.previous && (
          <>
            <dt>{t("Previous work", "पिछला कार्य", "मागील काम")}</dt>
            <dd>#{row.previous.slice(0, 8)}</dd>
          </>
        )}
        {row.note && (
          <>
            <dt>{t("Note", "नोट", "टीप")}</dt>
            <dd>{row.note}</dd>
          </>
        )}
        {row.proof && (
          <>
            <dt>{t("Evidence", "प्रमाण", "पुरावा")}</dt>
            <dd>{row.proof}</dd>
          </>
        )}
        {row.deadline && (
          <>
            <dt>{t("Reply by", "उत्तर तिथि", "उत्तर मुदत")}</dt>
            <dd>{date(row.deadline)}</dd>
          </>
        )}
      </dl>
      {row.checks?.map((check) => (
        <p key={check.hours}>
          {check.hours} h · {date(check.due)} IST{" "}
          {check.outcome
            ? word(t, check.outcome)
            : check.mine &&
              !row.disputed &&
              !action && (
                <button
                  disabled={!check.ready}
                  onClick={() => {
                    setHours(check.hours);
                    begin("CHECK");
                  }}
                >
                  {word(t, "CHECK")}
                </button>
              )}
        </p>
      ))}
      {row.escalated && (
        <p role="alert">{t("Escalated for attention", "वरिष्ठ समीक्षा", "वरिष्ठ तपासणी")}</p>
      )}
      {row.disputed && (
        <p role="alert">
          {t(
            "Shared proof disputed. Check the site again.",
            "प्रमाण पर आपत्ति। फिर जाँचें।",
            "पुरावा विवादित. पुन्हा तपासा.",
          )}
        </p>
      )}
      {row.photos?.map((p, i) => (
        <button
          key={p.id}
          onClick={async () => {
            try {
              const result = await api<{ image: string }>({
                op: "image",
                report: row.report,
                image: p.id,
              });
              setView(result.image);
            } catch (e) {
              setError(explain(e, t));
            }
          }}
        >
          {p.kind} · {i + 1}
        </button>
      ))}
      {view && (
        <div>
          <button onClick={() => setView("")}>× {t("Close", "बंद", "बंद")}</button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={"data:image/jpeg;base64," + view} alt="Private task evidence" />
        </div>
      )}
      {!action ? (
        <div className="rv-flex">
          {list.map((a, i) => (
            <button
              data-action={a}
              key={a}
              className={!i ? "rv-primary" : ""}
              onClick={() => begin(a)}
            >
              {actionLabel(t, a)}
            </button>
          ))}
        </div>
      ) : (
        <form
          className="rv-confirm"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          onChange={() => setKey(crypto.randomUUID())}
        >
          <strong>
            {actionLabel(t, action)} · {row.report}
          </strong>
          {action === "CHECK" && (
            <label>
              {hours} h
              <select value={outcome} onChange={(e) => setOutcome(e.target.value)}>
                {["CLEAN", "DIRTY", "UNKNOWN", "MISSED"].map((k) => (
                  <option key={k} value={k}>
                    {word(t, k)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {action === "ASSIGN" && (
            <label>
              {word(t, "department")}
              <select
                disabled={row.protected}
                value={dept}
                onChange={(e) => setDept(e.target.value)}
              >
                {catalog.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.id} · {d.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {action === "ALLOCATE" && (
            <label>
              {word(t, "worker")}
              <select
                required
                name="worker"
                value={worker}
                onChange={(e) => setWorker(e.target.value)}
              >
                <option value="">{t("Select assignee", "कर्मचारी चुनें", "कर्मचारी निवडा")}</option>
                {desk.roster
                  .filter((w) => !row.protected || w.clearance)
                  .map((w) => (
                    <option value={w.id} key={w.id}>
                      {w.person}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {needSite && (
            <>
              <label>
                {t("Confirmed landmark and entrance", "सटीक स्थान", "नेमके ठिकाण")}
                <input
                  name="site"
                  required
                  minLength={2}
                  maxLength={100}
                  value={site}
                  onChange={(e) => setSite(e.target.value)}
                />
              </label>
              <label>
                {t("Site decision", "स्थान निर्णय", "स्थळ निर्णय")}
                <select
                  value={relation}
                  name="relation"
                  onChange={(e) => setRelation(e.target.value)}
                >
                  <option value="NEW">{t("Separate job", "अलग कार्य", "स्वतंत्र काम")}</option>
                  <option value="SHARE">
                    {t("Same site and active crew", "वही स्थान और दल", "तेच ठिकाण आणि पथक")}
                  </option>
                  <option value="RECUR">
                    {t(
                      "Returned after verified cleanup",
                      "सफाई के बाद फिर आया",
                      "सफाईनंतर पुन्हा आले",
                    )}
                  </option>
                  <option value="REINSPECT">{word(t, "INSPECTION")}</option>
                </select>
              </label>
            </>
          )}
          {action === "PHOTO" ? (
            <>
              <label>
                {t("Evidence stage", "प्रमाण प्रकार", "पुरावा प्रकार")}
                <select value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option value="before">Before</option>
                  <option value="after">After</option>
                </select>
              </label>
              <label>
                {t(
                  "Private photo without faces or addresses · max 1.7 MB",
                  "निजी तस्वीर · 1.7 MB",
                  "खाजगी फोटो · 1.7 MB",
                )}
                <input
                  type="file"
                  required
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    setImage("");
                    const file = e.target.files?.[0];
                    if (!file || file.size > 1700000) {
                      setError("Image exceeds 1.7 MB");
                      return;
                    }
                    const reader = new FileReader();
                    reader.onload = () => {
                      setError("");
                      setImage(String(reader.result));
                    };
                    reader.readAsDataURL(file);
                  }}
                />
              </label>
            </>
          ) : (
            <label>
              {["ASK", "VERIFY"].includes(action) && !row.protected
                ? t("Citizen-facing message", "नागरिक संदेश", "नागरिक संदेश")
                : t(
                    "Instructions, reason or service reference",
                    "निर्देश या कारण",
                    "सूचना किंवा कारण",
                  )}
              {mustNote ? " *" : ""}
              <textarea
                name="note"
                required={mustNote}
                maxLength={800}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
          )}
          <div className="rv-flex">
            <button
              className="rv-primary"
              disabled={busy || (action === "PHOTO" && !image) || (mustNote && !note.trim())}
            >
              {t("Confirm", "पुष्टि करें", "पुष्टी करा")}
            </button>
            <button type="button" disabled={busy} onClick={() => begin("")}>
              {t("Cancel", "रद्द करें", "रद्द करा")}
            </button>
          </div>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {row.job && desk.role === "department" && !action && (
        <TaskList
          desk={desk}
          row={row}
          t={t}
          reload={reload}
          version={row.revision}
          dirty={dirty}
        />
      )}
      <Timeline row={row} t={t} />
    </section>
  );
}
