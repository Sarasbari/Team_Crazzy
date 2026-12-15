---
type: reference
status: live
description: UI/UX design tokens, screen specs, motion rules, and pre-ship gates.
---

# NivaranOS — UI/UX Implementation Plan (v2.0)

**Target:** Single-Page App (Next.js App Router + TypeScript + Tailwind CSS + shadcn/ui + `motion/react`)  
**Theme:** Warm Civic India · `RESTRAINED_SAAS` motion mode  
**Scope:** 5 core views (Citizen Step 1, Citizen Step 2/3, Officer Standard, Officer Sensitive, Settings Modal) · All Phase 1 fixes (`F01`–`F16`) baked in.

---

## 1. Design System Tokens (`src/app/globals.css`)

- **Palette (Hue-Tinted OKLCH — zero dead `#808080` grays, `F10`):**
  - `--bg-canvas`: `oklch(0.982 0.006 80)` (`#FAF9F6` warm off-white)
  - `--bg-surface`: `oklch(1 0 0)` (`#FFFFFF` cards)
  - `--bg-subtle`: `oklch(0.962 0.008 80)` (warm stone inputs/banners)
  - `--ink-primary`: `oklch(0.21 0.032 258)` (`#141E30` deep civic navy)
  - `--ink-secondary`: `oklch(0.45 0.02 255)` (WCAG AA `>=4.5:1`)
  - `--border-subtle`: `oklch(0.90 0.012 255)`
  - `--accent-voice`: `oklch(0.52 0.17 36)` (`#C8430D` muted terracotta)
  - `--status-ok`: `oklch(0.55 0.15 152)` (emerald)
  - `--status-warn`: `oklch(0.68 0.15 72)` (amber)
  - `--status-danger`: `oklch(0.54 0.19 25)` (crimson)
  - `--focus-ring`: `oklch(0.48 0.16 258)`
- **Tinted Shadows & Depth (`F10`):**
  - Card: `0 2px 10px -2px oklch(0.25 0.03 255 / 0.08)`
  - Navy CTA: `0 8px 20px -6px oklch(0.21 0.06 258 / 0.35), inset 0 1px 0 rgba(255,255,255,0.12)`
  - Terracotta Mic: `0 8px 20px -4px oklch(0.48 0.16 35 / 0.38), inset 0 1px 0 rgba(255,255,255,0.18)`
- **Radii:** `--radius-sm: 8px` (inputs/buttons), `--radius-md: 14px` (cards/modals), `--radius-pill: 9999px` (toggles/chips).
- **Typography (`F07`, `F16`):**
  - UI: `Inter` + Devanagari fallback (`Noto Sans Devanagari`)
  - IDs/Codes/Metrics (`GRV-00801`, `C003`, `D002`, `71.7% (43/60)`, `112ms`): `JetBrains Mono` + `[font-variant-numeric:slashed-zero_tabular-nums]`
  - Min body/label weight: `400` (`font-normal`) or `500` (`font-medium`) — zero `font-light` at `<=14px`.

---

## 2. Global App Shell & Navigation (`src/app/page.tsx`)

- **Viewport (`F12`):** Root wrapper uses `min-h-svh overflow-x-clip bg-[var(--bg-canvas)]`.
- **Single Top Bar (Zero Sidebar):**
  - **Left:** `NivaranOS` + `Nanded District · Demo` (`F11` — no fake `.gov.in` / official claim).
  - **Center:** Pill toggle `Citizen | Officer` with shared `layoutId="mode-pill"` spring indicator (`F13`).
  - **Right:** `मराठी | हिंदी | EN` live i18n pill (`layoutId="lang-pill"`), Gear icon (`min-h-11 min-w-11` opens Settings Modal), Officer badge. **Remove decorative Bell icon (`F11`).**
- **Focus & Shortcuts (`F09`):**
  - Global class: `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--focus-ring)]`.
  - `Esc` closes modals/drawers; `Cmd/Ctrl+K` focuses Officer search.

---

## 3. Screen-by-Screen Spec (5 Mockups)

### Screen 1: Citizen Mode — Step 1 (`Describe`)
- **Container:** Centered mobile-first card (`max-w-md mx-auto`), in-place 3-step stepper (`1. Describe` → `2. Quick Check` → `3. Receipt`).
- **Input Row:**
  - Balanced textarea (`resize-none`, `F16`) + side-by-side terracotta Mic button (`56×56px`, `POST /api/v1/intake/voice` → `saaras:v4` with 50 Nanded `keyterms`).
  - Recording state: pulsing terracotta ring + live `Listening… (max 30s)` indicator.
- **Location Row:** 2-column `Taluka` → `Locality` dropdowns (`16` talukas, `51` localities; optional, auto-filled by AI if blank).
- **Demo Sample Chips (`F01`, `F08`):** `Marathi water`, `Hindi water`, `Sensitive case` — wrap cleanly with `flex-wrap gap-2 min-w-0 whitespace-nowrap` (zero right-edge clipping at `320px+`).
- **Primary CTA (`F06`):** Full-width navy button `Save & Check Details →` (`min-h-12`, `whileTap={{ scale: 0.98 }}`).
  - Calls `POST /api/v1/grievances` (persist-first) → immediately shows optimistic Step 2 skeleton (`<400ms`, `F14`) while `POST /api/v1/grievances/[id]/analyze` runs.
- **Pinned Bottom Bar (`F14`):** `Track existing complaint` input (`Enter GRV ID`) + submit arrow (`min-h-11 min-w-11`). Postel normalization: `"801"` / `"grv 801"` → `GRV-00801`.

### Screen 2: Citizen Mode — Step 2 (`Quick Check`) & Step 3 (`Receipt`)
- **Step 2 (`Quick Check`):**
  - Top green pill: `Saved as GRV-00801` (mono slashed-zero, `F07`) — proves No Silent Drops.
  - Editable `Complaint Summary` textarea + read-only policy chips (`C003 · Water Supply — Pipeline leakage`, `Water Supply Dept (D002)`, `Biloli · Kuntur`).
  - Conditional single `Quick question (optional)` input if `missing_fields.length > 0`.
  - Primary CTA (`F06`): `Confirm & Finalize →` (calls `PATCH /api/v1/grievances/[id]` if edited, advances to Step 3).
- **Step 3 (`Receipt`):**
  - Checkmark badge + large `GRV-00801` + Copy icon (`min-h-11 min-w-11` hit area, `F08`) with Copy→Check blur crossfade (`160ms`) + confirmation pulse ring (`F13`).
  - **4-Step Status Bar (mapped to real DB state, `F04`):**
    - `Submitted` (`status='Submitted'`, pending) → `Assigned` (`workflow_stage IN ('AUTO_ASSIGNED','HUMAN_ASSIGNED')`) → `In Progress` (`status='In Progress'`) → `Resolved` (`status IN ('Resolved','Closed')`).
  - Meta rows: `Department: Water Supply Dept (D002)`, `Expected SLA: 3 days`, lock banner if `identity_hiding=True`.
  - Native-language acknowledgement box (e.g. Marathi/Hindi/English from Gemini Call 2; `hanging-punctuation: first last` if quoted, `F16`).
  - Secondary CTA (`F11`): `Submit New Grievance` (replaces redundant `Track another ID`).

### Screen 3: Officer Mode — Master-Detail (Standard Grievance)
- **Top Filter Row (`F08`):** 4 clickable KPI chips + `All` reset (`Needs Review`, `SLA Risk`, `Sensitive`, `Repeat Issues`, `All`) with tabular counts.
- **Taluka Hotspots Bar (`F12`):** Collapsible horizontal chip strip (`Bhokar`, `Biloli`, `Hadgaon`, `Nanded`, etc.) with CSS `mask-image: linear-gradient(to right, black 90%, transparent 100%)` edge fade.
- **Left Pane (`360px` fixed on desktop):** Search input (`Cmd/Ctrl+K`) + prioritized grievance cards (ID, title, locality, relative time, max 2–3 tags).
- **Right Pane (3-Block Stack, Zero Sub-Pages):**
  1. **Complaint & Policy Card (`F16`):**
     - Header: `GRV-00801 · Biloli, Kuntur` + official status pill (`Submitted | In Progress | Resolved | Closed`).
     - Equal-height, matching-border 2-column grid: `Original Text` | `English Summary`.
     - 4-column policy strip: `Category ID`, `Responsible Dept`, `SLA`, `Priority`.
     - Amber SLA Risk banner with grounded denominator: `HIGH SLA RISK · Dept p75 takes 10d vs 3d SLA · Breach rate 71.7% (43/60 resolved) · Backlog: 24`.
  2. **Similar Cases & Incident Group Card (`F04`):**
     - Incident toggle: `Link to Incident INC-014 (Keep all 3 IDs)` (`PATCH /api/v1/incidents/[id]/members`).
     - Top-5 RAG rows showing: `GRV-xxxxx`, `SYNTHETIC_DEMO` or `LIVE` provenance badge, exact `status` enum, `S/G/T` score breakdown.
  3. **Action Bar & Collapsible `Audit & Trace` Drawer (`F04`, `F11`):**
     - Strictly 2 buttons: `Approve & Assign to Water Supply Dept (D002) →` (`POST /api/v1/grievances/[id]/assign`) | `Change Dept / Escalate ▾` (`POST /api/v1/grievances/[id]/review`).
     - Drawer header synced to real DB state: `Pending Assignment` before click → `✓ DB Tx: Committed · MOCK-WEBHOOK-D002 · 200 OK` after click + `Open Live Langfuse Trace ↗`.

### Screen 4: Officer Mode — Sensitive / Identity-Protected Grievance
- **Top Red Banner:** `[IDENTITY PROTECTED — HUMAN REVIEW REQUIRED · AUTO-CLOSE BLOCKED]` + non-interactive `Auto-Close Blocked` lock badge (`F11`).
- **Complaint & Policy Card (`F05`):**
  - Default redacted box: `[REDACTED — IDENTITY PROTECTED · Role-restricted]`.
  - Single `Reveal Identity` button → clicks morphs via `layoutId="unmask-box"` into inline `Enter 1-line audit reason…` input + `Confirm Unmask` (`POST /api/v1/grievances/[id]/unmask`).
  - Policy strip: `C017 · Women safety / harassment concern`, `D017`, `1 Day (CRITICAL)`, `BLOCKED BY POLICY`.
- **Safety & Routing Evidence Card (`F03`):**
  - Zero fake confidence numbers (removed `0.98`).
  - Displays deterministic facts: `Pre-screen Safety Gate: Triggered`, `Category Policy: C017 (sensitive=true, identity_hiding=true)`, `Public RAG Index: Excluded`, `Webhook Payload: PII-Redacted`.
- **Action Bar (`F11`):** Strictly 2 buttons (`Assign to District Women Support Cell (D017) →` | `Escalate / Reassign ▾`) + `Audit & Trace` drawer (`PII Redaction: Active · Unmask Events: 0 · Open Live Langfuse Trace ↗`).

### Screen 5: System Settings & Demo Controls (Gear Modal)
- **Modal Shell (`F02`, `F09`):** Centered dialog (`max-w-2xl`), dimmed backdrop, `Esc` to close, `X` button (`min-h-11 min-w-11`).
- **Single-Panel Tabs (`F02`):** `Webhook Delivery Log` | `CSV Import` | `Demo Trigger Presets` with `layoutId="settings-tab"` underline + `<AnimatePresence mode="wait">` (only active tab mounts):
  1. `Webhook Delivery Log`: Table (`Webhook ID`, `Payload Target`, `Status`, `Latency`) from `GET /api/v1/webhook-deliveries?limit=25` with tabular mono alignment.
  2. `CSV Import`: Verified seed badges (`30` categories, `20` departments, `800` history) + upload/re-import trigger.
  3. `Demo Trigger Presets`: 3 synthetic-only test buttons (`Marathi Water Leak`, `Hindi Duplicate`, `Sensitive Case C017`).

---

## 4. Motion, Accessibility & Pre-Ship Checklist

- **Motion (`F13`):**
  - Wrap root in `<MotionConfig reducedMotion="user">` + `motion-reduce:transition-none`.
  - Spring: `{ type: "spring", stiffness: 450, damping: 34, mass: 0.8 }`; Ease: `cubic-bezier(0.22, 1, 0.36, 1)`.
  - Micro-interactions: `120–180ms`; Panels/Modals: `200–280ms` (exits `~75%` enter speed).
  - Animate only `transform`, `opacity`, `clip-path`, `filter`; use `isolation: isolate` on fading badge groups.
  - Validation errors: horizontal micro-shake `x: [0, -4, 4, -3, 3, 0]` (`240ms`).
- **Pre-Ship Metadata (`src/app/layout.tsx`, `F15`):**
  - Export `metadata`: `title` (`NivaranOS — Policy-Governed Grievance Redressal`), `description` (`120–160` chars), `openGraph` (`1200×630` `og:image` + `alt`), `twitter` (`summary_large_image`), `icons` (favicon + apple-touch-icon).
  - Export `viewport`: `themeColor: "#FAF9F6"`.
- **Verification Gate before Demo:**
  - `320px` mobile & `1440px` desktop: zero horizontal scroll.
  - All IDs/metrics render with slashed zeros & tabular nums.
  - Keyboard-only tab traversal shows crisp focus rings on every button/input/tab.
  - `Approve & Assign` mutates Supabase + creates `action_logs` + hits `/api/v1/mock-webhook/[mock_webhook_id]` + flushes Langfuse span via `after()`.