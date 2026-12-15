"use client";

import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CsvSyncTab } from "@/components/settings/csv-sync-tab";
import { PresetsTab } from "@/components/settings/presets-tab";
import { WebhooksTab } from "@/components/settings/webhooks-tab";
import type { DemoPreset } from "@/lib/constants/demo-presets";
import { CIVIC_SPRING } from "@/lib/constants/motion";
import type { SeedStatusResponse, WebhookDeliveryLogItem } from "@/lib/types/ui";
import { cn } from "@/lib/utils";

type SettingsTab = "webhooks" | "csv" | "presets";

const TABS: ReadonlyArray<{ id: SettingsTab; label: string }> = [
  { id: "webhooks", label: "Webhook Delivery Log" },
  { id: "csv", label: "CSV Import" },
  { id: "presets", label: "Demo Trigger Presets" },
];

export interface SettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  officerAuthenticated: boolean;
  onOpenOfficerLogin: () => void;
  onTriggerPreset: (preset: DemoPreset) => void;
  onSeedSynced: () => void;
}

export function SettingsModal({
  open,
  onOpenChange,
  officerAuthenticated,
  onOpenOfficerLogin,
  onTriggerPreset,
  onSeedSynced,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>("webhooks");
  const [deliveries, setDeliveries] = useState<WebhookDeliveryLogItem[] | null>(null);
  const [refreshingWebhooks, setRefreshingWebhooks] = useState(false);

  const [seedStatus, setSeedStatus] = useState<SeedStatusResponse | null>(null);
  const [syncingCsv, setSyncingCsv] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const fetchWebhooks = useCallback(async () => {
    const res = await fetch("/api/v1/webhook-deliveries?limit=25");
    if (!res.ok) return [];
    const data = (await res.json()) as { deliveries?: WebhookDeliveryLogItem[] };
    return data.deliveries ?? [];
  }, []);

  const fetchSeedStatus = useCallback(async () => {
    const res = await fetch("/api/v1/system/seed-status");
    if (!res.ok) return null;
    return (await res.json()) as SeedStatusResponse;
  }, []);

  useEffect(() => {
    if (!open || !officerAuthenticated) return;
    let cancelled = false;

    if (activeTab === "webhooks") {
      fetchWebhooks()
        .then((rows) => {
          if (!cancelled) setDeliveries(rows);
        })
        .catch(() => {
          if (!cancelled) setDeliveries([]);
        });
    } else if (activeTab === "csv") {
      fetchSeedStatus()
        .then((status) => {
          if (!cancelled && status) setSeedStatus(status);
        })
        .catch(() => undefined);
    }

    return () => {
      cancelled = true;
    };
  }, [open, activeTab, officerAuthenticated, fetchWebhooks, fetchSeedStatus]);

  async function handleRefreshWebhooks() {
    if (!officerAuthenticated) return;
    setRefreshingWebhooks(true);
    try {
      setDeliveries(await fetchWebhooks());
    } finally {
      setRefreshingWebhooks(false);
    }
  }

  async function handleResyncCsv() {
    setSyncingCsv(true);
    setSyncMessage(null);
    try {
      const res = await fetch("/api/v1/system/seed-status", { method: "POST" });
      const data = (await res.json()) as {
        categories_count?: number;
        departments_count?: number;
        synthetic_grievances_count?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "CSV re-import failed");
      setSyncMessage(
        `Verified & synced ${data.categories_count} categories, ${data.departments_count} depts, ${data.synthetic_grievances_count} history rows.`
      );
      const refreshed = await fetchSeedStatus();
      if (refreshed) setSeedStatus(refreshed);
      onSeedSynced();
    } catch (err) {
      setSyncMessage(err instanceof Error ? err.message : "CSV sync error");
    } finally {
      setSyncingCsv(false);
    }
  }

  function handleUnlockOfficer() {
    onOpenChange(false);
    onOpenOfficerLogin();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="w-[calc(100%-1.5rem)] max-w-2xl rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 civic-card-shadow sm:max-w-2xl"
      >
        <DialogHeader className="flex flex-row items-start justify-between gap-3">
          <div>
            <DialogTitle className="text-base font-semibold text-[var(--ink-primary)]">
              System Settings & Demo Controls
            </DialogTitle>
            <DialogDescription className="mt-1 text-xs text-[var(--ink-secondary)]">
              Inspect native webhook deliveries, verified CSV seed datasets, or launch synthetic demo triggers.
            </DialogDescription>
          </div>
          <DialogClose asChild>
            <Button
              type="button"
              variant="ghost"
              aria-label="Close settings modal"
              className="min-h-11 min-w-11 shrink-0 rounded-[8px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] civic-focus"
            >
              <X className="h-5 w-5" />
            </Button>
          </DialogClose>
        </DialogHeader>

        {/* Single-panel underline tabs (F02) */}
        <div
          role="tablist"
          aria-label="Settings sections"
          className="flex items-center gap-1 overflow-x-auto border-b border-[var(--border-subtle)]"
        >
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "relative min-h-11 px-3 py-2 text-xs font-semibold whitespace-nowrap transition-colors civic-focus",
                  active
                    ? "text-[var(--ink-primary)]"
                    : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                )}
              >
                {tab.label}
                {active && (
                  <motion.span
                    layoutId="settings-tab"
                    transition={CIVIC_SPRING}
                    className="absolute right-1 bottom-0 left-1 h-0.5 rounded-full bg-[var(--accent-voice)]"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Active Panel Only (<AnimatePresence mode="wait">, F02) */}
        <div className="min-h-[260px]">
          <AnimatePresence mode="wait">
            {activeTab === "webhooks" && (
              <motion.div
                key="tab-webhooks"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="flex flex-col gap-3"
              >
                <WebhooksTab
                  officerAuthenticated={officerAuthenticated}
                  onUnlockOfficer={handleUnlockOfficer}
                  deliveries={deliveries}
                  refreshing={refreshingWebhooks}
                  onRefresh={handleRefreshWebhooks}
                />
              </motion.div>
            )}

            {activeTab === "csv" && (
              <motion.div
                key="tab-csv"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="flex flex-col gap-3"
              >
                <CsvSyncTab
                  officerAuthenticated={officerAuthenticated}
                  onUnlockOfficer={handleUnlockOfficer}
                  seedStatus={seedStatus}
                  syncing={syncingCsv}
                  syncMessage={syncMessage}
                  onResync={handleResyncCsv}
                />
              </motion.div>
            )}

            {activeTab === "presets" && (
              <motion.div
                key="tab-presets"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="flex flex-col gap-2.5"
              >
                <PresetsTab
                  onSelectPreset={(preset) => {
                    onTriggerPreset(preset);
                    onOpenChange(false);
                  }}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </DialogContent>
    </Dialog>
  );
}
