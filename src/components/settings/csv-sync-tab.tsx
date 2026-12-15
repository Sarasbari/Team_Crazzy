"use client";

import { CheckCircle2, Database, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { SeedStatusResponse } from "@/lib/types/ui";

interface CsvSyncTabProps {
  officerAuthenticated: boolean;
  onUnlockOfficer: () => void;
  seedStatus: SeedStatusResponse | null;
  syncing: boolean;
  syncMessage: string | null;
  onResync: () => void;
}

export function CsvSyncTab({
  officerAuthenticated,
  onUnlockOfficer,
  seedStatus,
  syncing,
  syncMessage,
  onResync,
}: CsvSyncTabProps) {
  if (!officerAuthenticated) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4">
        <p className="text-xs text-[var(--ink-secondary)]">
          Database seed verification and CSV re-import require Officer authorization.
        </p>
        <Button
          type="button"
          onClick={onUnlockOfficer}
          className="min-h-11 rounded-[8px] bg-[var(--ink-primary)] px-4 text-xs font-semibold text-white whitespace-nowrap civic-focus"
        >
          Unlock Officer Console
        </Button>
      </div>
    );
  }

  if (seedStatus === null) {
    return <Skeleton className="h-44 w-full rounded-[10px]" />;
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
          <div className="text-[11px] font-medium text-[var(--ink-secondary)]">
            Category Master
          </div>
          <div className="civic-mono mt-1 text-lg font-bold text-[var(--ink-primary)]">
            {seedStatus.categories_count} / 30
          </div>
        </div>
        <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
          <div className="text-[11px] font-medium text-[var(--ink-secondary)]">
            Departments
          </div>
          <div className="civic-mono mt-1 text-lg font-bold text-[var(--ink-primary)]">
            {seedStatus.departments_count} / 20
          </div>
        </div>
        <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
          <div className="text-[11px] font-medium text-[var(--ink-secondary)]">
            Synthetic History
          </div>
          <div className="civic-mono mt-1 text-lg font-bold text-[var(--ink-primary)]">
            {seedStatus.synthetic_grievances_count} / 800
          </div>
        </div>
        <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
          <div className="text-[11px] font-medium text-[var(--ink-secondary)]">
            Live Grievances
          </div>
          <div className="civic-mono mt-1 text-lg font-bold text-[var(--ink-primary)]">
            {seedStatus.live_grievances_count}
          </div>
        </div>
        <div className="col-span-1 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3 sm:col-span-2">
          <div className="text-[11px] font-medium text-[var(--ink-secondary)]">
            768d Vector Embeddings
          </div>
          <div className="civic-mono mt-1 text-lg font-bold text-[var(--ink-primary)]">
            {seedStatus.embedded_grievances_count} indexed
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <span className="flex items-center gap-1.5 text-xs text-[var(--ink-secondary)]">
          <Database className="h-4 w-4" />
          Upserts from verified repo <code className="civic-mono">data/*.csv</code>
        </span>
        <Button
          type="button"
          onClick={onResync}
          disabled={syncing}
          className="min-h-11 rounded-[8px] bg-[var(--ink-primary)] px-4 text-xs font-semibold text-white whitespace-nowrap civic-focus"
        >
          {syncing ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Importing…
            </>
          ) : (
            "Re-import Verified CSVs"
          )}
        </Button>
      </div>

      {syncMessage && (
        <div className="flex items-center gap-2 rounded-[8px] bg-[oklch(0.94_0.045_152)] px-3 py-2 text-xs font-medium text-[oklch(0.32_0.13_152)]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{syncMessage}</span>
        </div>
      )}
    </>
  );
}
