"use client";
/** The Collector's overview: what needs a decision, how the district is doing, and the rules in force. */
import { useEffect, useState } from "react";
import { ArrowUpRight, List, Printer, Volume2, VolumeX } from "lucide-react";

import { intervention, morningBrief, type DistrictCase } from "@/lib/engines/brief";
import { dayInIndia, PHASES, phaseOf } from "@/lib/engines/overview";
import { publicLabel } from "../citizen/public-label";
import { DepartmentBars, Journey, MonthlyFlowChart, phaseName, TalukaMap } from "./district-charts";
import { api, word, type Catalog, type Copy } from "./model";
import { RuleBook } from "./rule-book/rule-book";
import { alertNames } from "./staff-copy";

interface BoardItem extends Omit<DistrictCase, "department"> {
  department: string | null;
  category: string | null;
  area: string | null;
  worker: string | null;
  job: string | null;
  filed: string;
  submitted: string | null;
  closed: string | null;
  confirmed: boolean;
  /** False for sample history, true for live work. Absent on a training desk. */
  live?: boolean;
  reported?: string;
  resolved?: string | null;
}
type Case = BoardItem & { reported: string; solved: string | null };

export interface DistrictBoardProps {
  total: number;
  t: Copy;
  catalog: Catalog;
  version: number;
  open: (id: string) => void;
  demo: boolean;
  reload: () => void;
  /** Whether the full report list is showing under the overview. */
  browsing: boolean;
  browse: () => void;
}

const day = 86_400_000;

const dated = (x: BoardItem): Case => ({
  ...x,
  reported: x.reported ?? dayInIndia(x.filed) ?? "",
  solved: x.resolved ?? (x.stage === "CLOSED" ? dayInIndia(x.closed) : null),
});

const groupBy = (rows: readonly Case[], key: "category" | "worker") => {
  const groups = new Map<string, Case[]>();
  for (const row of rows) {
    const name = row[key];
    if (name) groups.set(name, [...(groups.get(name) ?? []), row]);
  }
  return [...groups].sort((a, b) => b[1].length - a[1].length);
};

export function DistrictBoard({ t, catalog, version, open, demo, total, reload, browsing, browse }: DistrictBoardProps) {
  const [data, setData] = useState<Case[]>();
  const [failed, setFailed] = useState(false);
  const [limited, setLimited] = useState(false);
  const [now, setNow] = useState(0);
  const [period, setPeriod] = useState(0);
  const [unit, setUnit] = useState("");
  const [liveOnly, setLiveOnly] = useState(false);
  const [focus, setFocus] = useState<{ name: string; match: (x: Case) => boolean }>();
  const [limit, setLimit] = useState(8);
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    api<{ items: BoardItem[]; limited?: boolean }>({ op: "dashboard", history: true }, undefined, ctrl.signal)
      .then((r) => {
        if (ctrl.signal.aborted) return;
        setData(r.items.map(dated));
        setLimited(!!r.limited);
        setNow(Date.now());
        setFailed(false);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setFailed(true);
      });
    return () => ctrl.abort();
  }, [version]);
  useEffect(() => () => window.speechSynthesis?.cancel(), []);

  if (!data && !failed) return <progress />;

  const all = data ?? [];
  const liveCount = all.filter((x) => x.live).length;
  const mixed = liveCount > 0 && all.some((x) => x.live === false);
  const rows = all.filter(
    (x) =>
      (!liveOnly || x.live) &&
      (!unit || unit === x.department) &&
      (!period || Date.parse(x.reported) >= now - period * day),
  );
  // Sample history is for graphs. Decisions come from live work whenever there is any.
  const current = rows.filter((x) => x.live);
  const actionable = current.length ? current : rows;
  // The brief engine reads an empty department as unrouted.
  const brief = morningBrief(actionable, now);
  const flagged = actionable.filter((x) => intervention(x, now));

  const locale = t("en-IN", "hi-IN", "mr-IN");
  const dates = (value: string) => new Date(value).toLocaleDateString(locale, { day: "numeric", month: "short", year: "2-digit" });
  const unitName = (id: string | null) => catalog.departments.find((d) => d.id === id)?.name ?? id ?? "—";
  const late = (x: Case) => x.stage !== "CLOSED" && Date.parse(x.due ?? "") < now;
  const reasons: Record<string, string> = {
    urgent: t("Critical priority", "अति आवश्यक", "अत्यावश्यक"),
    challenge: t("Closure challenged", "समाधान पर आपत्ति", "निकालावर आक्षेप"),
    owner: t("No department yet", "विभाग तय नहीं", "विभाग ठरलेला नाही"),
    blocked: t("Work is blocked", "काम रुका है", "काम अडकले आहे"),
    repeat: t("Repeat or returned work", "दोबारा काम", "पुन्हा काम"),
    risk: t("Deadline at risk", "समय सीमा का जोखिम", "मुदतीचा धोका"),
    late: t("Overdue", "विलंबित", "मुदत संपली"),
  };
  const title = (x: Case) =>
    `${x.category ? publicLabel(t, x.category) : t("Restricted report", "सुरक्षित शिकायत", "संरक्षित तक्रार")} · ${x.area || t("District", "ज़िला", "जिल्हा")}`;
  const headline = brief.length
    ? `${brief.length} ${brief.length === 1 ? t("thing needs your decision", "निर्णय आपका बाकी है", "निर्णय तुमचा बाकी आहे") : t("things need your decision", "निर्णय आपके बाकी हैं", "निर्णय तुमचे बाकी आहेत")}`
    : t("Nothing needs your decision", "अभी कोई निर्णय बाकी नहीं", "सध्या कोणताही निर्णय बाकी नाही");

  const pick = (name: string, match: (x: Case) => boolean) => {
    setFocus({ name, match });
    setLimit(8);
    requestAnimationFrame(() => document.getElementById("p9-focus")?.scrollIntoView({ block: "center" }));
  };

  const readAloud = () => {
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    const text = [
      headline,
      ...brief.map(({ row, issue }) => `${title(row)}. ${reasons[issue]}.`),
      ...PHASES.map((phase) => `${phaseName(t, phase)}: ${rows.filter((x) => phaseOf(x.stage) === phase).length}.`),
    ].join(". ");
    const voice = new SpeechSynthesisUtterance(text);
    voice.lang = locale;
    voice.onend = () => setSpeaking(false);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(voice);
    setSpeaking(true);
  };

  const filter = <T,>(set: (value: T) => void, value: T) => {
    set(value);
    setFocus(undefined);
  };
  const selected = focus ? rows.filter(focus.match) : [];
  const closed = rows.filter((x) => x.stage === "CLOSED");
  const timed = closed.filter((x) => x.due && x.closed);
  const onTime = timed.length
    ? Math.round((100 * timed.filter((x) => Date.parse(x.closed!) <= Date.parse(x.due!)).length) / timed.length) + "%"
    : "—";
  const alerts = alertNames(t);

  return (
    <section className="p9-board p9-district dv">
      <header>
        <div>
          <small>
            {t("Nanded district", "नांदेड़ जिला", "नांदेड जिल्हा")} · {demo ? t("Demo", "डेमो", "डेमो") : t("Updated", "अद्यतन", "अद्ययावत")}{" "}
            {new Date(now).toLocaleTimeString(locale)}
          </small>
          <h2>{headline}</h2>
        </div>
        <nav>
          {mixed && (
            <>
              <button type="button" aria-pressed={!liveOnly} onClick={() => filter(setLiveOnly, false)}>
                {t("All records", "सभी रिकॉर्ड", "सर्व नोंदी")} · {all.length}
              </button>
              <button type="button" aria-pressed={liveOnly} onClick={() => filter(setLiveOnly, true)}>
                {t("Live only", "केवल नई", "फक्त नव्या")} · {liveCount}
              </button>
            </>
          )}
          <button type="button" aria-pressed={speaking} onClick={readAloud}>
            {speaking ? <VolumeX size={17} /> : <Volume2 size={17} />}
            {speaking ? t("Stop", "रोकें", "थांबवा") : t("Read aloud", "सुनें", "ऐका")}
          </button>
          <select aria-label="Period" value={period} onChange={(e) => filter(setPeriod, +e.target.value)}>
            <option value={0}>{t("All dates", "सभी तिथियाँ", "सर्व तारखा")}</option>
            {[7, 30, 90, 365].map((n) => (
              <option value={n} key={n}>
                {n} {t("days", "दिन", "दिवस")}
              </option>
            ))}
          </select>
          <select aria-label="Department filter" value={unit} onChange={(e) => filter(setUnit, e.target.value)}>
            <option value="">{t("All departments", "सभी विभाग", "सर्व विभाग")}</option>
            {catalog.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </nav>
      </header>
      {failed && <p role="alert">{t("Refresh failed. Check the last update time.", "अपडेट विफल", "अद्ययावत झाले नाही")}</p>}
      {!liveOnly && mixed && (
        <p className="dv-note">
          {t("Includes sample history, kept apart from live work.", "इसमें नमूना इतिहास शामिल है।", "यात नमुना इतिहास समाविष्ट आहे.")}
          {all.length !== total && ` ${t("Inbox total", "कुल शिकायतें", "एकूण तक्रारी")} ${total}.`}
        </p>
      )}

      <section className="pn-brief dv-brief">
        <div className="pn-controls">
          <h3>{t("For your decision", "आपके निर्णय के लिए", "तुमच्या निर्णयासाठी")}</h3>
          <small>
            {current.length ? t("From live reports", "नई शिकायतों से", "नव्या तक्रारींतून") + " · " : ""}
            {dates(new Date(now).toISOString())}
          </small>
        </div>
        {limited && (
          <p role="status">
            {t("Priority feed unavailable. Showing workflow and deadline exceptions only.", "केवल समय और स्थिति उपलब्ध है।", "फक्त स्थिती व मुदत उपलब्ध आहे.")}
          </p>
        )}
        {!brief.length && <p>{t("No exceptions in this selection.", "कोई अपवाद नहीं।", "या निवडीत अपवाद नाहीत.")}</p>}
        <div className="dv-decisions">
          {brief.map(({ row: x, issue }) => (
            <article key={x.id} data-issue={issue}>
              <strong>{title(x)}</strong>
              <p>{reasons[issue]}</p>
              <p>
                {!x.category ? t("Restricted desk", "सुरक्षित कक्ष", "संरक्षित कक्ष") : x.department ? unitName(x.department) : t("Coordination required", "समन्वय आवश्यक", "समन्वय आवश्यक")}
                {" · "}
                {word(t, x.stage)}
              </p>
              {x.due && (
                <p>
                  {late(x) ? t("Overdue since", "लंबित", "विलंबित") : t("Due", "अंतिम तिथि", "मुदत")} {dates(x.due)}
                </p>
              )}
              {x.alert && <p>{alerts[x.alert] ?? t("Needs review", "समीक्षा करें", "तपासा")}</p>}
              <p className="pn-reference">{x.id}</p>
              <button type="button" onClick={() => open(x.id)}>
                {issue === "owner" ? t("Check department", "विभाग जाँचें", "विभाग तपासा") : t("Open report", "शिकायत देखें", "तक्रार पहा")} →
              </button>
            </article>
          ))}
        </div>
        {flagged.length > brief.length && (
          <button type="button" onClick={() => pick(t("Needs attention", "ध्यान दें", "लक्ष द्या"), (x) => flagged.some((f) => f.id === x.id))}>
            {t("See all flagged cases", "सभी अपवाद", "सर्व अपवाद")} · {flagged.length} ↓
          </button>
        )}
      </section>

      <Journey t={t} rows={rows} pick={pick} />
      <div className="dv-two">
        <MonthlyFlowChart t={t} rows={rows} pick={pick} now={now} />
        <TalukaMap t={t} rows={rows} pick={pick} />
      </div>
      <DepartmentBars t={t} rows={rows} pick={pick} name={unitName} />

      {focus && (
        <article id="p9-focus">
          <header>
            <h3>
              {focus.name} · {selected.length}
            </h3>
            <button type="button" onClick={() => setFocus(undefined)}>
              {t("Close", "बंद करें", "बंद करा")}
            </button>
          </header>
          {selected.slice(0, limit).map((x) => (
            <button type="button" className="p9-line" key={x.id} onClick={() => open(x.id)}>
              <b>{x.id}</b>
              <span>{unitName(x.department)}</span>
              <span>{word(t, x.stage)}</span>
              <ArrowUpRight size={17} />
            </button>
          ))}
          {selected.length > limit && (
            <button type="button" onClick={() => setLimit(limit + 12)}>
              {t("More", "और", "आणखी")}
            </button>
          )}
        </article>
      )}

      <RuleBook t={t} reload={reload} onOpen={open} />

      <details className="sd-trends">
        <summary>{t("More figures", "और आँकड़े", "आणखी आकडे")}</summary>
        <div className="p9-charts">
          <article>
            <h3>{t("Closed cases", "बंद शिकायतें", "बंद तक्रारी")}</h3>
            <p>
              {t("Closed on time", "समय पर बंद", "वेळेत बंद")} · {onTime}
            </p>
            <p>
              {t("Citizen confirmed", "नागरिक पुष्टि", "नागरिक पुष्टी")} · {closed.filter((x) => x.confirmed).length}
            </p>
          </article>
          <article>
            <h3>{t("Most common problems", "मुख्य समस्याएँ", "मुख्य समस्या")}</h3>
            <div className="p9-bars">
              {groupBy(rows, "category")
                .slice(0, 6)
                .map(([id, group]) => (
                  <button type="button" key={id} onClick={() => pick(publicLabel(t, id), (x) => x.category === id)}>
                    <span>{publicLabel(t, id)}</span>
                    <b>{group.length}</b>
                  </button>
                ))}
            </div>
          </article>
          <article>
            <h3>{t("Field teams", "कार्य दल", "पथके")}</h3>
            <div className="p9-bars">
              <small>{t("Jobs / Submitted / Completed / Returned", "कार्य / प्रस्तुत / पूर्ण / वापस", "काम / सादर / पूर्ण / परत")}</small>
              {groupBy(rows, "worker").map(([worker, group]) => {
                const jobs = [...new Map(group.map((x) => [x.job, x])).values()];
                return (
                  <button type="button" key={worker} onClick={() => pick(worker, (x) => x.worker === worker)}>
                    {worker}
                    <b>
                      {[jobs.length, jobs.filter((x) => x.stage === "VERIFY").length, jobs.filter((x) => x.stage === "CLOSED").length, jobs.filter((x) => x.returned).length].join(" / ")}
                    </b>
                  </button>
                );
              })}
            </div>
          </article>
        </div>
      </details>

      <div className="dv-foot">
        <button type="button" aria-expanded={browsing} onClick={browse}>
          <List size={17} />
          {browsing ? t("Hide the report list", "सूची छिपाएँ", "यादी लपवा") : `${t("See all reports", "सभी शिकायतें देखें", "सर्व तक्रारी पहा")} · ${total}`}
        </button>
        <button type="button" onClick={() => window.print()}>
          <Printer size={17} />
          {t("Print one-page brief", "दैनिक सार छापें", "दैनिक आढावा छापा")}
        </button>
      </div>
    </section>
  );
}
