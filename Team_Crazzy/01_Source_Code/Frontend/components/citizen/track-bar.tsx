"use client";

import { ArrowRight, Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { UiLabels } from "@/lib/i18n/ui-labels";

interface CitizenTrackBarProps {
  t: UiLabels;
  trackInput: string;
  onTrackInputChange: (val: string) => void;
  tracking: boolean;
  trackError: string | null;
  onSubmit: (e: React.FormEvent) => void;
}

export function CitizenTrackBar({
  t,
  trackInput,
  onTrackInputChange,
  tracking,
  trackError,
  onSubmit,
}: CitizenTrackBarProps) {
  return (
    <form
      onSubmit={onSubmit}
      className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 civic-card-shadow"
    >
      <Label
        htmlFor="citizen-track-id"
        className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]"
      >
        {t.trackLabel}
      </Label>
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--ink-secondary)]" />
          <input
            id="citizen-track-id"
            name="track_grievance_id"
            type="text"
            value={trackInput}
            onChange={(e) => onTrackInputChange(e.target.value)}
            placeholder={t.trackPlaceholder}
            className="civic-mono min-h-11 w-full rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] pr-3 pl-9 text-sm text-[var(--ink-primary)] placeholder:font-sans placeholder:text-[var(--ink-secondary)] civic-focus"
          />
        </div>
        <Button
          type="submit"
          disabled={tracking || !trackInput.trim()}
          aria-label={t.trackBtn}
          className="min-h-11 min-w-11 shrink-0 rounded-[8px] bg-[var(--ink-primary)] px-3 text-[var(--bg-canvas)] whitespace-nowrap hover:bg-[oklch(0.26_0.04_258)] civic-focus"
        >
          {tracking ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ArrowRight className="h-4 w-4" />
          )}
        </Button>
      </div>
      {trackError && (
        <p role="alert" className="mt-1.5 text-xs font-medium text-[var(--status-danger)]">
          {trackError}
        </p>
      )}
    </form>
  );
}
