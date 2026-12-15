"use client";

import { Play } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DEMO_PRESETS, type DemoPreset } from "@/lib/constants/demo-presets";

interface PresetsTabProps {
  onSelectPreset: (preset: DemoPreset) => void;
}

export function PresetsTab({ onSelectPreset }: PresetsTabProps) {
  return (
    <>
      <p className="text-xs text-[var(--ink-secondary)]">
        Load a synthetic demo fixture into Citizen Step 1 (Nanded District · Demo).
      </p>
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
