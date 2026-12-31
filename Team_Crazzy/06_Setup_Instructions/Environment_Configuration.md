# Environment Configuration

## The local demo needs no configuration

`npm run dev` (inside `01_Source_Code/`) starts all five portals on an in-memory database
with the organiser's sample data. **No accounts, keys or `.env` file are required.**
AI features that need a provider key stay off, and the workflow continues by hand.

## Running against your own services

Copy the example file and fill in what you need:

```bash
cd 01_Source_Code
cp .env.example .env.local
```

`.env.local` is git-ignored. Never commit real keys. Only variables starting with
`NEXT_PUBLIC_` reach the browser; never put a secret behind that prefix.

### Required for a live deployment

| Variable | What it is |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase public (anon) key |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only key. Never expose it to the client |
| `NEXT_PUBLIC_BASE_URL` | Public address of the site, `http://localhost:3000` locally |
| `RESOLUTION_ENABLED` | `true` turns on the officer, department, worker and admin workflow |
| `OFFICER_DEMO_TOKEN` | Secret that guards officer actions. Use a long random string |

### AI and voice (optional)

| Variable | What it enables | Without it |
|---|---|---|
| `GEMINI_API_KEY` | Category suggestion, report assistant, embeddings | Officers classify by hand |
| `GEMINI_PRIMARY_MODEL`, `GEMINI_FALLBACK_MODEL` | Override the model names | Built-in defaults |
| `SARVAM_API_KEY` | Hindi, Marathi and English speech-to-text | Citizens type instead |
| `DICTATION_REVIEW` | `false` turns off the second-pass clean-up of dictated text | On |

### Sign-in (optional)

| Variable | What it is |
|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Clerk Google sign-in for citizens. Leave both blank to use Supabase Google sign-in |
| `STAFF_SWITCHER` | `true` shows links to the staff desks on the citizen page. Desks still ask for a password |

`.env.auth.example` lists the one-off values used by `Other_Files/scripts/m1-auth.mjs`
to configure Google and Twilio sign-in in Supabase.

### Notifications and chat (optional)

| Variable | What it is |
|---|---|
| `SMTP_USER`, `SMTP_APP_PASSWORD` (`SMTP_HOST`, `SMTP_PORT`) | Email sending |
| `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TOKEN` | WhatsApp Cloud API |
| `WHATSAPP_TEMPLATE_NAME` and `..._ESCALATED`, `..._ACTION`, `..._CLOSED` | Approved message templates |
| `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` | WhatsApp chatbot webhook at `/api/v1/whatsapp/webhook` |
| `BOT_RECEIPT_KEY` | Random string of 32+ characters for chat storage keys and receipt codes |
| `VOICE_STREAM_SECRET` | Password for the phone-call socket (`npm run voice`) |
| `NOTIFY_OFFICER_EMAIL`, `NOTIFY_OFFICER_PHONE` | Who receives escalation and deadline alerts |
| `NOTIFY_ALLOWLIST_EMAILS`, `NOTIFY_ALLOWLIST_PHONES` | Nothing is sent to an address that is not listed |

### Monitoring and background work (optional)

| Variable | What it is |
|---|---|
| `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASEURL` (or `LANGFUSE_BASE_URL`), `LANGFUSE_PROJECT_ID` | AI call tracing |
| `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_SERVICE_NAME` | OpenTelemetry export. Leave the endpoint unset to disable |
| `NIVARAN_SCHEDULER_SECONDS` | How often alerts, escalations and retries run. Default 60, `0` disables |
| `MAINTENANCE_CRON_SECRET` | Bearer secret for `GET /api/v1/system/maintenance` from a cron job |
| `NIVARAN_ASYNC_ANALYZE` | `true` runs report analysis in the background |
| `NIVARAN_USAGE_METRICS` | `true` records provider usage numbers |
| `NIVARAN_INTERNAL_ORIGIN` | Origin for the internal webhook. Blank delivers in-process |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Shared rate limiting across several servers |
| `QUEUE_CURSOR_SECRET` | Signs officer queue page cursors |
| `NIVARAN_R2_ENABLED`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` | Cloudflare R2 media storage |

### Pilot feature flags (off by default)

`NEXT_PUBLIC_M2_PREVIEW`, `NEXT_PUBLIC_M3_COLLECTIVE`, `NEXT_PUBLIC_M4_VILLAGE`,
`NEXT_PUBLIC_M5_INTELLIGENCE`, `M5_GEMINI_ENABLED`, `NEXT_PUBLIC_M5_BROWSER_ALERTS`,
`SANITATION_JOBS_ENABLED`, `SANITATION_DEMO_SCOPE`, `NIVARAN_DEMO_SIMULATIONS`.
Each needs its matching database migration first; see the comments in `.env.example`.

### Local testing switches (never set these on a deployed server)

| Variable | What it does |
|---|---|
| `PAPER_POLICY` | Policy version the demo starts on (`1` to `4`). Default `2` for `npm run dev` |
| `PAPER_NO_OPEN` | `1` stops the demo from opening browser tabs |
| `PAPER_PROVIDERS` | `1` lets the demo call real AI providers with your keys |
| `PAPER_JUDGE` | Enables the demo clock used to show deadlines passing |
| `LIVE_NO_AUTH` | `1` skips sign-in for `npm run dev:live` on your own computer |
