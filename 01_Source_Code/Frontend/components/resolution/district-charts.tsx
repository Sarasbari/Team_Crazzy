"use client";
/** The Collector's four graphs. Each answers one question and opens the reports behind any mark. */
import { useState, type CSSProperties } from "react";

import { NANDED_TALUKAS, type NandedTaluka } from "@/lib/constants/nanded";
import {
  departmentLoad,
  monthlyFlow,
  PHASES,
  phaseOf,
  talukaCounts,
  type OverviewRow,
  type Phase,
} from "@/lib/engines/overview";
import type { Copy } from "./model";

export interface ChartProps<R extends OverviewRow> {
  t: Copy;
  rows: readonly R[];
  /** Lists the reports behind the tapped mark. */
  pick: (name: string, match: (row: R) => boolean) => void;
}

export const phaseName = (t: Copy, phase: Phase): string =>
  ({
    waiting: t("Not started", "अभी शुरू नहीं", "अजून सुरू नाही"),
    working: t("Being worked on", "काम जारी", "काम सुरू"),
    checking: t("Waiting to be confirmed", "पुष्टि बाकी", "पुष्टी बाकी"),
    closed: t("Closed", "बंद", "बंद"),
  })[phase];

export function Journey<R extends OverviewRow>({ t, rows, pick }: ChartProps<R>) {
  const counts = PHASES.map((phase) => ({ phase, count: rows.filter((r) => phaseOf(r.stage) === phase).length }));
  const all = t("All reports", "सभी शिकायतें", "सर्व तक्रारी");
  return (
    <article className="dv-card">
      <h3>{t("Where do reports stand?", "शिकायतें कहाँ पहुँचीं?", "तक्रारी कुठे पोहोचल्या?")}</h3>
      <div className="dv-stack" aria-hidden="true">
        {counts.map(({ phase, count }) => (count ? <i key={phase} className={"dv-" + phase} style={{ flexGrow: count }} /> : null))}
      </div>
      <div className="dv-stages">
        <button type="button" onClick={() => pick(all, () => true)}>
          <b>{rows.length}</b>
          {all}
        </button>
        {counts.map(({ phase, count }) => (
          <button type="button" key={phase} onClick={() => pick(phaseName(t, phase), (r) => phaseOf(r.stage) === phase)}>
            <b>{count}</b>
            <span>
              <i className={"dv-key dv-" + phase} />
              {phaseName(t, phase)}
            </span>
          </button>
        ))}
      </div>
    </article>
  );
}

export function MonthlyFlowChart<R extends OverviewRow>({ t, rows, pick, now }: ChartProps<R> & { now: number }) {
  const months = monthlyFlow(rows, now);
  const top = Math.max(1, ...months.flatMap((m) => [m.came, m.solved]));
  const behind = months.filter((m) => m.came > m.solved).length;
  const locale = t("en-IN", "hi-IN", "mr-IN");
  const short = (month: string) =>
    new Date(month + "-01T00:00:00Z").toLocaleDateString(locale, { month: "short", timeZone: "UTC" });
  const came = t("Came in", "आईं", "आल्या");
  const solved = t("Solved", "सुलझीं", "सोडवल्या");
  return (
    <article className="dv-card">
      <h3>{t("Are we keeping up?", "क्या काम समय से हो रहा है?", "काम वेगाने होत आहे का?")}</h3>
      <p className="dv-note">
        {behind
          ? `${t("More came in than were solved in", "आने वाली शिकायतें समाधान से अधिक रहीं", "सोडवल्यापेक्षा जास्त तक्रारी आल्या")} ${behind} ${t("of", "/", "/")} ${months.length} ${t("months", "महीनों में", "महिन्यांत")}`
          : t("Every month, as many were solved as came in.", "हर महीने उतनी ही सुलझीं जितनी आईं।", "दर महिन्याला आल्या तितक्या सोडवल्या.")}
      </p>
      <div className="dv-months">
        {months.map((m) => (
          <button
            type="button"
            key={m.month}
            title={`${short(m.month)}: ${came} ${m.came}, ${solved} ${m.solved}`}
            aria-label={`${short(m.month)} ${m.month.slice(0, 4)}: ${came} ${m.came}, ${solved} ${m.solved}`}
            onClick={() => pick(`${came} · ${short(m.month)}`, (r) => r.reported.startsWith(m.month))}
          >
            <span className="dv-pair">
              <i className="dv-waiting" style={{ height: (m.came / top) * 100 + "%" }} />
              <i className="dv-closed" style={{ height: (m.solved / top) * 100 + "%" }} />
            </span>
            <small>{short(m.month)}</small>
          </button>
        ))}
      </div>
      <p className="dv-legend">
        <span><i className="dv-key dv-waiting" />{came}</span>
        <span><i className="dv-key dv-closed" />{solved}</span>
      </p>
    </article>
  );
}

/** Rough places on a four-column grid: north at the top. Not to scale. */
const PLACE: Record<NandedTaluka, [row: number, column: number]> = {
  Mahur: [1, 1],
  Kinwat: [1, 2],
  Hadgaon: [2, 2],
  Himayatnagar: [2, 3],
  Ardhapur: [3, 2],
  Bhokar: [3, 3],
  Nanded: [4, 2],
  Mudkhed: [4, 3],
  Umri: [4, 4],
  Loha: [5, 1],
  Naigaon: [5, 3],
  Dharmabad: [5, 4],
  Kandhar: [6, 1],
  Mukhed: [6, 2],
  Biloli: [6, 3],
  Degloor: [6, 4],
};

export function TalukaMap<R extends OverviewRow>({ t, rows, pick }: ChartProps<R>) {
  const { counts, unknown } = talukaCounts(rows);
  const values = NANDED_TALUKAS.map((name) => counts.get(name) ?? 0).filter(Boolean);
  const low = Math.min(...values);
  const span = Math.max(...values) - low;
  const shade = (n: number) => (!n ? 0 : !span ? 3 : 1 + Math.min(3, Math.floor(((n - low) / span) * 4)));
  return (
    <article className="dv-card">
      <h3>{t("Where are they from?", "शिकायतें कहाँ से?", "तक्रारी कुठून?")}</h3>
      <p className="dv-note">
        {t("Darker means more reports. Places are approximate.", "गहरा रंग यानी अधिक शिकायतें। स्थान अनुमानित हैं।", "गडद रंग म्हणजे जास्त तक्रारी. जागा अंदाजे आहेत.")}
      </p>
      <div className="dv-map">
        {NANDED_TALUKAS.map((name) => {
          const n = counts.get(name) ?? 0;
          const [row, column] = PLACE[name];
          return (
            <button
              type="button"
              key={name}
              className={"dv-shade" + shade(n)}
              style={{ gridRow: row, gridColumn: column } as CSSProperties}
              onClick={() => pick(name, (r) => r.area === name)}
            >
              <span>{name}</span>
              <b>{n}</b>
            </button>
          );
        })}
      </div>
      {unknown > 0 && (
        <p className="dv-note">
          {unknown} {t("without a taluka (protected or not located)", "तालुका दर्ज नहीं (सुरक्षित या अज्ञात)", "तालुका नोंद नाही (संरक्षित किंवा अज्ञात)")}
        </p>
      )}
    </article>
  );
}

export function DepartmentBars<R extends OverviewRow>({
  t,
  rows,
  pick,
  name,
}: ChartProps<R> & { name: (department: string) => string }) {
  const load = departmentLoad(rows);
  const [everyone, setEveryone] = useState(false);
  const most = Math.max(1, ...load.map((d) => d.done + d.open));
  const done = t("Work done", "काम पूरा", "काम पूर्ण");
  const open = t("Still open", "बाकी", "बाकी");
  return (
    <article className="dv-card">
      <h3>{t("Which department is falling behind?", "कौन सा विभाग पीछे है?", "कोणता विभाग मागे आहे?")}</h3>
      <p className="dv-note">{t("Most unfinished reports first.", "सबसे अधिक बाकी काम पहले।", "सर्वाधिक बाकी काम आधी.")}</p>
      <div className="dv-departments">
        {load.slice(0, everyone ? load.length : 6).map((d) => (
          <button type="button" key={d.department} onClick={() => pick(name(d.department), (r) => r.department === d.department)}>
            <span>{name(d.department)}</span>
            <span className="dv-track">
              <span className="dv-stack" style={{ width: ((d.done + d.open) / most) * 100 + "%" }}>
                {d.done > 0 && <i className="dv-closed" style={{ flexGrow: d.done }} />}
                {d.open > 0 && <i className="dv-waiting" style={{ flexGrow: d.open }} />}
              </span>
            </span>
            <b>
              {d.open} {t("open", "बाकी", "बाकी")}
            </b>
          </button>
        ))}
        {!load.length && <p>—</p>}
      </div>
      {load.length > 6 && (
        <button type="button" aria-expanded={everyone} onClick={() => setEveryone(!everyone)}>
          {everyone ? t("Show fewer", "कम दिखाएँ", "कमी दाखवा") : `${t("All departments", "सभी विभाग", "सर्व विभाग")} · ${load.length}`}
        </button>
      )}
      <p className="dv-legend">
        <span><i className="dv-key dv-closed" />{done}</span>
        <span><i className="dv-key dv-waiting" />{open}</span>
      </p>
    </article>
  );
}
