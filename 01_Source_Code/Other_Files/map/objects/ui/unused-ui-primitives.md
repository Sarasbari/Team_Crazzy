---
type: object
cluster: ui
universe: leftover
status: verified
verified_at: 2026-12-22
git_ref: b64761f+working-tree
entity: Frontend/components/ui/
description: Removed unused shadcn/ui scaffold primitives (card, separator, tabs) that had zero imports across src/.
---

# Unused UI Primitives (Removed)

Three scaffolded shadcn/ui modules (`card.tsx`, `separator.tsx`, `tabs.tsx`) had zero imports across `src/` and were deleted during the December 2026 cleanup pass.

## Why this shape

- Custom civic cards and underline tabs in `officer-console.tsx` and `settings-modal.tsx` replaced these primitives directly.
- Re-add via `npx shadcn add card separator tabs` if needed later.

## Connected to

- **looks-like-but-is-not:** Not active in [settings-modal](settings-modal.md) (which uses custom `role="tablist"` + `layoutId="settings-tab"`).

## If you change this

- **Hits:** Nothing in live runtime (`0` imports)
- **Does not hit:** `citizen-flow`, `officer-console`, `settings-modal`

## Surfaces

| Surface | Role |
|---|---|
| None | Removed leftover scaffold primitives |
