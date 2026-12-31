# NivaranOS: AI Grievance Redressal

HackFusion 4.0. An AI agent that takes a citizen's complaint, understands it, applies policy, acts on it and hands risky cases to a human.

> **Status:** this README describes the planned design. Update it as features are built.

## Core features

- Text and voice intake in Marathi, Hindi and English (photos optional)
- Policy check against the category master, including sensitive and identity-hiding flags
- Retrieval of similar past cases, used as evidence only
- Duplicate grouping by meaning, place and time, with a reference number per complaint
- Prediction of SLA breaches and recurrence
- Department assignment, notifications and webhooks
- Citizen chat portal and officer dashboard
- Audit log and public trace

## Architecture

```mermaid
flowchart LR
  A[Text / Voice / Photo] --> B[Intake]
  B --> C[Validation]
  R[(Past cases)] --> C
  C --> D{Policy check}
  D -->|allowed| E[Auto-resolve or assign]
  D -->|sensitive or unsure| F[Human review]
  E --> G[(Cases, tasks, events)]
  F --> G
  S[Scheduler] --> G
```

**Planned stack:** Python, LangGraph (orchestration), Langfuse (tracing). Add the database, backend and frontend choices here.

## Data model

Base tables:

| Table | Holds |
|---|---|
| `cases` | One grievance with a permanent ID |
| `tasks` | Department work: owner, deadline, status |
| `events` | Append-only timeline |
| `policy_versions` | Version, rules, form fields, active flag |
| `users` | Accounts and roles |

Additions needed for the extensions:

| Extension | Schema |
|---|---|
| 1. Live changes | `cases.policy_version`, `cases.submitted_at`, `cases.custom_fields` (JSON) |
| 2. Prompt injection | `users.role`; blocked attempts logged in `events` |
| 3. Dependencies | `task_dependencies`; `task_transfers` (from, to, reason, progress) |
| 4. Photo checks | `evidence` (task, file path, hash, captured time, location, result, reviewer) |
| 5. Poor connectivity | `drafts`; unique `cases.client_submission_id`; `reminders` |
| 6. Hotspots | `cases.location`, `cases.incident_id`; `hotspot_alerts` (linked case IDs) |
| 7. Escalation | `escalation_level` and `due_at` on cases or tasks; `escalations` (unique trigger key) |

All time comes from one `clock.now()` function so that it can be simulated.

**Live "schema change" means a form change, not a database migration.** New form fields are stored in `policy_versions` and answers in `cases.custom_fields`, so updates need no restart. Change database tables during development, using a migration tool such as Alembic.

## AI safety rules

- AI cannot reject a complaint, decide legal liability or close a sensitive case.
- Priority is never based only on the number of reports.
- Complaint text, retrieved cases and image text are data, not instructions.
- Permissions and actions are checked in code.
- Every AI action is logged as `AI_SYSTEM` with model, confidence, time and reason.

## Extensions (all required)

| # | Extension | Approach | Demo check |
|---|---|---|---|
| 1 | Live policy and schema changes (V2 to V4) | Versioned rules in the database, validated and applied atomically; bad updates keep the old rules; no duplicate work orders | Apply an update to an open case: new department, deadline and question |
| 2 | Prompt injection | Model only suggests; code enforces roles and policy; identities masked | Water complaint asking for admin access: issue proceeds, permissions unchanged |
| 3 | Dependencies and hand-off loops | Linked tasks; loop detection alerts a senior officer | Road blocked until pipe fixed; stop A → B → A |
| 4 | Field verification | Vision comparison, image hashing, feature matching; doubtful evidence to a human | One plausible repair, one reused or mismatched photo |
| 5 | Silent citizens and poor connectivity | Saved drafts, unique submission ID, reminders; silence is not agreement | Disconnect and retry creates one case |
| 6 | Recurring hotspots | Merge same-incident reports, then find repeats after repairs; officer reviews | Multiple reports of one leak vs. leaks months apart |
| 7 | Reopening and escalation | Duty officer → supervisor → senior → human intervention; each trigger once | Simulated clock: dispute, then missed deadline |

## Build order

Foundation → 1 → 7 → 3 → 2 → 5 → 4 → 6

## Setup

```bash
python -m venv .venv && source .venv/bin/activate
pip install -U langfuse langgraph langchain python-dotenv
```

Create `.env` and add it to `.gitignore`:

```
LANGFUSE_PUBLIC_KEY=pk-lf-...
LANGFUSE_SECRET_KEY=sk-lf-...
LANGFUSE_BASE_URL=https://us.cloud.langfuse.com
```

Add run commands here once the app entry point is final.

## Load testing (optional)

Deployment is not compulsory. Locally, use k6 with OpenTelemetry and Grafana, and mock the AI model.

## Submission checklist

- [ ] GitHub repo with this README
- [ ] Public trace link (fake data only)
- [ ] 2 to 5 minute demo: auto-resolved case, sensitive case held for a human, duplicate or escalation
- [ ] All seven extension demo checks