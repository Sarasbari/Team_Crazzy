"use client";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export function formatRelativeDate(dateStr: string, nowMs?: number): string {
  const ts = new Date(dateStr).getTime();
  if (Number.isNaN(ts)) return dateStr;
  if (nowMs === undefined) return dateStr.slice(0, 10);
  const diffDays = Math.floor((nowMs - ts) / 86_400_000);
  if (diffDays <= 0) return "Today";
  if (diffDays === 1) return "1d ago";
  if (diffDays < 30) return `${diffDays}d ago`;
  return dateStr.slice(0, 10);
}

export function StatusBadge({ status }: { status: string }) {
  const tone =
    status === "Resolved" || status === "Closed"
      ? "bg-[oklch(0.94_0.045_152)] text-[oklch(0.32_0.13_152)] border-[oklch(0.84_0.08_152)]"
      : status === "In Progress"
        ? "bg-[oklch(0.94_0.04_235)] text-[oklch(0.34_0.11_235)] border-[oklch(0.84_0.07_235)]"
        : "bg-[oklch(0.95_0.04_72)] text-[oklch(0.42_0.13_65)] border-[oklch(0.85_0.08_72)]";
  return (
    <Badge
      variant="outline"
      className={cn("whitespace-nowrap rounded-full text-xs font-medium", tone)}
    >
      {status}
    </Badge>
  );
}
