"use client";

import { useEffect, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Landmark,
  BookOpen,
  Bus,
  HeartPulse,
  Leaf,
  PawPrint,
  Shield,
  Scale,
  HandHeart,
  Wheat,
  Siren,
  Users,
  Building2,
  House,
  BadgeHelp,
} from "lucide-react";
import type { OfficerQueueFilter } from "@/lib/constants/enums";
import type { OfficerQueueItem, OfficerQueueResponse } from "@/lib/types/ui";
import { groupReports, type HistoricalReport } from "@/lib/officer-history";
import { PaperSkeleton } from "@/components/paper/skeleton";

export type InsightSelection = { area?: string; department?: string; compare?: boolean };
export type QuickAction = "details" | "assign" | "set_in_progress" | "mark_resolved";

export function useOfficerHistory(enabled: boolean) {
  const [rows, setRows] = useState<HistoricalReport[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    fetch("/api/v1/officer/history", { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error();
        return res.json() as Promise<HistoricalReport[]>;
      })
      .then((data) => {
        if (!controller.signal.aborted) setRows(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [enabled, attempt]);
  return {
    rows,
    failed,
    retry: () => {
      setFailed(false);
      setAttempt((n) => n + 1);
    },
  };
}

const icons: Record<string, typeof Landmark> = {
  D004: HeartPulse,
  D006: Landmark,
  D007: House,
  D008: Building2,
  D009: HandHeart,
  D010: Scale,
  D011: BookOpen,
  D012: Bus,
  D013: Leaf,
  D014: PawPrint,
  D015: Wheat,
  D016: Shield,
  D017: Users,
  D018: HandHeart,
  D019: Siren,
  D020: BadgeHelp,
};
export function DepartmentArt({ item }: { item: OfficerQueueItem }) {
  const id =
    item.sensitive || item.identity_hiding
      ? "protected"
      : item.recommended_department_id || item.department_id || "D020";
  const Icon = icons[id];
  return Icon ? (
    <span className="pc-dept-symbol" aria-hidden>
      <Icon />
    </span>
  ) : (
    <span
      aria-hidden
      className="pc-dept"
      style={{
        backgroundImage:
          "url(/paper/" +
          (id === "protected" || /^D00[1235]$/.test(id) ? id : "protected") +
          ".webp)",
      }}
    />
  );
}

const metrics: [OfficerQueueFilter, string][] = [
  ["all", "All cases"],
  ["needs_review", "Needs review"],
  ["sla_risk", "SLA risk"],
  ["sensitive", "Sensitive"],
  ["repeat", "Repeat issues"],
];
export function CommandCentre({
  data,
  error,
  retry,
  open,
  filter,
  children,
}: {
  data: OfficerQueueResponse | null;
  error: string | null;
  retry: () => void;
  open: (item: OfficerQueueItem, action: QuickAction) => void;
  filter: (id: OfficerQueueFilter) => void;
  children: React.ReactNode;
}) {
  return (
    <section className="pc-command">
      <div className="pc-banner">
        <div>
          <span className="pc-eyebrow">Nanded district / Officer desk</span>
          <h1>
            Command <em>centre</em>
            <span>.</span>
          </h1>
        </div>
        <div aria-hidden />
      </div>
      <div className="pc-metrics">
        {metrics.map(([id, label]) => (
          <button key={id} onClick={() => filter(id)}>
            <span>
              <strong key={data?.kpis[id]}>{data?.kpis[id] ?? "—"}</strong>
              {label}
            </span>
            <i style={{ backgroundImage: "url(/paper/" + id + ".webp)" }} />
          </button>
        ))}
      </div>
      <div className="pc-panels">
        <section className="pc-priority">
          <div className="pc-row">
            <h2>Priority cases</h2>
            <button onClick={() => filter("all")}>
              Full queue <ArrowRight />
            </button>
          </div>
          <p>Up to five open reports · Critical and SLA risk first</p>
          {error ? (
            <div role="alert">
              {error} <button onClick={retry}>Try again</button>
            </div>
          ) : !data ? (
            <PaperSkeleton />
          ) : !data.items.length ? (
            <p>No open reports.</p>
          ) : (
            data.items.map((item) => {
              const hidden = item.identity_hiding || item.sensitive;
              const assigned = ["HUMAN_ASSIGNED", "AUTO_ASSIGNED"].includes(item.workflow_stage);
              const action =
                hidden ||
                ["ANALYZING", "FAILED_ANALYSIS", "ANALYSIS_PENDING"].includes(item.workflow_stage)
                  ? "details"
                  : item.status === "In Progress"
                    ? "mark_resolved"
                    : assigned
                      ? "set_in_progress"
                      : "assign";
              const badge = hidden
                ? "Sensitive"
                : item.priority === "CRITICAL"
                  ? "Critical"
                  : item.sla_assessment?.risk_band === "HIGH"
                    ? "SLA risk"
                    : assigned || item.status === "In Progress"
                      ? item.status
                      : "Needs review";
              return (
                <div key={item.grievance_id} className="pc-task">
                  <button className="pc-main" onClick={() => open(item, "details")}>
                    <DepartmentArt item={item} />
                    <span>
                      <small>
                        {item.grievance_id} <b>{badge}</b>
                      </small>
                      <strong>
                        {hidden
                          ? "Restricted report"
                          : item.subcategory || item.category || "Awaiting classification"}
                      </strong>
                      <span>
                        {hidden
                          ? "Identity protected"
                          : [
                              item.normalized_taluka,
                              item.department_name || item.recommended_department_name,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                        {item.data_origin === "SYNTHETIC_DEMO" ? " · Demo" : ""}
                      </span>
                    </span>
                  </button>
                  <button className="pc-quick" onClick={() => open(item, action)}>
                    {
                      {
                        details: "Open",
                        assign: "Assign",
                        set_in_progress: "Start work",
                        mark_resolved: "Resolve",
                      }[action]
                    }{" "}
                    <ArrowRight />
                  </button>
                </div>
              );
            })
          )}
        </section>
        {children}
      </div>
    </section>
  );
}

export const tiles: Record<string, [number, number]> = {
  Mahur: [4, 1],
  Kinwat: [5, 1],
  Hadgaon: [3, 2],
  Himayatnagar: [4, 2],
  Ardhapur: [2, 3],
  Bhokar: [4, 3],
  Nanded: [1, 4],
  Mudkhed: [3, 4],
  Umri: [4, 4],
  Loha: [1, 5],
  Kandhar: [2, 5],
  Naigaon: [3, 5],
  Dharmabad: [5, 5],
  Mukhed: [2, 6],
  Degloor: [3, 6],
  Biloli: [4, 6],
};
export function HistorySummary({
  rows,
  open,
}: {
  rows: HistoricalReport[];
  open: (s: InsightSelection) => void;
}) {
  const areas = groupReports(rows, "area"),
    depts = groupReports(rows, "department").slice(0, 4);
  return (
    <aside className="pc-summary">
      <h2>District insights</h2>
      <p>{rows.length} synthetic historical reports · Read-only</p>
      <div className="pc-row">
        <h3>Taluka hotspots</h3>
        <button onClick={() => open({})}>
          All {areas.length} <ArrowUpRight />
        </button>
      </div>
      <div className="pc-hot">
        <div>
          {areas.slice(0, 3).map((a, i) => (
            <button key={a.name} onClick={() => open({ area: a.name })}>
              <small>0{i + 1}</small>
              {a.name}
              <b>{a.count}</b>
            </button>
          ))}
        </div>
        <button className="pc-tiny" aria-label="Explore taluka hotspots" onClick={() => open({})}>
          {areas.map((a, i) => (
            <i
              key={a.name}
              style={{
                gridColumn: tiles[a.name]?.[0],
                gridRow: tiles[a.name]?.[1],
                background: i === 0 ? "#ca3e13" : i < 7 ? "#176761" : "#64b39b",
              }}
            />
          ))}
        </button>
      </div>
      <div className="pc-row">
        <h3>Departments</h3>
        <button onClick={() => open({ compare: true })}>
          Compare <ArrowUpRight />
        </button>
      </div>
      <div className="pc-unit">
        <small>By volume</small>
        <span />
        <small>Reports</small>
        <small>On time</small>
      </div>
      {depts.map((d) => (
        <button className="pc-unit" key={d.name} onClick={() => open({ department: d.name })}>
          <span>{d.name}</span>
          <i style={{ width: (d.count * 100) / (depts[0]?.count || 1) + "%" }} />
          {d.count}
          <b>{d.rate === null ? "—" : d.rate + "%"}</b>
        </button>
      ))}
      <p>On time is the share of completed reports that met their target.</p>
    </aside>
  );
}
