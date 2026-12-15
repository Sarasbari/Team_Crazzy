# NivaranOS

Policy-governed multilingual civic grievance redressal system (Next.js 16 App Router + Supabase pgvector + Gemini + Sarvam `saaras:v4` + Langfuse).

## Where things live

| Folder | Role | What it holds |
|---|---|---|
| [CONTEXT.md](CONTEXT.md) | L1 workspace contract | Factory vs runtime boundary and verification commands |
| [map/](map/AGENTS.md) | System Map (ICM Form 5) | Object cards, process cards, and `effects/` change-impact index |
| [docs/](docs/CONTEXT.md) | Factory reference specs | PRD, TRD, DB DDL spec, API contract, ADRs, testing matrix |
| `src/` | Live runtime product | Next.js App Router UI (`components/`), API handlers (`app/api/v1/`), core (`lib/`) |
| `data/` & `supabase/` | Factory ground truth | Verified seed CSVs (`C001`–`C030`, `D001`–`D020`, `800` rows) and SQL migrations |
| `scripts/` & `tests/` | Tools & verification | CLI seeding scripts (`scripts/`) and in-memory contract tests (`tests/`) |

## Route by task

| If you are… | Open first | Then check |
|---|---|---|
| Starting cold or navigating codebase | [CONTEXT.md](CONTEXT.md) | [map/AGENTS.md](map/AGENTS.md) |
| Changing a type, API route, or engine | [map/effects/CONTEXT.md](map/effects/CONTEXT.md) | Cited object/process cards + `src/` files |
| Checking architecture, schema, or policy rules | [docs/CONTEXT.md](docs/CONTEXT.md) | [docs/_index.md](docs/_index.md) |
| Verifying before finishing work | `npm run typecheck`, `npm run lint`, `npm test` | `python -I map/_tools/links.py .` |

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
