"use client";
import {inspectionRates} from "@/lib/engines/brief";
import { useEffect, useState } from "react";
import { api, explain, word, type Catalog, type Row, type Desk, type Copy } from "./model";
import { ReportPager } from "@/components/ui/report-pager";

type Task = {
  id: string;
  report: string;
  worker: string;
  state: string;
  title: string;
  revision: number;
  reason: string;
  evidence: string;
  minutes: number;
  protected: boolean;
};
export function TaskList({
  desk,
  row,
  t,
  reload,
  version,
  dirty,
}: {
  desk: Desk;
  row?: Row;
  t: Copy;
  reload: () => void;
  version: number;
  dirty: (flag: boolean) => void;
}) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [form, setForm] = useState<{ item?: Task; action: string; key: string }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(1),
    [size, setSize] = useState(10);
  const report = row?.report;
  useEffect(() => {
    const controller = new AbortController();
    api<Task[]>({ op: "tasks", report }, undefined, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setTasks(data);
          setPage(1);
          setError("");
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(explain(e, t));
      });
    return () => controller.abort();
  }, [report, version, desk.member]); // eslint-disable-line react-hooks/exhaustive-deps
  const labels: Record<string, string> = {
    ADD: t("Add subtask", "उपकार्य जोड़ें", "उपकाम जोडा"),
    REASSIGN: t("Reassign", "फिर सौंपें", "पुन्हा द्या"),
    RETURN: word(t, "SEND_BACK"),
    APPROVE: t("Approve proof", "प्रमाण स्वीकारें", "पुरावा मंजूर करा"),
    READY: t("Assigned", "सौंपा", "नियुक्त"),
    ACTIVE: word(t, "STARTED"),
    SUBMITTED: word(t, "QUALITY"),
    APPROVED: t("Approved", "स्वीकृत", "मंजूर"),
  };
  function start(action: string, item?: Task) {
    dirty(!!action);
    setForm(action ? { action, item, key: crypto.randomUUID() } : undefined);
    setError("");
  }
  const a = form?.action;
  const canAdd =
    row &&
    desk.role === "department" &&
    !row.disputed &&
    ["ALLOCATED", "STARTED", "BLOCKED", "RETURNED", "QUALITY"].includes(row.stage);
  const actions = (s: string) =>
    desk.role === "worker"
      ? s === "ACTIVE"
        ? ["SUBMIT", "BLOCK"]
        : s === "READY"
          ? ["START", "BLOCK"]
          : ["START"]
      : desk.role === "department"
        ? s === "SUBMITTED"
          ? ["APPROVE", "RETURN"]
          : s === "APPROVED"
            ? []
            : ["REASSIGN"]
        : [];
  const button = (action: string, item?: Task) => (
    <button type="button" key={action} data-task={action} onClick={() => start(action, item)}>
      {labels[action] ?? word(t, action)}
    </button>
  );
  return (
    <section className={row ? "rv-subtasks" : "rv-card"} aria-label={t("Parallel tasks","समानांतर कार्य","समांतर कामे")}>
      <h3>
        {t("Parallel tasks", "समानांतर कार्य", "समांतर कामे")} · {tasks.length}
      </h3>
      {canAdd && !form && button("ADD")}
      {!tasks.length && !row && (
        <p>{t("No subtasks assigned.", "कोई उपकार्य नहीं।", "उपकाम नाही.")}</p>
      )}
      {tasks.slice((page - 1) * size, page * size).map((item) => (
        <article className="rv-rule" key={item.id}>
          <small>
            {item.report} · {item.worker} · {labels[item.state] ?? word(t, item.state)}
          </small>
          <h4>{item.title}</h4>
          {item.reason && <p>{item.reason}</p>}
          {item.evidence && (
            <p>
              {item.evidence} {item.minutes && " · " + item.minutes + " min"}
            </p>
          )}
          {!form && (
            <div className="rv-flex">
              {actions(item.state).map((action) => button(action, item))}
            </div>
          )}
        </article>
      ))}
      {tasks.length > 10 && !form && (
        <ReportPager
          total={tasks.length}
          page={page}
          size={size}
          onPage={setPage}
          onSize={(s) => {
            setSize(s);
            setPage(1);
          }}
        />
      )}
      {form && a && (
        <form
          className="rv-confirm"
          onChange={() => setForm({ ...form, key: crypto.randomUUID() })}
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            const fields = Object.fromEntries(new FormData(e.currentTarget));
            setBusy(true);
            try {
              await api({
                op: "task",
                report: form.item?.report ?? report,
                revision: form.item?.revision ?? row?.revision,
                task: form.item?.id,
                action: a,
                key: form.key,
                ...fields,
                minutes: fields.minutes ? Number(fields.minutes) : undefined,
              });
              start("");
              reload();
            } catch (e) {
              setError(explain(e, t));
            } finally {
              setBusy(false);
            }
          }}
        >
          <strong>
            {labels[a] ?? word(t, a)} · {form.item?.title ?? report}
          </strong>
          {a === "ADD" && (
            <label>
              {t("Task description", "कार्य विवरण", "कामाचा तपशील")}
              <input required minLength={2} maxLength={150} name="title" />
            </label>
          )}
          {["ADD", "REASSIGN"].includes(a) && (
            <label>
              {word(t, "worker")}
              <select name="worker" required defaultValue="">
                <option value="">—</option>
                {desk.roster
                  .filter((w) => !(row?.protected || form.item?.protected) || w.clearance)
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.person}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {["BLOCK", "RETURN", "SUBMIT", "REASSIGN"].includes(a) && (
            <label>
              {a === "SUBMIT"
                ? t("Evidence reference", "प्रमाण", "पुरावा")
                : t("Reason", "कारण", "कारण")}
              <textarea name="note" required maxLength={800} />
            </label>
          )}
          {a === "SUBMIT" && (
            <label>
              {t("Minutes worked", "कार्य मिनट", "कामाची मिनिटे")}
              <input name="minutes" type="number" min={1} max={1440} />
            </label>
          )}
          <div className="rv-flex">
            <button disabled={busy} className="rv-primary">
              {t("Confirm task", "पुष्टि करें", "पुष्टी करा")}
            </button>
            <button type="button" disabled={busy} onClick={() => start("")}>
              {t("Cancel", "रद्द करें", "रद्द करा")}
            </button>
          </div>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

type Metrics = Record<string, number | null> & {
  breakdown: {
    department: string | null;
    reports: number;
    closed: number;
    waiting: number;
    disputed: number;
  }[];
  as_of: string;
};
export function Outcomes({
  catalog,
  demo,
  t,
  version,
}: {
  catalog: Catalog;
  demo: boolean;
  t: Copy;
  version: number;
}) {
  const [filters, setFilters] = useState(() => ({
    source: demo ? "SYNTHETIC_DEMO" : "LIVE",
    from: "2020-01-01",
    to: new Date(Date.now() + 19800000).toISOString().slice(0, 10),
    department: "",
    category: "",
  }));
  const [data, setData] = useState<Metrics>();
  const [error, setError] = useState("");
  useEffect(() => {
    const ctrl = new AbortController();
    api<Metrics>(
      {
        op: "outcomes",
        ...filters,
        department: filters.department || undefined,
        category: filters.category || undefined,
      },
      undefined,
      ctrl.signal,
    )
      .then((d) => {
        if (!ctrl.signal.aborted) {
          setData(d);
          setError("");
        }
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) {
          setError(explain(e, t));
          setData(undefined);
        }
      });
    return () => ctrl.abort();
  }, [filters, version]); // eslint-disable-line react-hooks/exhaustive-deps
  function change(key: string, value: string) {
    setData(undefined);
    setFilters({ ...filters, [key]: value });
  }
  const rates=inspectionRates(Number(data?.due_checks),Number(data?.missing),Number(data?.clean));
  const ratio = (num: string, den: string) =>
    data?.[den] ? Math.round((100 * Number(data[num])) / Number(data[den])) + "%" : "—";
  const groups = [
    [
      t("Delivery", "सेवा", "सेवा"),
      "reports",
      "open",
      "awaiting",
      "accepted",
      "acceptance_hours",
      "verified",
      "resolution_hours",
      "overdue",
      "on_time",
      "sla_known",
      "repeat_cycles",
    ],
    [
      t("Citizen response", "नागरिक प्रतिक्रिया", "नागरिक प्रतिसाद"),
      "eligible",
      "confirmed",
      "confirmations",
      "administrative",
      "disputes",
      "appeals",
      "nonresponse",
      "undelivered",
      "escalated",
    ],
    [
      t("Field work", "क्षेत्र कार्य", "क्षेत्र काम"),
      "jobs",
      "orders_started",
      "shared",
      "recurrences",
      "due_checks",
      "clean",
      "missing",
      "suspect",
      "misrouted",
      "rework",
      "tasks",
      "timed_tasks",
      "staff_minutes",
    ],
  ];
  const labels: Record<string, string> = {
    reports: t("Reports submitted", "दर्ज शिकायतें", "नोंदवलेल्या तक्रारी"),
    open: t("Open reports", "खुली शिकायतें", "खुल्या तक्रारी"),
    awaiting: t("Awaiting acceptance", "स्वीकृति की प्रतीक्षा", "स्वीकृतीची प्रतीक्षा"),
    accepted: t("Accepted", "स्वीकृत", "स्वीकारलेल्या"),
    acceptance_hours: t("Mean hours to acceptance", "स्वीकृति तक औसत घंटे", "स्वीकारण्यासाठी लागलेले सरासरी तास"),
    verified: t("First verifications", "प्रथम सत्यापन", "पहिल्या पडताळण्या"),
    resolution_hours: t("Mean hours to first verification", "प्रथम सत्यापन तक औसत घंटे", "पहिल्या पडताळणीपर्यंत सरासरी तास"),
    overdue: t("Open beyond SLA", "समय सीमा पार कर चुकी खुली शिकायतें", "मुदत संपलेल्या खुल्या तक्रारी"),
    on_time: t("Verified on time", "समय पर सत्यापित", "वेळेत पडताळलेल्या"),
    sla_known: t("Verified with known deadline", "ज्ञात समय सीमा वाली सत्यापित शिकायतें", "मुदत माहीत असलेल्या पडताळलेल्या तक्रारी"),
    repeat_cycles: t("Reopened for work", "काम के लिए दोबारा खोली गईं", "कामासाठी पुन्हा उघडलेल्या"),
    eligible: t("Response windows elapsed", "उत्तर की अवधि समाप्त", "उत्तराची मुदत संपलेली प्रकरणे"),
    confirmed: t("Confirmed in matured cohort", "अवधि पूरी होने पर पुष्ट मामले", "मुदत पूर्ण झालेल्या गटातील पुष्टी"),
    confirmations: t("All confirmations", "सभी पुष्टियाँ", "सर्व पुष्टी"),
    administrative: t("Administrative closures", "प्रशासन द्वारा बंद", "प्रशासनाने बंद केलेल्या"),
    disputes: t("Reports disputed", "विवादित शिकायतें", "आक्षेप घेतलेल्या तक्रारी"),
    appeals: t("Closures appealed", "बंद करने के विरुद्ध अपील", "तक्रार बंद केल्याविरुद्ध अपील"),
    nonresponse: t("Expired without reply · pending", "बिना उत्तर अवधि समाप्त · लंबित", "उत्तराविना मुदत संपली · प्रलंबित"),
    undelivered: t("Awaiting acknowledgment", "प्राप्ति की पुष्टि बाकी", "पोच मिळणे बाकी"),
    escalated: t("Escalations", "उच्च स्तर पर भेजी गईं", "वरिष्ठांकडे पाठवलेल्या"),
    jobs: t("Distinct work orders", "अलग कार्य आदेश", "स्वतंत्र कार्यादेश"),
    orders_started: t("Orders started", "शुरू किए गए कार्य आदेश", "सुरू केलेले कार्यादेश"),
    shared: t("Additional reports linked", "जोड़ी गई अतिरिक्त शिकायतें", "जोडलेल्या अतिरिक्त तक्रारी"),
    recurrences: t("Verified recurrences", "समस्या फिर होने की पुष्टि", "समस्या पुन्हा उद्भवल्याची पुष्टी"),
    due_checks: t("Seven-day checks due", "सातवें दिन की देय जाँचें", "सातव्या दिवशी अपेक्षित तपासण्या"),
    clean: t("Clean at day seven", "सातवें दिन साफ", "सातव्या दिवशी स्वच्छ"),
    missing: t("Missed or unknown", "छूटी या अज्ञात", "राहून गेलेल्या किंवा अज्ञात"),
    suspect: t("Challenged orders", "आपत्ति वाले कार्य आदेश", "आक्षेप घेतलेले कार्यादेश"),
    misrouted: t("Routing returns", "गलत विभाग से लौटाई गईं", "चुकीच्या विभागाकडून परत आलेल्या"),
    rework: t("Rework events", "दोबारा काम के मामले", "पुन्हा काम करावे लागलेली प्रकरणे"),
    tasks: t("Subtasks", "उपकार्य", "उपकामे"),
    timed_tasks: t("Subtasks with time", "समय दर्ज किए गए उपकार्य", "वेळ नोंदवलेली उपकामे"),
    staff_minutes: t("Recorded subtask minutes", "उपकार्यों के दर्ज मिनट", "उपकामांसाठी नोंदवलेली मिनिटे"),
  };
  return (
    <section className="rv-card rv-outcomes">
      <h2>{t("Outcomes", "परिणाम", "निकाल")}</h2>
      <p>
        {t(
          "Reports submitted during this period · IST",
          "इस अवधि की शिकायतें · IST",
          "या कालावधीतील तक्रारी · IST",
        )}{" "}
        · {filters.source === "LIVE" ? t("Live","वास्तविक","प्रत्यक्ष") : t("Synthetic","नमूना","नमुना")} ·{" "}
        {t("Resolution records", "समाधान रिकॉर्ड", "निराकरण नोंदी")}
      </p>
      <div className="rv-flex">
        {(["from", "to"] as const).map((k) => (
          <label key={k}>
            {k === "from" ? t("From", "से", "पासून") : t("Through", "तक", "पर्यंत")}
            <input type="date" value={filters[k]} onChange={(e) => change(k, e.target.value)} />
          </label>
        ))}
        <label>
          {word(t, "department")}
          <select value={filters.department} onChange={(e) => change("department", e.target.value)}>
            <option value="">{t("All departments", "सभी विभाग", "सर्व विभाग")}</option>
            {catalog.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.id} · {d.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("Category", "श्रेणी", "श्रेणी")}
          <select value={filters.category} onChange={(e) => change("category", e.target.value)}>
            <option value="">{t("All categories", "सभी श्रेणियाँ", "सर्व श्रेणी")}</option>
            {catalog.categories.map((c) => (
              <option value={c.id} key={c.id}>
                {c.id} · {c.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p role="status">…</p>}
      {data && (
        <>
          <div className="pn-fold">
            <b>{t("Did the repair last?","क्या सुधार कायम रहा?","दुरुस्ती टिकली का?")}</b>
            <p>{t("Day 7 inspection coverage","सातवें दिन जाँच","सातव्या दिवशी तपासणी")} · {rates.inspected} / {data.due_checks} · {rates.coverage==null?"—":rates.coverage+"%"}</p>
            <p>{t("Clean and uncontested among inspected sites","जाँचे गए साफ़ और निर्विवाद स्थल","तपासलेल्या स्वच्छ व निर्विवाद जागा")} · {data.clean} / {rates.inspected} · {rates.durable==null?"—":rates.durable+"%"}</p>
          </div>
          <div className="rv-kpis">
            {[
              ["confirmed", "eligible", t("Citizen confirmed", "नागरिक पुष्टि", "नागरिक पुष्टी")],
              ["on_time", "sla_known", t("Within SLA", "समय पर", "वेळेत")],
              [
                "clean",
                "due_checks",
                t("Clean at day seven", "सातवें दिन साफ", "सातव्या दिवशी स्वच्छ"),
              ],
            ].map(([n, d, label]) => (
              <div key={n}>
                {label}
                <strong>{ratio(n!, d!)}</strong>
                {data[n!]} / {data[d!]}
              </div>
            ))}
          </div>
          <p>
            {t("Confirmation uses elapsed response windows. Unacknowledged reports are shown separately. Missing checks stay in the seven-day denominator.",
              "पुष्टि में केवल वे मामले गिने जाते हैं जिनकी उत्तर अवधि समाप्त हो चुकी है। बिना पावती की शिकायतें अलग दिखाई जाती हैं। सात दिन की दर में छूटी जाँचें भी कुल में शामिल हैं।",
              "उत्तराची मुदत संपलेल्या प्रकरणांवरून पुष्टी मोजली जाते. पोच न मिळालेल्या तक्रारी स्वतंत्र दाखवल्या आहेत. सात दिवसांच्या दरासाठी एकूण संख्येत राहून गेलेल्या तपासण्याही धरल्या आहेत.")}
          </p>
          <div className="rv-metrics">
            {groups.map(([name, ...keys]) => (
              <div key={name}>
                <h3>{name}</h3>
                {keys.map((k) => (
                  <div className="rv-rule rv-flex" key={k}>
                    <span>{labels[k]}</span>
                    <b data-metric={k}>{data[k] ?? "—"}</b>
                  </div>
                ))}
              </div>
            ))}
          </div>
          <h3>{t("By department", "विभाग अनुसार", "विभागानुसार")}</h3>
          {data.breakdown.map((d) => (
            <div className="rv-rule" key={d.department ?? "unassigned"}>
              <strong>
                {catalog.departments.find((x) => x.id === d.department)?.name ?? t("Routing","विभाग चयन","विभाग निवड")}
              </strong>
              <progress aria-label={t("Closed reports","बंद शिकायतें","बंद तक्रारी")} max={d.reports} value={d.closed} />
              {d.closed} / {d.reports} {t("closed","बंद","बंद")} · {d.waiting} {labels.awaiting} · {d.disputed} {t("disputed","विवादित","विवादित")}
            </div>
          ))}
          <p>
            {t("Shared jobs count once within each selection. Staff time includes recorded subtasks only. Provider cost, time saved, exact duplicates and confirmed wrong links are unavailable. A dash means there is no measured value.",
              "हर चयन में साझा काम एक बार गिना जाता है। समय केवल दर्ज उपकार्यों का है। सेवा लागत, बचा समय, हूबहू दोहराव और गलत जुड़ाव की पुष्टि के आँकड़े उपलब्ध नहीं हैं। डैश का अर्थ है कि माप उपलब्ध नहीं है।",
              "प्रत्येक निवडीत सामायिक काम एकदाच मोजले जाते. वेळ फक्त नोंदवलेल्या उपकामांची आहे. सेवा खर्च, वाचलेला वेळ, तंतोतंत पुनरावृत्ती आणि निश्चित चुकीच्या जोडण्यांची आकडेवारी उपलब्ध नाही. रेघ म्हणजे मोजमाप उपलब्ध नाही.")}
          </p>
          <small>
            {new Date(data.as_of).toLocaleString(t("en-IN","hi-IN","mr-IN"), { timeZone: "Asia/Kolkata" })} IST
          </small>
        </>
      )}
    </section>
  );
}
