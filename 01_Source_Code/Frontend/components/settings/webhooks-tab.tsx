"use client";

import { RefreshCw, Webhook } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { WebhookDeliveryLogItem } from "@/lib/types/ui";
import { cn } from "@/lib/utils";

interface WebhooksTabProps {
  officerAuthenticated: boolean;
  onUnlockOfficer: () => void;
  deliveries: WebhookDeliveryLogItem[] | null;
  refreshing: boolean;
  onRefresh: () => void;
}

export function WebhooksTab({
  officerAuthenticated,
  onUnlockOfficer,
  deliveries,
  refreshing,
  onRefresh,
}: WebhooksTabProps) {
  if (!officerAuthenticated) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4">
        <p className="text-xs text-[var(--ink-secondary)]">
          Webhook delivery payloads require Officer authorization.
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

  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--ink-secondary)]">
          <Webhook className="h-4 w-4 text-[var(--accent-voice)]" />
          Native receiver deliveries (MOCK-WEBHOOK-D001–D020)
        </span>
        <Button
          type="button"
          variant="outline"
          onClick={onRefresh}
          disabled={refreshing}
          className="min-h-10 gap-1.5 rounded-[8px] px-3 text-xs whitespace-nowrap civic-focus"
        >
          <RefreshCw
            className={cn("h-3.5 w-3.5", refreshing && "animate-spin")}
          />
          Refresh
        </Button>
      </div>

      {deliveries === null ? (
        <Skeleton className="h-44 w-full rounded-[10px]" />
      ) : deliveries.length === 0 ? (
        <div className="rounded-[10px] border border-dashed border-[var(--border-subtle)] p-6 text-center text-xs text-[var(--ink-secondary)]">
          No webhook deliveries recorded yet. Assign a grievance in Officer Mode to trigger one.
        </div>
      ) : (
        <div className="max-h-64 overflow-auto rounded-[10px] border border-[var(--border-subtle)]">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-[var(--bg-subtle)] text-[11px] font-semibold text-[var(--ink-secondary)]">
              <tr>
                <th className="px-3 py-2">Webhook ID</th>
                <th className="px-3 py-2">Payload Target</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Latency</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {deliveries.map((d) => (
                <tr key={d.id}>
                  <td className="civic-mono px-3 py-2 font-medium text-[var(--ink-primary)] whitespace-nowrap">
                    {d.mock_webhook_id}
                  </td>
                  <td className="civic-mono px-3 py-2 text-[var(--ink-secondary)] whitespace-nowrap">
                    {d.grievance_id}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <Badge
                      variant="outline"
                      className={cn(
                        "civic-mono rounded-full text-[11px]",
                        d.response_status === 200
                          ? "border-[oklch(0.82_0.09_152)] bg-[oklch(0.94_0.04_152)] text-[oklch(0.32_0.13_152)]"
                          : "border-[oklch(0.82_0.09_25)] bg-[oklch(0.95_0.04_25)] text-[oklch(0.40_0.17_25)]"
                      )}
                    >
                      {d.response_status}
                    </Badge>
                  </td>
                  <td className="civic-mono px-3 py-2 text-right text-[var(--ink-primary)] whitespace-nowrap">
                    {d.latency_ms}ms
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
