# NivaranOS System Map

A walkable edit graph of NivaranOS nouns (`objects/`), movements (`processes/`), and change impacts (`effects/`).

## Product vs Code Collisions

| Product / UI Term | Code / DB Name | Owning File |
|---|---|---|
| Citizen Receipt / Track | `CitizenRecordState` / `citizenTrackResponseSchema` | [grievance.ts](../../Backend/lib/schemas/grievance.ts) / [citizen-flow.tsx](../../Frontend/components/citizen/citizen-flow.tsx) |
| Protected / Redacted Case | `sensitive` + `identity_hiding` flags | [policy.ts](../../Backend/lib/engines/policy.ts) |
| Repeat Issue / Group | `incident_groups` + `incident_members` (`INC-xxxxx`) | [duplicates.ts](../../Backend/lib/engines/duplicates.ts) |
| Policy Override Gate | `evaluateDeterministicPolicy` (`C001`–`C030`) | [policy.ts](../../Backend/lib/engines/policy.ts) |
| Native Webhook Target | `MOCK-WEBHOOK-D001`..`D020` (`webhook_deliveries`) | [outbox.ts](../../Backend/lib/webhooks/outbox.ts) |

## Where things live

| Folder | Role | Contents |
|---|---|---|
| [CONTEXT.md](CONTEXT.md) | Map rules | Universes (`live`, `leftover`, `ghost`) and citation rules |
| [_meta/schema.md](_meta/schema.md) | Schema | Closed card types (`object`, `process`) and frontmatter |
| [objects/](objects/CONTEXT.md) | Nouns | Domain tables, API routes, engines, and UI shells |
| [processes/](processes/CONTEXT.md) | Verbs | End-to-end runtime & seed movements |
| [effects/](effects/CONTEXT.md) | Impact index | Which cards to open before editing X |
| `_templates/` & `_tools/` | ICM tooling | Card stamps and `index.py` / `links.py` / `viz.py` |
