"use client";
/** The officer's view of a case: whose turn it is, the facts, and the other reports beside it. */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Copy as CopyIcon, ExternalLink, Hourglass, Repeat2, TriangleAlert, UserCheck, CircleCheck, History } from "lucide-react";
import { reportFields } from "@/lib/engines/report-chat";
import type { Turn } from "@/lib/engines/related-reports";
import { api, date, explain, word, type Copy, type Related, type Row } from "./model";
import { dueDate } from "./staff-copy";

/** Saved locations can repeat the same place; show each part once. */
export const placeLabel = (location: string | null | undefined) =>
  [...new Set(location?.split(",").map((part) => part.trim()).filter(Boolean))].join(", ");

export function DueChip({ row, late, now, t }: { row: Row; late: number; now: number; t: Copy }) {
  const due = Date.parse(row.due);
  if (row.stage === "CLOSED" || !Number.isFinite(due)) return null;
  const left = Math.ceil((due - now) / 86_400_000);
  const lead = late
    ? t(`Overdue by ${late} d`, `${late} दिन विलंब`, `${late} दिवस विलंब`)
    : left <= 1
      ? t("Due within a day", "एक दिन के भीतर", "एका दिवसात")
      : t(`${left} days left`, `${left} दिन शेष`, `${left} दिवस बाकी`);
  return <span className="oc-chip" data-tone={late ? "late" : "soon"}>{lead} · {dueDate(t, row.due)} IST</span>;
}

function headline(t: Copy, row: Row, turn: Turn, unit: string): string {
  const who = unit || t("the department", "विभाग", "विभाग");
  if (turn === "yours" && !["ROUTING", "MISROUTED", "VERIFY", "DISPUTED", "APPEAL", "RESPONSE"].includes(row.stage)) {
    return t("Your inspection is due", "आपका निरीक्षण बाकी है", "तुमची तपासणी बाकी आहे");
  }
  switch (row.stage) {
    case "ROUTING": return row.protected
      ? t("Refer through the approved specialist channel", "अनुमोदित विशेष माध्यम से भेजें", "मंजूर विशेष मार्गाने पाठवा")
      : t("Check and send to a department", "जाँचें और विभाग को भेजें", "तपासा व विभागाकडे पाठवा");
    case "MISROUTED": return t("Returned by the department. Send it to the right one.", "विभाग ने लौटाया। सही विभाग को भेजें।", "विभागाने परत पाठवले. योग्य विभागाकडे पाठवा.");
    case "VERIFY": return row.disputed
      ? t("The proof is disputed. Send the work back.", "प्रमाण पर आपत्ति है। काम लौटाएँ।", "पुराव्यावर आक्षेप आहे. काम परत पाठवा.")
      : t("Check the repair proof", "मरम्मत का प्रमाण जाँचें", "दुरुस्तीचा पुरावा तपासा");
    case "DISPUTED":
    case "APPEAL": return t("The citizen disagrees. Review and decide.", "नागरिक असहमत है। जाँचकर निर्णय लें।", "नागरिक असहमत आहे. तपासून निर्णय घ्या.");
    case "RESPONSE": return turn === "yours"
      ? t("The reply time is over. Close or reinspect.", "उत्तर की अवधि समाप्त। बंद करें या फिर जाँचें।", "प्रतिसादाची मुदत संपली. बंद करा किंवा पुन्हा तपासा.")
      : t("Waiting for the citizen to reply", "नागरिक के उत्तर की प्रतीक्षा", "नागरिकाच्या प्रतिसादाची प्रतीक्षा");
    case "ASSIGNED": return t(`Waiting for ${who} to accept`, `${who} की स्वीकृति की प्रतीक्षा`, `${who} स्वीकारण्याची प्रतीक्षा`);
    case "ACKNOWLEDGED": return t(`Waiting for ${who} to assign a worker`, `${who} द्वारा कर्मचारी नियुक्ति की प्रतीक्षा`, `${who} कर्मचारी नेमण्याची प्रतीक्षा`);
    case "ALLOCATED": return t("Waiting for the worker to start", "कर्मचारी के काम शुरू करने की प्रतीक्षा", "कर्मचाऱ्याने काम सुरू करण्याची प्रतीक्षा");
    case "STARTED": return t("Work is in progress", "काम जारी है", "काम सुरू आहे");
    case "BLOCKED": return t(`Work is blocked. Waiting for ${who}.`, `काम रुका है। ${who} की प्रतीक्षा।`, `काम थांबले आहे. ${who} ची प्रतीक्षा.`);
    case "QUALITY": return t(`${who} is checking the work`, `${who} काम की जाँच कर रहा है`, `${who} कामाची तपासणी करत आहे`);
    case "CLOSED": return t("Case closed", "मामला बंद", "प्रकरण बंद");
    default: return word(t, row.stage);
  }
}

export function NextStep({ t, row, turn, unit, late, title, children }: {
  t: Copy; row: Row; turn: Turn; unit: string; late: number; title?: string; children: ReactNode;
}) {
  const tone = turn === "done" ? "done" : late ? "late" : turn === "yours" ? "turn" : "wait";
  const Icon = tone === "done" ? CircleCheck : tone === "late" ? TriangleAlert : tone === "turn" ? UserCheck : Hourglass;
  const note = turn === "done" ? ""
    : turn === "yours"
      ? row.waitingDay
        ? t("Your turn. Waiting on you for over 24 hours.", "आपकी बारी। 24 घंटे से लंबित।", "तुमची पाळी. २४ तासांपासून प्रलंबित.")
        : t("Your turn.", "आपकी बारी।", "तुमची पाळी.")
      : t("Nothing needed from you now.", "अभी आपको कुछ नहीं करना है।", "आत्ता तुम्हाला काही करायचे नाही.");
  return <div className="oc-next" data-tone={tone}>
    <div className="oc-next-head">
      <Icon size={20} aria-hidden="true" />
      <p><b>{title ?? headline(t, row, turn, unit)}</b>{note && <span>{note}</span>}</p>
    </div>
    {children}
  </div>;
}

/** `anonymous` keeps the citizen's name from roles that do not need it. */
export function CaseFacts({ t, row, anonymous }: { t: Copy; row: Row; anonymous?: boolean }) {
  const text = row.description || row.dialogue?.filter((x) => x.speaker === "citizen").map((x) => x.body).join("\n") || "";
  const { location, since, impact } = reportFields(text);
  const where = placeLabel(row.location) || placeLabel(location);
  const people = impact && impact.count + " " + (impact.unit === "households" ? t("households", "घर", "घरे") : t("people", "लोग", "लोक"));
  return <dl className="oc-facts">
    <div><dt>{t("Where", "कहाँ", "कुठे")}</dt><dd>{where || t("Not given", "नहीं बताया", "सांगितले नाही")}</dd></div>
    {since && <div><dt>{t("Going on for", "कब से", "कधीपासून")}</dt><dd>{since}</dd></div>}
    {people && <div><dt>{t("Affected", "प्रभावित", "बाधित")}</dt><dd>{people}</dd></div>}
    <div><dt>{t("Reported", "दर्ज", "नोंद")}</dt><dd>{date(row.observed, t)}</dd></div>
    {!anonymous && row.reporter && !row.protected && <div><dt>{t("Reported by", "शिकायतकर्ता", "तक्रारदार")}</dt>
      <dd className="pc-portrait">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {row.portrait && <img width="28" height="28" alt="" src={row.portrait} />}
        {row.reporter}
      </dd></div>}
  </dl>;
}

export function RelatedReports({ t, row, open }: { t: Copy; row: Row; open?: (report: string) => void }) {
  const [related, set] = useState<Related>();
  const [error, fail] = useState("");
  const [busy, wait] = useState("");
  const load = useCallback((signal?: AbortSignal) => api<Related>({ op: "related", report: row.report }, undefined, signal)
    .then((data) => { set(data); fail(""); })
    .catch((e) => { if (!signal?.aborted) fail(explain(e, t)); }),
  // The copy function is rebuilt on every render; only the case decides when to reload.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [row.report]);
  useEffect(() => {
    if (row.protected) return;
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, row.protected]);

  async function decide(other: string, decision: "CONFIRMED" | "REJECTED") {
    wait(other); fail("");
    try {
      set(await api<Related>({ op: "link", report: row.report, other, decision }));
    } catch (e) {
      fail(explain(e, t));
    } finally {
      wait("");
    }
  }

  const title = t("Similar reports", "मिलती-जुलती शिकायतें", "सारख्या तक्रारी");
  // The section is always on the card, so the officer knows the lookup happened.
  const section = (count: number | undefined, body: ReactNode) => <section className="oc-block" aria-label={title}>
    <h3><CopyIcon size={16} aria-hidden="true" />{title}{count !== undefined && " · " + count}</h3>
    {body}
  </section>;

  if (row.protected) {
    return section(undefined, <p className="oc-quiet">{t("Not shown for protected reports.", "सुरक्षित शिकायतों के लिए नहीं दिखतीं।", "संरक्षित तक्रारींसाठी दाखवत नाही.")}</p>);
  }
  if (error && !related) {
    return section(undefined, <p role="status" className="oc-quiet">{t("Related reports could not load.", "संबंधित शिकायतें नहीं खुलीं।", "संबंधित तक्रारी उघडल्या नाहीत.")}{" "}
      <button type="button" onClick={() => void load()}>{t("Retry", "फिर प्रयास करें", "पुन्हा प्रयत्न करा")}</button></p>);
  }
  if (!related) {
    return section(undefined, <p role="status" className="oc-quiet">{t("Looking for related reports…", "संबंधित शिकायतें खोज रहे हैं…", "संबंधित तक्रारी शोधत आहोत…")}</p>);
  }
  const { same, returned, earlier, earlierTotal, village } = related;
  const total = same.length + returned.length + earlierTotal;
  const unchecked = same.filter((x) => x.match === "strong" || x.match === "possible").length;
  const day = (value: string) => new Date(value).toLocaleDateString(t("en-IN", "hi-IN", "mr-IN"),
    { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
  const number = (report: string, stage: string | null) => open && stage
    ? <button type="button" className="oc-grv" onClick={() => open(report)}>{report}<ExternalLink size={13} aria-hidden="true" /></button>
    : <code>{report}</code>;
  const statuses: Record<string, string> = {
    Submitted: t("Submitted", "दर्ज", "दाखल"),
    "In Progress": t("In progress", "कार्य जारी", "काम सुरू"),
    Resolved: t("Resolved", "हल हुआ", "निराकरण झाले"),
    Closed: t("Closed", "बंद", "बंद"),
  };

  return section(total, <>
    {!total && <p className="oc-quiet">{village
      ? t(`None yet. No likely duplicate, failed repair or earlier report of this type in ${village}.`,
        `अभी कोई नहीं। ${village} में इस प्रकार की पहले की शिकायत नहीं मिली।`,
        `अजून एकही नाही. ${village} येथे या प्रकारची आधीची तक्रार आढळली नाही.`)
      : t("None yet. The report names no village, so earlier reports cannot be searched.",
        "अभी कोई नहीं। शिकायत में गाँव नहीं है, इसलिए पुरानी शिकायतें नहीं खोजी जा सकतीं।",
        "अजून एकही नाही. तक्रारीत गाव नाही, त्यामुळे जुन्या तक्रारी शोधता येत नाहीत.")}</p>}
    {!!same.length && <>
      <h4><CopyIcon size={15} aria-hidden="true" />{t("Same problem", "वही समस्या", "तीच समस्या")} · {same.length}
        {!!unchecked && <span className="oc-chip" data-tone="soon">{t(`${unchecked} to check`, `${unchecked} जाँचनी हैं`, `${unchecked} तपासायच्या`)}</span>}
      </h4>
      <ul className="oc-related">{same.map((item) => <li key={item.report}>
        <div>
          <p>{number(item.report, item.stage)}
            {item.match === "strong" && <span className="oc-chip" data-tone="late">{t("Strong match", "पक्का मेल", "जवळजवळ तीच")}</span>}
            {item.match === "possible" && <span className="oc-chip">{t("Possible", "संभावित", "शक्य")}</span>}
            {item.match === "confirmed" && <span className="oc-chip" data-tone="ok">{t("Confirmed", "पुष्टि हो चुकी", "पुष्टी झाली")}</span>}
            {item.meters !== undefined && <span className="oc-chip">{item.meters} m</span>}
          </p>
          <small dir="auto">{[item.locality, day(item.filed), item.stage && word(t, item.stage)].filter(Boolean).join(" · ")}</small>
          {item.summary && <small dir="auto">“{item.summary}”</small>}
        </div>
        {(item.match === "strong" || item.match === "possible") && <div className="rv-flex">
          <button type="button" disabled={!!busy} onClick={() => void decide(item.report, "CONFIRMED")}>{t("Same problem", "वही समस्या", "तीच समस्या")}</button>
          <button type="button" disabled={!!busy} onClick={() => void decide(item.report, "REJECTED")}>{t("Not the same", "अलग है", "वेगळी आहे")}</button>
        </div>}
      </li>)}</ul>
      <small>{t("Nothing is merged. Each citizen keeps their own report number.", "कुछ भी जोड़ा नहीं जाता। हर नागरिक का क्रमांक वही रहता है।", "काहीही एकत्र होत नाही. प्रत्येक नागरिकाचा क्रमांक तोच राहतो.")}</small>
    </>}
    {!!returned.length && <>
      <h4><Repeat2 size={15} aria-hidden="true" />{t("Came back after repair", "मरम्मत के बाद फिर", "दुरुस्तीनंतर पुन्हा")} · {returned.length}</h4>
      <ul className="oc-related">{returned.map((item) => <li key={item.report}>
        <div><p>{number(item.report, item.stage)}</p>
          <small>{t(`Repaired ${day(item.repaired)} · reported again after ${item.days} days`,
            `${day(item.repaired)} को मरम्मत · ${item.days} दिन बाद फिर दर्ज`,
            `${day(item.repaired)} रोजी दुरुस्ती · ${item.days} दिवसांनी पुन्हा नोंद`)}</small></div>
      </li>)}</ul>
    </>}
    {!!earlierTotal && <>
      <h4><History size={15} aria-hidden="true" />{t("Earlier reports here", "यहाँ की पहले की शिकायतें", "येथील आधीच्या तक्रारी")} · {earlierTotal}</h4>
      <small>{t(`Same type of problem in ${village}`, `${village} में इसी प्रकार की समस्या`, `${village} येथील याच प्रकारची समस्या`)}</small>
      <ul className="oc-related">{earlier.map((item) => <li key={item.report}>
        <div>
          <p>{number(item.report, item.stage)}
            <span className="oc-chip" data-tone={item.repaired ? "ok" : "soon"}>{item.repaired
              ? t("Repaired", "मरम्मत हुई", "दुरुस्त") + " " + day(item.repaired)
              : (item.stage && word(t, item.stage)) || statuses[item.status] || item.status}</span>
          </p>
          <small>{t("Filed", "दर्ज", "नोंद")} {day(item.filed)}</small>
        </div>
      </li>)}</ul>
      {earlierTotal > earlier.length && <small>{t(`and ${earlierTotal - earlier.length} older`, `और ${earlierTotal - earlier.length} पुरानी`, `आणि ${earlierTotal - earlier.length} जुन्या`)}</small>}
    </>}
    {error && <p role="alert">{error}</p>}
  </>);
}
