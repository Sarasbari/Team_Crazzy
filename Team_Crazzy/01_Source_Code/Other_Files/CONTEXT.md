# NivaranOS — Workspace Architecture Contract

Runtime serving lives in Next.js (`src/`) per ICM guardrails; the repository knowledge graph lives in [Other_Files/map/](map/AGENTS.md) as a **System Map (Form 5)**.

## Context Layers

| Layer | File | Job |
|---|---|---|
| L0 | [AGENTS.md](../../../AGENTS.md) | Root identity and task router |
| L1 | [CONTEXT.md](CONTEXT.md) & [Other_Files/map/AGENTS.md](map/AGENTS.md) | Architecture boundary and colliding-name glossary |
| L2 | [Other_Files/map/effects/CONTEXT.md](map/effects/CONTEXT.md) & folder `CONTEXT.md` files | Explicit read scope and change-impact lookup |
| L3 (Factory) | [docs/](../../02_Documentation/reference/_index.md), `Database/data/`, `Database/supabase/migrations/` | Stable specs, policy CSVs, DDL, RPCs, RLS |
| L4 (Runtime / Verification) | `src/`, `Other_Files/scripts/`, `Other_Files/tests/` | Live app handlers/UI, CLI seeders, automated tests |

## Non-Negotiable Source-of-Truth Rule

- Runtime behavior is owned by `src/` and `Database/supabase/migrations/`. When a card in `Other_Files/map/` or a spec in `docs/` disagrees with code, code wins and the card/doc must be updated.
- Never drop ICM map cards inside `src/`; keep all mapping files under `Other_Files/map/`.

## Standard Checks (run from workspace root)

- `npm run typecheck` — TypeScript 7 (`tsc --noEmit`)
- `npm run lint` — ESLint 10 (`eslint .` with Next.js Core Web Vitals + TypeScript rules)
- `npm test` — Smoke + M4 contract verification suite (`Other_Files/tests/*.test.ts`)
- `npm run build` — Production Next.js build check
- `python -I Other_Files/map/_tools/links.py .` — Verify all ICM markdown links and contract inputs resolve
