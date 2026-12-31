# Draft DPDP Act 2023 Retention, Consent & Appeal Policy

**Status:** Draft for owner / legal review — **not yet legally approved**. Do not claim formal DPDP compliance in production until signed off.

## 1. Purpose & Lawful Basis
NivaranOS collects civic grievance descriptions, broad locality/taluka, optional site photos/voice notes, and verified contact identifiers strictly to route, verify, and redress municipal grievances in Nanded District.

## 2. Data Inventory & Proposed Retention Windows
| Data Store | Contents | Proposed Hot Window | Post-Window Action |
| --- | --- | --- | --- |
| `grievances` | Complaint text, summary, status, locality | **1 year post-closure** | Export encrypted NDJSON to private R2 (`Other_Files/scripts/archive-cold-data.ts`), anonymize hot PII |
| `media_objects` (R2) | Citizen site photos, audio, crew before/after | **1 year post-closure** (originals purged sooner once sanitized WebP exists) | Delete objects; keep SHA-256 + review status |
| `grievance_embeddings` | `halfvec(768)` vectors (public non-sensitive RAG only) | Same as `grievances` | Delete on erasure or archival |
| `action_logs` | Append-only audit events | **Pending legal determination (3–7 yrs)** | Strip free-text PII at write time; switch FK to `ON DELETE RESTRICT` after legal sign-off |
| `grievance_appeals` | 30-day formal appellate review records | **Held while OPEN/ASSIGNED/ESCALATED** | Archive after final decision + appeal window |
| `ai_decision_cache` | Scoped exact-hash category IDs (no text/PII) | **30 days TTL** | Auto-expire |
| Telemetry (Langfuse / OTel) | Route, status, timing, category code (redacted) | **30–90 days** | Zero raw prompts, complaint text, phone, GPS, or tokens |

## 3. Citizen Rights & Erasure Workflow
- **Consent Receipt:** Versioned notice, purpose, language, and timestamp logged in `consent_receipts` at intake.
- **Erasure (`POST /api/v1/citizen/erasure`):** Requires verified receipt token, is idempotent (`request_key`), cancels pending `analysis_jobs`, deletes `grievance_embeddings`, anonymizes eligible PII, and writes an immutable `erasure_ledger` tombstone replayed before restoring any backup/archive.
- **Holds:** Cases with open appeals or legal holds transition to `PARTIAL_HOLD` rather than silent deletion.

## 4. Proposed 30-Day Appeal Policy (Pending Owner Sign-Off)
- **Window:** Final decision instant until **30 calendar days later in `Asia/Kolkata`**, excluding the exact cutoff instant.
- **Authority:** Assigned to a staff member in `resolution_members` with `can_review_appeals = true`; self-review is prohibited.
- **Distinction:** Unresolved repairs use the **dispute** flow; recurring incidents use linked reports; formal **appeals** review final decisions only.

## 5. Open Decisions Required Before Production Rollout
- Legal approval of `action_logs` retention period (and `ON DELETE RESTRICT` migration).
- Designated Data Protection Officer (DPO) contact and Grievance Officer escalation roster.
- Confirmation of backup purge schedule vs. `erasure_ledger` replay runbook.
