"use client";

import { useEffect, useState } from "react";
import { stats, groupReports, quarter, type HistoricalReport } from "@/lib/officer-history";
import { tiles, type InsightSelection } from "./command-centre";

const groups = ["Reports", "Open", "Completed", "On time", "Late"];
export function DistrictInsights({
  rows,
  initial,
}: {
  rows: HistoricalReport[];
  initial: InsightSelection;
}) {
  const [year, setYear] = useState(""),
    [period, setPeriod] = useState(""),
    [area, setArea] = useState(initial.area ?? ""),
    [unit, setUnit] = useState(initial.department ?? "");
  const [sort, setSort] = useState(false),
    [expanded, setExpanded] = useState(!!initial.compare);
  const [bucket, setBucket] = useState(0),
    [limit, setLimit] = useState(8);
  useEffect(() => {
    if (initial.compare) document.getElementById("compare-departments")?.scrollIntoView();
  }, [initial.compare]);
  const years = Array.from(new Set(rows.map((r) => r.submitted.slice(0, 4)))).sort();
  const annual = rows.filter((r) => r.submitted.startsWith(year));
  const matchArea = (r: HistoricalReport) => !area || r.area === area;
  const matchUnit = (r: HistoricalReport) => !unit || r.department === unit;
  const scoped = annual.filter((r) => !period || quarter(r) === period);
  const filtered = scoped.filter(matchArea).filter(matchUnit);
  const totals = stats(filtered);
  const areas = groupReports(scoped.filter(matchUnit), "area");
  const max = areas[0]?.count || 1;
  const departments = groupReports(scoped.filter(matchArea), "department");
  const volume = departments[0]?.count || 1;
  if (sort) departments.sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1));
  const trend = annual.filter(matchArea).filter(matchUnit);
  const quarters = Array.from(new Set(annual.map(quarter)))
    .sort()
    .map((q) => ({ q, ...stats(trend.filter((r) => quarter(r) === q)) }));
  const biggest = Math.max(1, ...quarters.map((q) => q.count));
  const list = filtered.filter(
    (r) =>
      bucket === 0 ||
      (bucket === 1
        ? r.days === null
        : r.days !== null &&
          (bucket === 2 || (bucket === 3 ? r.days <= r.target : r.days > r.target)))
  );
  function change() {
    setLimit(8);
    setBucket(0);
  }
  function clear() {
    change();
    setYear("");
    setUnit("");
    setPeriod("");
    setArea("");
  }
  function choose(i: number) {
    setBucket(i);
    setLimit(8);
    document.getElementById("archive")?.scrollIntoView({ block: "start" });
  }
  const counts = [
    totals.count,
    totals.open,
    totals.done,
    totals.onTime,
    totals.done - totals.onTime,
  ];
  return (
    <div className="pc-insights">
      <div className="pc-row">
        <h1>
          District <em>insights</em>
          <span>.</span>
        </h1>
        <div className="pc-filters">
          {["", ...years].map((y) => (
            <button
              key={y}
              aria-pressed={year === y}
              onClick={() => {
                change();
                setYear(y);
                setPeriod("");
              }}
            >
              {y || "All years"}
            </button>
          ))}
        </div>
      </div>
      <p>
        Read-only synthetic history · {rows.at(-1)?.submitted} – {rows[0]?.submitted} · Sensitive
        reports excluded
      </p>
      {(area || unit || period || year) && (
        <div className="pc-selection">
          <b>{filtered.length} matches</b>
          {area && (
            <button
              onClick={() => {
                change();
                setArea("");
              }}
            >
              {area} ×
            </button>
          )}
          {unit && (
            <button
              onClick={() => {
                change();
                setUnit("");
              }}
            >
              {unit} ×
            </button>
          )}
          {period && (
            <button
              onClick={() => {
                change();
                setPeriod("");
              }}
            >
              {period} ×
            </button>
          )}
          <button onClick={clear}>Reset</button>
          <button onClick={() => choose(0)}>View reports ↓</button>
        </div>
      )}
      <div className="pc-metrics">
        {groups.slice(0, 4).map((name, i) => (
          <button key={name} onClick={() => choose(i)} aria-pressed={bucket === i}>
            <span>
              {name}
              <strong>
                {i === 3 ? (totals.rate === null ? "—" : totals.rate + "%") : counts[i]}
              </strong>
              {i === 3 && (
                <small>
                  {totals.onTime} of {totals.done} completed
                </small>
              )}
            </span>
            <i
              style={{
                backgroundImage:
                  "url(/paper/" + ["all", "needs_review", "receipt", "sla_risk"][i] + ".webp)",
              }}
            />
          </button>
        ))}
      </div>
      <div className="pc-report-grid">
        <section className="pc-map">
          <h2>Taluka hotspots</h2>
          <p>Schematic · Report volume relative to the busiest area</p>
          <div className="pc-mapgrid">
            {Object.entries(tiles).map(([name, [x, y]]) => {
              const n = areas.find((r) => r.name === name)?.count ?? 0;
              return (
                <button
                  key={name}
                  style={{ gridColumn: x, gridRow: y, animationDelay: y * 38 + "ms" }}
                  className={"pc-heat" + (n === max ? 5 : Math.floor((4.8 * n) / max))}
                  aria-pressed={area === name}
                  onClick={() => {
                    change();
                    setArea(area === name ? "" : name);
                  }}
                >
                  {name}
                  <b>{n}</b>
                </button>
              );
            })}
          </div>
          <p>
            {areas[0] ? "Highest volume · " + areas[0].name + " · " + max : "No matching reports"}
          </p>
        </section>
        <section>
          <h2>Reports by quarter</h2>
          <p>By submission date · Final quarter through {rows[0]?.submitted}</p>
          <div className="pc-bars">
            {quarters.map((q) => (
              <button
                key={q.q}
                aria-label={q.q + ", " + q.open + " open, " + q.done + " completed"}
                aria-pressed={q.q === period}
                onClick={() => {
                  change();
                  setPeriod(period === q.q ? "" : q.q);
                }}
              >
                <b>{q.count}</b>
                <i style={{ height: (q.count * 115) / biggest }}>
                  <span style={{ height: (q.open * 100) / (q.count || 1) + "%" }} />
                </i>
                {q.q.slice(5)}
                <small>{q.q.slice(0, 4)}</small>
              </button>
            ))}
          </div>
          <div className="pc-legend">
            <b>Completed</b>
            <b>Open</b>
          </div>
        </section>
        <section>
          <div className="pc-row">
            <h2 id="compare-departments" style={{ scrollMarginTop: 220 }}>
              Departments
            </h2>
            <button onClick={() => setSort(!sort)}>
              Sort by {sort ? "volume" : "on-time %"} ↓
            </button>
          </div>
          <div className="pc-unit">
            <small>Department</small>
            <span />
            <small>Reports</small>
            <small>On time</small>
          </div>
          {departments.slice(0, expanded ? undefined : 5).map((d) => (
            <button
              key={d.name}
              aria-pressed={unit === d.name}
              className="pc-unit"
              onClick={() => {
                change();
                setUnit(d.name === unit ? "" : d.name);
              }}
            >
              <span>{d.name}</span>
              <i style={{ width: (d.count * 100) / volume + "%" }} />
              {d.count}
              <b>{d.rate === null ? "—" : d.rate + "%"}</b>
            </button>
          ))}
          {departments.length > 5 && (
            <button className="pc-more" onClick={() => setExpanded(!expanded)}>
              {expanded ? "Show top five" : "See all " + departments.length + " departments"}
            </button>
          )}
        </section>
      </div>
      <details>
        <summary>How to read the dashboard</summary>
        <p>
          Combine a taluka, department and quarter. Each chart keeps its own options visible.
          Summary buttons filter only the list below. Completed includes resolved and closed
          reports. On time compares elapsed calendar days with each completed report’s target. A
          dash means no completed reports.
        </p>
      </details>
      <section id="archive">
        <div className="pc-row">
          <h2>Matching reports · {list.length}</h2>
          <button onClick={clear}>Reset filters</button>
        </div>
        <div className="pc-filters">
          {groups.map((g, i) => (
            <button key={g} aria-pressed={bucket === i} onClick={() => choose(i)}>
              {g} · {counts[i]}
            </button>
          ))}
        </div>
        {list.slice(0, limit).map((r) => (
          <div className="pc-record" key={r.id}>
            <b>
              {r.id}
              <small>{r.submitted}</small>
            </b>
            <span>{r.area}</span>
            <span>{r.department}</span>
            <span>{r.status}</span>
            <span>
              {r.days ?? "—"} / {r.target} days
            </span>
          </div>
        ))}
        {!list.length && <p>No reports match these filters.</p>}
        {list.length > limit && (
          <button className="pc-more" onClick={() => setLimit(limit + 16)}>
            Show more ↓
          </button>
        )}
      </section>
    </div>
  );
}
