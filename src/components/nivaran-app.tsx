"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Lock, Settings, ShieldCheck } from "lucide-react";
import { CitizenFlow } from "@/components/citizen/citizen-flow";
import dynamic from "next/dynamic";
import { PaperSkeleton } from "@/components/paper/skeleton";
import { SettingsModal } from "@/components/settings/settings-modal";
import type { DemoPreset } from "@/lib/constants/demo-presets";
import { CIVIC_SPRING } from "@/lib/constants/motion";
import { UI_LABELS, type UiLang } from "@/lib/i18n/ui-labels";
import { cn } from "@/lib/utils";

const OfficerConsole = dynamic(
  () => import("./officer/officer-console").then((m) => m.OfficerConsole),
  {
    loading: () => <PaperSkeleton />,
  }
);

type AppMode = "citizen" | "officer";

const LANG_OPTIONS: ReadonlyArray<{ id: UiLang; label: string }> = [
  { id: "mr", label: "मराठी" },
  { id: "hi", label: "हिंदी" },
  { id: "en", label: "EN" },
];

export function NivaranApp() {
  const [mode, setMode] = useState<AppMode>("citizen");
  const [lang, setLang] = useState<UiLang>("en");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [officerAuthenticated, setOfficerAuthenticated] = useState(false);
  const [activePreset, setActivePreset] = useState<DemoPreset | null>(null);
  const [citizenRunKey, setCitizenRunKey] = useState(0);
  const [officerRefreshSignal, setOfficerRefreshSignal] = useState(0);

  const t = UI_LABELS[lang];
  useEffect(() => {
    document.documentElement.lang = mode === "officer" ? "en" : lang;
  }, [lang, mode]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/v1/officer/session")
      .then((res) => (res.ok ? (res.json() as Promise<{ authenticated?: boolean }>) : null))
      .then((data) => {
        if (!cancelled && data) {
          setOfficerAuthenticated(Boolean(data.authenticated));
        }
      })
      .catch(() => {
        if (!cancelled) setOfficerAuthenticated(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleOfficerSignOut() {
    await fetch("/api/v1/officer/session", { method: "DELETE" });
    setOfficerAuthenticated(false);
  }

  function handleModeChange(nextMode: AppMode) {
    setActivePreset(null);
    setMode(nextMode);
  }

  function handleTriggerPreset(preset: DemoPreset) {
    if (preset.language === "mr-IN") setLang("mr");
    else if (preset.language === "hi-IN") setLang("hi");
    setActivePreset(preset);
    setCitizenRunKey((k) => k + 1);
    setMode("citizen");
  }

  return (
    <div className="pc-app min-h-svh overflow-x-clip bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      {/* Single Top Bar (Zero Sidebar, Zero Decorative Bell Icon) */}
      <header className="sticky top-0 z-40 border-b border-[var(--border-subtle)] bg-[oklch(0.982_0.006_80/0.92)] backdrop-blur-xs">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:px-5">
          {/* Left: Brand + Demo Disclaimer */}
          <div className="flex min-w-0 items-center gap-2">
            <div className="pc-mark" aria-hidden="true">
              <i />
              <i />
              <i />
            </div>
            <div className="min-w-0">
              <div className="pc-brand text-sm font-bold leading-tight tracking-tight text-[var(--ink-primary)]">
                NivaranOS
              </div>
              <div className="truncate text-[11px] font-medium text-[var(--ink-secondary)]">
                {t.districtDemo}
              </div>
            </div>
          </div>

          {/* Center: Citizen | Officer Pill Toggle */}
          <div
            role="group"
            aria-label="Workspace mode"
            className="order-3 flex w-full items-center justify-center sm:order-2 sm:w-auto"
          >
            <div className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 civic-card-shadow">
              {(["citizen", "officer"] as const).map((item) => {
                const active = mode === item;
                const label = item === "citizen" ? t.modeCitizen : t.modeOfficer;
                return (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleModeChange(item)}
                    className={cn(
                      "relative min-h-11 rounded-full px-4 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors civic-focus",
                      active
                        ? "text-[var(--bg-canvas)]"
                        : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="mode-pill"
                        transition={CIVIC_SPRING}
                        className="absolute inset-0 rounded-full bg-[var(--ink-primary)]"
                      />
                    )}
                    <span className="relative z-10">{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Language Pill + Officer Badge + Gear Icon */}
          <div className="order-2 flex items-center gap-1.5 sm:order-3">
            <div
              role="group"
              aria-label="Interface language"
              className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
            >
              {LANG_OPTIONS.map((opt) => {
                const active = lang === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setLang(opt.id)}
                    className={cn(
                      "relative inline-flex min-h-11 min-w-11 items-center justify-center rounded-full px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors min-[380px]:text-xs civic-focus",
                      active
                        ? "text-[var(--bg-canvas)]"
                        : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="lang-pill"
                        transition={CIVIC_SPRING}
                        className="absolute inset-0 rounded-full bg-[var(--accent-voice)]"
                      />
                    )}
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {officerAuthenticated && (
              <button
                type="button"
                onClick={handleOfficerSignOut}
                title="Officer session active (click to lock)"
                aria-label="Lock officer session"
                className="inline-flex min-h-11 items-center gap-1 rounded-full border border-[oklch(0.84_0.08_152)] bg-[oklch(0.95_0.04_152)] px-3 text-xs font-semibold text-[oklch(0.32_0.13_152)] whitespace-nowrap sm:inline-flex civic-focus"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">Officer</span>
                <Lock className="ml-0.5 h-3 w-3 opacity-70" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Open system settings and demo controls"
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-subtle)] civic-focus"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-7xl px-3 pt-5 sm:px-5 sm:pt-7">
        <AnimatePresence mode="wait">
          {mode === "citizen" ? (
            <motion.div
              key="mode-citizen"
              initial={false}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
            >
              <CitizenFlow
                key={`citizen-${citizenRunKey}`}
                lang={lang}
                initialPreset={activePreset}
              />
            </motion.div>
          ) : (
            <motion.div
              key="mode-officer"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
            >
              <OfficerConsole
                key={String(officerAuthenticated)}
                authenticated={officerAuthenticated}
                onAuthenticated={() => setOfficerAuthenticated(true)}
                refreshSignal={officerRefreshSignal}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <SettingsModal
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        officerAuthenticated={officerAuthenticated}
        onOpenOfficerLogin={() => handleModeChange("officer")}
        onTriggerPreset={handleTriggerPreset}
        onSeedSynced={() => setOfficerRefreshSignal((n) => n + 1)}
      />
    </div>
  );
}
