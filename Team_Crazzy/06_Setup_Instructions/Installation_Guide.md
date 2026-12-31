# Installation guide

All commands run from `Team_Crazzy/01_Source_Code`.

## Requirements

- Node.js 22 and npm
- Git
- About 2 GB of free disk space
- A current browser

Versions and packages are listed in [Requirements.txt](Requirements.txt).

## Option A: local demo (no accounts needed)

```bash
git clone https://github.com/Sarasbari/Team_Crazzy.git
cd Team_Crazzy/Team_Crazzy/01_Source_Code
npm ci
npm run dev
```

Open the five portals: citizen http://127.0.0.1:3000, officer :3001, department :3002, worker :3003, administrator :3004. The first page load compiles and can take a while.

The data lives in memory and resets on restart. To start on policy version 1 (before any update):

```powershell
$env:PAPER_POLICY="1"; npm run dev
```

```bash
PAPER_POLICY=1 npm run dev
```

To use live Gemini and Sarvam in the local demo, put the keys in `.env.local` and set `PAPER_PROVIDERS=1`.

## Option B: with your own Supabase project

1. Copy `.env.example` to `.env.local` and fill it in. See [Environment_Configuration.md](Environment_Configuration.md).
2. Apply the database migrations in `Database/supabase/migrations/` in file name order, with the Supabase SQL editor or the Supabase CLI:

   ```bash
   supabase db push --workdir Database
   ```

3. Optional, only with PostGIS enabled: apply `Database/supabase/migrations_pg_extensions/202612230101_ext_postgis.sql`.
4. Load the seed data:

   ```bash
   npm run seed:csv
   npm run seed:embeddings
   ```

5. Set `RESOLUTION_ENABLED=true` and start the app:

   ```bash
   npm run dev:live
   ```

   It serves on http://127.0.0.1:3200, with staff desks on the next four ports.

Staff accounts and passwords for a hosted database are described in [resolution_runbook.md](../02_Documentation/reference/resolution_runbook.md).

## Production build

```bash
npm run build
npm run start
```

## Docker

```bash
docker compose -f Other_Files/compose.yaml --env-file .env.local up --build
```

## Verify the installation

```bash
npm run typecheck
npm run lint
npm test
npm run test:db
npm run policy:check
```

## Common problems

| Problem | What to do |
|---|---|
| A port is in use | The local demo moves to ports 3100–3104 and prints them. |
| "The V2 files are not in Database/data" | Run the command from `01_Source_Code`. |
| Microphone or camera does not start | Use http://127.0.0.1 or HTTPS. |
| AI replies look fixed | Expected in the local demo without `PAPER_PROVIDERS=1`. |
