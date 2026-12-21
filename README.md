# NivaranOS — Policy-Governed Agentic Grievance Redressal

Multilingual voice/text intake + deterministic Category Master policy + cross-language RAG/incident grouping + transactional DB/webhook dispatch + Langfuse tracing for Nanded District (synthetic demo dataset).

## Stack
- **App:** Next.js `16.5.1` (App Router, Turbopack), React `19.3.1`, TypeScript `7` (`@typescript/native` + `@typescript/typescript6` for ESLint), Tailwind CSS v4, shadcn/ui, `motion/react`
- **DB/Vector:** Supabase PostgreSQL + `pgvector` (`768` dims, HNSW cosine index)
- **AI:** `gemini-3.1-flash-lite-preview` (primary), `gemini-3-flash-preview` (fallback), `gemini-embedding-001` (`768d`); override via `GEMINI_PRIMARY_MODEL` / `GEMINI_FALLBACK_MODEL`
- **Voice:** Sarvam `saaras:v4` (REST `multipart/form-data`, 50 Nanded `keyterms`)
- **Observability:** Langfuse OpenTelemetry (`LangfuseSpanProcessor` + Next.js `after()` `forceFlush`)

## Project Layout
- `src/app/` — Next.js App Router shell and thin `/api/v1/*` route handlers
- `src/components/` — Modular Single-SPA views (`citizen/`, `officer/`, `settings/`, `ui/`)
- `src/lib/` — Domain engines (`ai/`, `engines/`), DB & seed loader (`db/`), schemas (`schemas/`), services (`services/`), telemetry (`telemetry/`), webhooks (`webhooks/`)
- `supabase/migrations/` — Authoritative SQL schema, RPC functions, and RLS policies
- `data/` — Ground-truth CSVs (`department_directory.csv`, `grievance_category_master.csv`, `mock_grievance_history.csv`)
- `scripts/` — CLI utilities (`seed-csv.ts`, `seed-embeddings.ts`, `extract-keyterms.ts`)
- `tests/` — Automated smoke and contract verification suites (`smoke-m2.test.ts`, `verify-m4.test.ts`)
- `docs/` — Architecture specs, requirements, schema docs, and test plan ([docs/_index.md](docs/_index.md))
- `map/` — ICM System Map for agent navigation and change-impact analysis ([map/AGENTS.md](map/AGENTS.md))

## Setup & Database
```bash
npm install
cp .env.example .env.local
```

Required keys in `.env.local` (see [.env.example](.env.example)):
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- `GEMINI_API_KEY`, `SARVAM_API_KEY`
- `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASEURL`, `LANGFUSE_PROJECT_ID` (for trace deep links)
- `OFFICER_DEMO_TOKEN`

```bash
# Apply SQL migrations in Supabase
supabase db push

# Import verified CSVs (20 depts, 30 categories, 800 history rows) + generate 768d embeddings
npm run seed:csv
npm run seed:embeddings
```

## Docker
Docker Compose builds and runs the production Next.js app. Supabase, Gemini, Sarvam, and Langfuse remain external services.

1. Copy `.env.example` to `.env.local` and set the required service credentials and Supabase URL.
2. Build and start the app:

   ```bash
   docker compose --env-file .env.local up --build -d
   ```

3. Open [http://localhost:3000](http://localhost:3000). View logs with `docker compose logs -f app` and stop it with `docker compose down`.

The public Supabase settings and `NEXT_PUBLIC_BASE_URL` are embedded in the browser bundle at build time, so rebuild after changing them. For a Supabase instance running on the Docker host, use `http://host.docker.internal:54321` as its URL.

## Commands
```bash
npm run dev          # Five seeded Paper City tabs with hot reload
npm run dev:live     # Signed-in app with the configured database on 127.0.0.1:3200
npm run typecheck    # TypeScript check
npm run lint         # ESLint check
npm test             # Run all tests (tests/*.test.ts)
npm run test:db      # Real-Postgres migration/RPC/RLS tests (PGlite, no Docker)
npm run build        # Production build
python -I map/_tools/links.py .   # Validate ICM links and contracts
```

## Core Invariants
- **No Silent Drops:** `POST /api/v1/grievances` commits Postgres row (`GRV-00801+`) before AI runs.
- **Policy Authority:** `grievance_category_master.csv` (`C001`–`C030`) overrides LLM classification.
- **No AI Auto-Close:** Sensitive (`C010`, `C017`, `C018`, `C026`, `C030`) and all live cases are never auto-closed by AI.
- **Synthetic Disclaimer:** Seed contacts (`is_real_contact=false`, `.invalid` emails, `MOCK-WEBHOOK-D001..D020`) and 800 historical rows (`data_origin='SYNTHETIC_DEMO'`) are synthetic.
