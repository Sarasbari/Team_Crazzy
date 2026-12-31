"use client";

import { LocalCitizen } from "@/components/citizen/local-citizen";
import { useClerkGoogle } from "@/components/citizen/clerk-auth";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Lock, Settings, ShieldCheck } from "lucide-react";
import dynamic from "next/dynamic";
import { CitizenFlow } from "@/components/citizen/citizen-flow";
import { LiveRoleBar } from "@/components/live-role-bar";
import { localize, type Catalog } from "@/components/resolution/model";
import { PaperSkeleton } from "@/components/paper/skeleton";
import type { DemoPreset } from "@/lib/constants/demo-presets";
import { CIVIC_SPRING } from "@/lib/constants/motion";
import { UI_LABELS, type UiLang } from "@/lib/i18n/ui-labels";
import { cn } from "@/lib/utils";

const loadOfficerConsole = () =>
  import("./officer/officer-console").then((m) => m.OfficerConsole);
const loadSettingsModal = () =>
  import("./settings/settings-modal").then((m) => m.SettingsModal);
const loadCitizenDesk = () =>
  import("./resolution/citizen").then((m) => m.CitizenDesk);

const OfficerConsole = dynamic(loadOfficerConsole, {
  loading: () => <PaperSkeleton variant="auth" />,
});
const SettingsModal = dynamic(loadSettingsModal, { ssr: false });
const CitizenDesk = dynamic(loadCitizenDesk, {
  loading: () => <PaperSkeleton />,
});

type AppMode = "citizen" | "officer";

const LANG_OPTIONS: ReadonlyArray<{ id: UiLang; label: string }> = [
  { id: "mr", label: "मराठी" },
  { id: "hi", label: "हिंदी" },
  { id: "en", label: "EN" },
];

export function NivaranApp({
  isolated = false,
  liveNoAuth = false,
  staffSwitcher = false,
  resolution = false,
  demoCatalog,
  categories,
  initialLang = "en",
  initialMode = "citizen",
  initialOfficerAuthenticated = false,
}: {
  isolated?: boolean;
  liveNoAuth?: boolean;
  staffSwitcher?: boolean;
  resolution?: boolean;
  demoCatalog?: Catalog;
  categories?: Catalog["categories"];
  initialLang?: UiLang;
  initialMode?: AppMode;
  initialOfficerAuthenticated?: boolean;
}) {
  const [mode, setMode] = useState<AppMode>(initialMode);
  const paperCitizen=isolated||(resolution&&mode==="citizen"&&!demoCatalog);
  const [lang, setLang] = useState<UiLang>(initialLang);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsMounted, setSettingsMounted] = useState(false);
  const [officerAuthenticated, setOfficerAuthenticated] = useState(
    initialOfficerAuthenticated
  );
  const [activePreset, setActivePreset] = useState<DemoPreset | null>(null);
  const [citizenRunKey, setCitizenRunKey] = useState(0);
  const [officerRefreshSignal, setOfficerRefreshSignal] = useState(0);

  const t = UI_LABELS[lang];
  // With Clerk set up, the citizen signs in for real, also on the local ports.
  const clerk = useClerkGoogle() !== null;
  useEffect(() => {
    document.documentElement.lang = mode === "officer" ? "en" : lang;
  }, [lang, mode]);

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

  const roleBar = (liveNoAuth || staffSwitcher) && (
    <LiveRoleBar
      paths={!liveNoAuth}
      current={mode === "officer" ? "officer" : "citizen"}
      t={localize(lang)}
      lang={lang}
    />
  );

  return (
    <div
      data-isolated={paperCitizen}
      data-lang={mode === "officer" ? "en" : lang}
      className="pc-app min-h-svh overflow-x-clip bg-[var(--bg-canvas)] text-[var(--ink-primary)]"
    >
      <header className="sticky top-0 z-40 border-b border-[var(--border-subtle)] bg-[oklch(0.982_0.006_80/0.92)] backdrop-blur-xs">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:px-5">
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
                {resolution && !demoCatalog
                  ? localize(lang)("Nanded · Pilot", "नांदेड़ · पायलट", "नांदेड · पायलट")
                  : t.districtDemo}
              </div>
            </div>
          </div>

          {liveNoAuth && !clerk && <LocalCitizen />}
          {!paperCitizen && roleBar}
          {paperCitizen ? (
            <form action="/my-cases" method="get">
              <input type="hidden" name="lang" value={lang} />
              <button className="pc-cases-link">
                {localize(lang)("My Cases", "मेरी शिकायतें", "माझ्या तक्रारी")}
              </button>
            </form>
          ) : (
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
                      onPointerEnter={item === "officer" ? () => void loadOfficerConsole() : undefined}
                      onFocus={item === "officer" ? () => void loadOfficerConsole() : undefined}
                      onClick={() => {
                        if (
                          resolution &&
                          item === "officer" &&
                          (!demoCatalog || !officerAuthenticated)
                        ) {
                          window.open("/resolution?lang=" + lang, "_blank", "noopener");
                          return;
                        }
                        handleModeChange(item);
                      }}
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
                {resolution && (
                  <a
                    className="rv-entry"
                    href={"/resolution?lang=" + lang}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {{ en: "Staff", hi: "कर्मचारी", mr: "कर्मचारी" }[lang]} ↗
                  </a>
                )}
              </div>
            </div>
          )}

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
            {!paperCitizen && (
              <>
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
                  onPointerEnter={() => void loadSettingsModal()}
                  onFocus={() => void loadSettingsModal()}
                  onClick={() => {
                    setSettingsMounted(true);
                    setSettingsOpen(true);
                  }}
                  aria-label="Open system settings and demo controls"
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-subtle)] civic-focus"
                >
                  <Settings className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
        </div>
      </header>
      {/* The paper citizen page has its own navigation and hides the header above. */}
      {paperCitizen && roleBar && (
        <div className="mx-auto flex max-w-7xl justify-end px-3 pt-2 sm:px-5">{roleBar}</div>
      )}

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
              {demoCatalog ? (
                <CitizenDesk
                  language={setLang}
                  isolated={isolated}
                  catalog={demoCatalog}
                  t={localize(lang)}
                  demo
                  lang={lang}
                />
              ) : (
                <CitizenFlow
                  language={paperCitizen?setLang:undefined}
                  resolution={resolution}
                  categories={categories}
                  key={`citizen-${citizenRunKey}`}
                  lang={lang}
                  initialPreset={activePreset}
                />
              )}
            </motion.div>
          ) : (
            <motion.div
              key="mode-officer"
              initial={false}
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

      {settingsMounted && (
        <SettingsModal
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          officerAuthenticated={officerAuthenticated}
          onOpenOfficerLogin={() => handleModeChange("officer")}
          onTriggerPreset={handleTriggerPreset}
          onSeedSynced={() => setOfficerRefreshSignal((n) => n + 1)}
        />
      )}
    </div>
  );
}
