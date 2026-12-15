"use client";

import { ChevronDown, ChevronUp, X } from "lucide-react";
import type { OfficerQueueFilter } from "@/lib/constants/enums";
import type { OfficerQueueResponse } from "@/lib/types/ui";
import { cn } from "@/lib/utils";

interface KpiFilterBarProps {
  filter: OfficerQueueFilter;
  onFilterChange: (filter: OfficerQueueFilter) => void;
  kpis: OfficerQueueResponse["kpis"] | undefined;
  hotspotsOpen: boolean;
  onToggleHotspots: () => void;
  talukaFilter: string;
  onTalukaChange: (taluka: string) => void;
  talukaHotspots: OfficerQueueResponse["taluka_hotspots"] | undefined;
}

export function KpiFilterBar({
  filter,
  onFilterChange,
  kpis,
  hotspotsOpen,
  onToggleHotspots,
  talukaFilter,
  onTalukaChange,
  talukaHotspots,
}: KpiFilterBarProps) {
  const kpiChips: Array<{ id: OfficerQueueFilter; label: string; count: number }> = [
    { id: "needs_review", label: "Needs Review", count: kpis?.needs_review ?? 0 },
    { id: "sla_risk", label: "SLA Risk", count: kpis?.sla_risk ?? 0 },
    { id: "sensitive", label: "Sensitive", count: kpis?.sensitive ?? 0 },
    { id: "repeat", label: "Repeat Issues", count: kpis?.repeat ?? 0 },
    { id: "all", label: "All", count: kpis?.all ?? 0 },
  ];

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {kpiChips.map((chip) => {
            const active = filter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => onFilterChange(chip.id)}
                className={cn(
                  "inline-flex min-h-11 items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors civic-focus",
                  active
                    ? "border-[var(--ink-primary)] bg-[var(--ink-primary)] text-[var(--bg-canvas)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                )}
              >
                <span>{chip.label}</span>
                <span
                  className={cn(
                    "civic-mono rounded-full px-1.5 py-0.5 text-[11px] font-semibold",
                    active
                      ? "bg-white/15 text-white"
                      : "bg-[var(--bg-subtle)] text-[var(--ink-secondary)]"
                  )}
                >
                  {chip.count}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onToggleHotspots}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--ink-secondary)] whitespace-nowrap hover:text-[var(--ink-primary)] civic-focus"
        >
          <span>Taluka Hotspots</span>
          {hotspotsOpen ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {hotspotsOpen && talukaHotspots && (
        <div className="relative flex items-center gap-2 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5">
          <div className="civic-hotspot-fade flex flex-1 items-center gap-1.5 overflow-x-auto py-1">
            {talukaFilter && (
              <button
                type="button"
                onClick={() => onTalukaChange("")}
                className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full bg-[var(--accent-voice)] px-2.5 text-xs font-medium text-white whitespace-nowrap civic-focus"
              >
                <span>{talukaFilter}</span>
                <X className="h-3 w-3" />
              </button>
            )}
            {talukaHotspots.map((spot) => {
              const active = talukaFilter === spot.taluka;
              return (
                <button
                  key={spot.taluka}
                  type="button"
                  onClick={() => onTalukaChange(active ? "" : spot.taluka)}
                  className={cn(
                    "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap transition-colors civic-focus",
                    active
                      ? "border-[var(--ink-primary)] bg-[var(--ink-primary)] text-[var(--bg-canvas)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--ink-primary)] hover:bg-[var(--accent)]"
                  )}
                >
                  <span>{spot.taluka}</span>
                  <span className="civic-mono text-[11px] opacity-75">
                    {spot.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
