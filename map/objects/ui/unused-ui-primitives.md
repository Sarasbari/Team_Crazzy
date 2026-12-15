---
type: object
cluster: ui
universe: leftover
status: verified
verified_at: 2026-12-15
git_ref: f483d31+working-tree
entity: src/components/ui/card.tsx
description: Unused shadcn/ui primitives (card, separator, tabs) kept available but not imported by live views.
---

# Unused UI Primitives

Three scaffolded shadcn/ui modules (`card.tsx`, `separator.tsx`, `tabs.tsx`) currently have zero imports across `src/`.

## Why this shape

- Custom civic cards and underline tabs in `officer-console.tsx` and `settings-modal.tsx` replaced these primitives directly; kept in `src/components/ui/` for future UI additions.

## Shape

- `src/components/ui/card.tsx`: exports `Card*` primitives.
- `src/components/ui/separator.tsx`: exports `Separator`.
- `src/components/ui/tabs.tsx`: exports `Tabs*` primitives.

Citations: `src/components/ui/card.tsx:94`, `src/components/ui/separator.tsx:27`, `src/components/ui/tabs.tsx:89`.

## Connected to

- **looks-like-but-is-not:** Not active in [settings-modal](settings-modal.md) (which uses custom `role="tablist"` + `layoutId="settings-tab"`).

## If you change this

- **Hits:** Nothing in live runtime (`0` current imports)
- **Does not hit:** `citizen-flow`, `officer-console`, `settings-modal`

## Surfaces

| Surface | Role |
|---|---|
| None | Unused scaffold primitives (`leftover`) |

## See

- Card: [card.tsx](../../../src/components/ui/card.tsx)
- Separator: [separator.tsx](../../../src/components/ui/separator.tsx)
- Tabs: [tabs.tsx](../../../src/components/ui/tabs.tsx)
