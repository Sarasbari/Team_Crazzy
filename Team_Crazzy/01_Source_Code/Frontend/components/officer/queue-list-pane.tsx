"use client";

import type { RefObject } from "react";
import { Lock, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge, formatRelativeDate } from "@/components/officer/status-badge";
import type { OfficerQueueItem } from "@/lib/types/ui";
import { cn } from "@/lib/utils";

interface QueueListPaneProps {
  pager: React.ReactNode;
  searchInputRef: RefObject<HTMLInputElement | null>;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  queueError: string | null;
  items: OfficerQueueItem[] | null;
  selectedId: string | null;
  onSelectItem: (item: OfficerQueueItem) => void;
}

export function QueueListPane({
  pager,
  searchInputRef,
  searchQuery,
  onSearchChange,
  queueError,
  items,
  selectedId,
  onSelectItem,
}: QueueListPaneProps) {
  return (
    <aside className="flex w-full flex-col gap-2.5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 civic-card-shadow lg:w-[360px] lg:shrink-0">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--ink-secondary)]" />
        <Input
          ref={searchInputRef}
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search GRV ID, locality… (⌘K)"
          aria-label="Search grievances"
          className="min-h-11 rounded-[8px] border-[var(--border-subtle)] bg-[var(--bg-subtle)] pr-3 pl-9 text-sm civic-focus"
        />
      </div>

      {queueError && (
        <p role="alert" className="text-xs font-medium text-[var(--status-danger)]">
          {queueError}
        </p>
      )}

      <div className="flex max-h-[620px] flex-col gap-2 overflow-y-auto pr-0.5">
        {items === null ? (
          Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              aria-hidden="true"
              className="flex h-[98px] w-full flex-col justify-between rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <Skeleton className="h-3.5 w-20 rounded" />
                <Skeleton className="h-3 w-12 rounded" />
              </div>
              <Skeleton className="h-8 w-full rounded" />
              <div className="flex items-center justify-between gap-2">
                <Skeleton className="h-3 w-28 rounded" />
                <Skeleton className="h-5 w-16 rounded-full" />
              </div>
            </div>
          ))
        ) : items.length === 0 ? (
          <div className="rounded-[10px] border border-dashed border-[var(--border-subtle)] p-6 text-center text-xs text-[var(--ink-secondary)]">
            No grievances match this filter.
          </div>
        ) : (
          items.map((item) => {
            const isSelected = selectedId === item.grievance_id;
            return (
              <button
                key={item.grievance_id}
                type="button"
                onClick={() => onSelectItem(item)}
                className={cn(
                  "flex w-full flex-col gap-1.5 rounded-[10px] border p-3 text-left transition-colors civic-focus",
                  isSelected
                    ? "border-[var(--ink-primary)] bg-[oklch(0.96_0.012_255)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)]"
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="civic-mono text-xs font-semibold text-[var(--ink-primary)]">
                    {item.grievance_id}
                  </span>
                  <span className="civic-mono text-[11px] text-[var(--ink-secondary)]">
                    {formatRelativeDate(item.created_at || item.submission_date)}
                  </span>
                </div>

                <p className="line-clamp-2 text-xs font-medium leading-snug text-[var(--ink-primary)]">
                  {item.identity_hiding
                    ? item.sensitive
                      ? "Identity protected · Sensitive review"
                      : "Private · " + item.workflow_stage
                    : item.summary_en || item.complaint_text}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                  <span className="text-[11px] text-[var(--ink-secondary)]">
                    {[item.normalized_taluka, item.normalized_locality]
                      .filter(Boolean)
                      .join(" · ") || "Location pending"}
                  </span>

                  <div className="flex flex-wrap items-center gap-1">
                    {!item.identity_hiding&&item.decision_evidence?.confidence!=null&&<small>AI estimate · {Math.round(item.decision_evidence.confidence*100)}% · {item.decision_evidence.sentiment??"unknown"}</small>}
                    {item.sensitive && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[oklch(0.94_0.05_25)] px-2 py-0.5 text-[10px] font-semibold text-[oklch(0.40_0.17_25)] whitespace-nowrap">
                        <Lock className="h-2.5 w-2.5" />
                        Sensitive
                      </span>
                    )}
                    {item.incident_links.length > 0 && (
                      <span className="civic-mono rounded-full bg-[oklch(0.94_0.04_72)] px-2 py-0.5 text-[10px] font-semibold text-[oklch(0.42_0.13_65)] whitespace-nowrap">
                        {item.incident_links[0]!.incident_id}
                      </span>
                    )}
                    <span className="civic-mono text-[10px]">{item.data_origin}</span>
                    <StatusBadge status={item.status} />
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
      {pager}
    </aside>
  );
}
