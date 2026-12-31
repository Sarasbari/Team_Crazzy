"use client";

import { useEffect, useState } from "react";
import { Play } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  demoFailures,
  type DemoFailure,
  DEMO_PRESETS,
  type DemoPreset,
} from "@/lib/constants/demo-presets";

interface PresetsTabProps {
  onSelectPreset: (preset: DemoPreset) => void;
}

export function PresetsTab({ onSelectPreset }: PresetsTabProps) {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    const control = new AbortController();
    fetch("/api/v1/officer/session", { signal: control.signal })
      .then((r) => r.json())
      .then((r) => setEnabled(r.simulations === true))
      .catch(() => {});
    return () => control.abort();
  }, []);
  return (
    <>
      <p className="text-xs text-[var(--ink-secondary)]">
        Load a synthetic demo fixture into Citizen Step 1 (Nanded District · Demo).
      </p>
      {enabled && (
        <fieldset className="rounded-lg border p-3 text-sm">
          <legend className="px-1 font-semibold">Simulate a failure</legend>
          <p className="text-xs">
            Load the water example for one submission. Notification failure applies only to
            automatic dispatch.
          </p>
          <div className="flex flex-wrap gap-2 pt-2">
            {Object.entries(demoFailures).map(([key, label]) => (
              <Button
                key={key}
                className="min-h-11 text-xs"
                variant="outline"
                onClick={() =>
                  onSelectPreset({ ...DEMO_PRESETS[0]!, simulation: key as DemoFailure })
                }
              >
                {label}
              </Button>
            ))}
          </div>
        </fieldset>
      )}
      {DEMO_PRESETS.map((preset) => (
        <div
          key={preset.id}
          className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3"
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[var(--ink-primary)]">
                {preset.modalTitle}
              </span>
              <Badge
                variant="outline"
                className="civic-mono rounded-full text-[10px] font-medium"
              >
                {preset.expectedBadge}
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
              {preset.modalSubtitle}
            </p>
          </div>
          <Button
            type="button"
            onClick={() => onSelectPreset(preset)}
            className="min-h-11 gap-1.5 rounded-[8px] bg-[var(--ink-primary)] px-3.5 text-xs font-semibold text-white whitespace-nowrap civic-focus"
          >
            <Play className="h-3.5 w-3.5" />
            Load Preset
          </Button>
        </div>
      ))}
    </>
  );
}
