# Change-Impact Index (`effects`)

If you are changing **X**, open only these cards before touching code:

| If changing… | Open these cards first |
|---|---|
| `grievances` table / `GrievanceRow` / `CitizenRecordState` / `receipt_hash` | [grievance](../objects/domain/grievance.md) · [grievance-routes](../objects/api/grievance-routes.md) · [citizen-flow](../objects/ui/citizen-flow.md) |
| `category_master` (`C001`–`C030`) or sensitive flags | [category-master](../objects/domain/category-master.md) · [policy-gate](../objects/engines/policy-gate.md) · [safety-gate](../objects/engines/safety-gate.md) |
| `departments` (`D001`–`D020`) or `MOCK-WEBHOOK-*` | [department](../objects/domain/department.md) · [audit-outbox](../objects/domain/audit-outbox.md) · [officer-assign-and-webhook](../processes/officer-assign-and-webhook.md) |
| Gemini prompts, schemas, or analysis stages | [orchestrator](../objects/engines/orchestrator.md) · [intake-to-analyze](../processes/intake-to-analyze.md) · [telemetry](../objects/engines/telemetry.md) |
| RAG / Duplicate formula / SLA risk (`n >= 10`) | [rag-dup-sla](../objects/engines/rag-dup-sla.md) · [incident-group](../objects/domain/incident-group.md) |
| Sarvam `saaras:v4`, `audioDuration`, or Nanded talukas/localities | [intake-routes](../objects/api/intake-routes.md) · [rag-dup-sla](../objects/engines/rag-dup-sla.md) · [citizen-flow](../objects/ui/citizen-flow.md) |
| Officer auth, queue pagination, review, or unmask | [officer-routes](../objects/api/officer-routes.md) · [officer-console](../objects/ui/officer-console.md) · [sensitive-unmask](../processes/sensitive-unmask.md) |
| CSV seed data, health/maintenance, rate limits, or Settings Modal | [csv-seed-sync](../processes/csv-seed-sync.md) · [system-routes](../objects/api/system-routes.md) · [settings-modal](../objects/ui/settings-modal.md) |
| SQL migrations, RPCs, sequences, RLS, or DB integration tests | [grievance](../objects/domain/grievance.md) · [audit-outbox](../objects/domain/audit-outbox.md) · [rag-dup-sla](../objects/engines/rag-dup-sla.md) · `Other_Files/tests/integration/db.test.ts` |
| App shell, language pills, or motion spring | [app-shell](../objects/ui/app-shell.md) · [unused-ui-primitives](../objects/ui/unused-ui-primitives.md) |
