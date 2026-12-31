---
type: object
cluster: ui
universe: live
status: verified
verified_at: 2026-12-15
git_ref: f483d31+working-tree
entity: Frontend/components/nivaran-app.tsx
description: Single-SPA shell hosting mode toggle, i18n switcher, officer session badge, and modal trigger.
---

# App Shell

Root Single-SPA shell (`Frontend/app/layout.tsx` -> `Frontend/app/page.tsx` -> `Frontend/components/nivaran-app.tsx`) implementing `Citizen | Officer` mode switching without sidebars or sub-pages (`ADR-10`).

## Why this shape

- Zero multi-page routing keeps citizen submission and officer demo handoff instantaneous in one tab.
- Wraps app in `<MotionConfig reducedMotion="user">` via `Providers`.

## Shape

- Top bar: Brand + `Nanded · Demo` / `Nanded · Pilot` label, `Citizen | Officer` `layoutId="mode-pill"` toggle, `मराठी | हिंदी | EN` `layoutId="lang-pill"` selector, Officer lock badge, Gear button.
- `Frontend/app/page.tsx` hydrates `initialLang`, `initialMode`, and `initialOfficerAuthenticated` server-side from `searchParams` and cookie so load CLS stays zero; preloads `/paper/chapter-0.webp` on citizen mode.
- `OfficerConsole`, `SettingsModal`, and `CitizenDesk` load via `next/dynamic` with pointer-enter/focus prefetch on their triggers.
- `Frontend/app/layout.tsx` loads subsetted `next/font/local` core (preloaded) + extended (`unicode-range`, lazy) WOFF2 pairs for `Inter`, `Noto Sans Devanagari`, and `JetBrains Mono`, keeping `font-display: swap` and the baseline fallback `@font-face` metrics in `Frontend/app/globals.css` unchanged.
- Shared spring preset lives in `Backend/lib/constants/motion.ts` (`CIVIC_SPRING`).

Citations: `Frontend/app/layout.tsx:62`, `Frontend/components/providers.tsx:7`, `Frontend/components/nivaran-app.tsx:22`, `Backend/lib/constants/motion.ts:2`.

## Connected to

- **owns:** [citizen-flow](citizen-flow.md), [officer-console](officer-console.md), [settings-modal](settings-modal.md)
- **looks-like-but-is-not:** Officer badge reflects `GET /api/v1/officer/session` HttpOnly cookie, not client-stored secrets.

## If you change this

- **Hits:** `Backend/lib/i18n/ui-labels.ts`, `Frontend/app/globals.css`, child views
- **Does not hit:** Backend route authentication

## Surfaces

| Surface | Role |
|---|---|
| Citizen & Officer Users | Top-level navigation and language switcher |

## See

- Source: [nivaran-app.tsx](../../../../Frontend/components/nivaran-app.tsx)
- Layout: [layout.tsx](../../../../Frontend/app/layout.tsx)
