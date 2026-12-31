---
type: specification
status: in-progress
description: NivaranOS 2.0 citizen accounts, collective grievances, locality feeds and village governance.
---

# NivaranOS 2.0 product requirements

**Product decision record · 19 December 2026 · Proposed for pilot**

A resident should be able to speak a complaint in their language, find out whether neighbours have already reported it, get a receipt when they need one and see what the department did. Residents who have nothing to report should still be able to check local services and announcements.

This is the target product. The [original PRD](product_requirements_document.md) describes the earlier scope. Runtime and migrations govern current behaviour. The [M1 pilot](m1-pilot.md) includes phone and Google sign-in, profiles, locality, automatic saving and reviewed residence checks. No public feed or new publication permission is active.

## 1. Scope and decisions

| Decision | Product consequence |
|---|---|
| Progressive verification | Phone OTP is primary. Google is optional. Residence is a separate, expiring assertion. Filing and protected reporting must remain accessible without residence proof. |
| Collaborative complaints | Follow, confirm, join, provide evidence, discuss, dispute and request a formal linked receipt are distinct actions. |
| Hybrid locality | Keep a home village or ward, optionally use current location and follow other areas. Travel never changes home or verified membership. |
| Moderated community | Residents submit posts for review. An approving moderator cannot turn a resident post into an official notice. |
| Accountability | Officers publish progress and evidence. Residents can challenge an incomplete repair. Existing policy governs deadlines, escalation and closure. |

Start with the configured Nanded pilot and English, Hindi and Marathi. Examples involving Rampur illustrate journeys only. Wider rollout depends on a validated locality directory, language coverage, department ownership and moderation capacity.

**Out of scope for the pilot** are private messaging, public citizen profiles, advertising, leaderboards, automatic rejection by popular vote, autonomous AI closure, continuous location tracking and unverified financial or contractor data. This product does not replace emergency dispatch.

## 2. Users and navigation

| User | Need | Primary route |
|---|---|---|
| First-time or assisted filer | Speak, review, submit and retain a receipt without learning the feed | Report |
| Returning citizen | Recover authorised cases on a different device | My Cases |
| Resident, commuter or visitor | Find a nearby problem and subscribe without disclosing home | Nearby and Home |
| Verified resident | Provide local confirmation, participate in a locality poll | Issue and My Village |
| Officer, department or field worker | Investigate, assign and document work within existing authority | Command Centre and queue |
| Moderator, publisher or administrator | Review content, issue notices or manage scoped access | Separate staff workspaces |

Keep five mobile destinations in order — Home, Nearby, Report, My Village or My Ward, My Cases. Keep Report reachable in one action. Profile, language, privacy and notification settings open from the header. Large screens use the same destinations with more space for the map, timeline or filters. Continue the existing Paper City visual language. Never block reporting behind feed loading, GPS consent or a community tutorial.

## 3. User journeys and acceptance scenarios

### J1 · First sign-in and return on a shared phone

1. Choose language and request a mobile code. Explain that signing in may create an account. Offer Google when configured.
2. Verify the code. Offer display name, home locality and notification preferences. Allow skipping optional fields. Ask for GPS only on a location action.
3. Select an optional residence verification route. Show pending, accepted, rejected with reason, expired or revoked. Provide correction and appeal.
4. Open My Cases, save a receipt and sign out. A second user sees no prior history.
5. On another device, sign into the same account and retrieve the saved case with current status.

**AC-01** An invalid, expired or reused code grants no history. A resend respects provider limits and allows number correction. A Google-only login cannot assert phone control or residency. Linking providers requires fresh proof of both identities. Matching names, email addresses or phone strings never silently transfer cases.

**AC-02** Changing home leaves the old residence assertion separate. Expired or revoked assertions stop granting local privileges on the next request. Denied verification preserves standard filing and case access.

### J2 · Report first, sign in later

1. Speak or type a problem, optionally attach evidence and review the transcript, location and language before submitting.
2. If eligible, review similar public issues. Choose follow, join, file a linked grievance or continue separately.
3. Receive a private receipt. An authenticated filer should be offered account saving by default for eligible cases with an explicit opt-out. Guest filers can save later with proof.
4. In My Cases, review status, assignment, due date and timeline. Retain the private code for actions that require additional proof.
5. If the receipt lacks proof, offer assisted recovery. Never transfer ownership based on the ID alone.

**AC-03** A failed account save leaves filing and receipt delivery intact. A successful retry creates one link. A second account with the same receipt cannot take over. Wrong, unavailable and already claimed receipts yield no ownership details.

**AC-04** Saved history survives sign-out. Search and filters cover active, overdue and resolved cases. Separate tabs cover joined issues, following and drafts. Authorised users can download acknowledgments, supply missing information and request escalation when permitted. History access alone does not unlock protected details.

### J3 · A commuter discovers a broken pipe

1. Home shows a service notice for the home village. Nearby uses the commuter's current position with permission.
2. Select 500 m, 1 km, 5 km or 10 km. Switch between map and list without losing filters.
3. Open a public issue, read the official timeline and follow it. Choose whether to receive future updates.
4. Deny GPS and manually select another ward. Return home without changing the saved village.

**AC-05** Matching map and list filters yield the same eligible issue IDs, accounting for clusters and pagination. An issue on the selected radius boundary is included. Missing or stale location prompts manual choice. Home, current and followed localities have distinct labels.

**AC-06** A guest can read public updates. A restricted issue requires valid membership at request time. Neither a direct link, map tile, search, cache, count nor notification reveals a protected case.

### J4 · One incident affects multiple households

1. A second resident reports water loss. Category, place, time and semantic similarity suggest an existing incident.
2. The resident joins, adds a photo and requests a personal formal receipt. A third resident follows without joining.
3. An officer confirms the grouping, publishes one common progress update and separately handles individual exceptions.
4. A different leak was grouped by mistake. The officer splits it, gives a reason and notifies affected participants.

**AC-07** Two distinct affected accounts, one additional follower and two formal grievances produce counts of two affected, one explicit follower and two linked grievances, assuming no automatic subscriptions. Repeating an action cannot inflate counts. Households are never inferred from account counts.

**AC-08** Joining does not issue a formal receipt. Each formal filing keeps its original acknowledgement, SLA clock, department history, appeal rights and evidence. Merge or split never silently closes a grievance. Similarity failure allows independent submission.

### J5 · Comment, corroborate or dispute

1. A signed-in citizen selects observed, affected, add evidence or add update. A voice comment becomes editable text before posting.
2. Show verified local observations separately from other observations. Offer translation and original language.
3. A resident privately flags a wrong location, duplicate, outdated report, misleading evidence or abuse.
4. A moderator reviews, records a reason, acts and allows appeal. Notify the submitter without identifying the reporter.

**AC-09** One active response per account, issue and response type. Retraction updates counts. A resident may be both affected and an observer. Display counts independently with no truth percentage. An unconfirmed issue remains eligible for normal handling.

**AC-10** Pending evidence and flagged private explanations never appear in public responses. Removed content is withdrawn from translations, previews and search. A denied author receives a safe explanation and an appeal route. No dispute automatically changes official validity.

### J6 · The department reports a repair

1. The assigned team submits work evidence and a proposed outcome. The responsible officer reviews before publishing eligible before and after images.
2. Followers receive a public update. Affected residents can confirm or report an ongoing issue. The formal complainant can challenge through the private workflow.
3. Eighteen confirmations and three reports of remaining damage trigger review of the affected lanes. Record reopen, partial work, new linked incident or upheld outcome with reasons.

**AC-11** Resolution reported, citizen feedback and official closure remain distinguishable. Silence is not confirmation. A minority dispute remains visible to authorised reviewers even after closure. A repeated submission cannot duplicate feedback or reopen automatically.

### J7 · Village information and community posts

1. A publisher targets a maintenance notice to a ward, adds dates, issuing office, attachments and translations, previews and schedules it.
2. A resident listens, saves it and enables a reminder. A correction identifies what changed. Expired notices leave active lists.
3. A resident submits a cleanliness drive. A moderator returns it for a date correction. After resubmission and approval it appears under Community.
4. An administrator posts a development milestone with a source record. A resident reports a related problem from the project page.

**AC-12** Only authorised publishers in scope can issue notices. Drafts, scheduled future content and expired alerts do not appear as current. A correction reaches prior recipients where enabled. Residents can distinguish official, corrected, expired and community content without colour.

**AC-13** Submitted posts are invisible until approved. The author cannot self-approve. Changes to an approved post require review of the new version. Rejected content is private. A project with no budget source displays unavailable, never an invented value.

### J8 · Ask Nivaran and reconnect after poor connectivity

1. Ask in Hindi when water service will resume. Retrieve the current authorised notice and eligible issue updates.
2. Read or listen to an answer with issuing authority, timestamp and links. If sources conflict, show both and state the uncertainty.
3. During an outage save an opt-in draft. Review before retrying after connection returns.

**AC-14** Unsupported dates are never guessed. Private questions require account and case authorisation before retrieval. A failed translation leaves the original available. The assistant cannot publish, file or close a complaint without the relevant explicit workflow.

**AC-15** An offline draft never displays a success receipt. Retrying the same submission yields one grievance. Shared-device mode offers draft removal and avoids retaining private audio by default.

## 4. Permissions and trust boundaries

All permissions are checked on the server for every object and action. Hide unavailable controls as a convenience. Deny unlisted actions. A staff account gains no resident powers through its job title.

| Action | Guest | Signed-in citizen | Verified resident | Staff |
|---|---|---|---|---|
| Read public issues, notices and approved posts | Yes | Yes | Yes | Yes |
| File, track by receipt, use protected intake | Per intake policy | Same | Same | Assisted only under existing rules |
| Read private history | No | Own only | Own only | No account browsing |
| Follow, join, comment, attach, report, dispute | Sign in | Yes within audience | Same | Separate citizen identity |
| View resident-restricted issue | No | No | Matching membership | Assigned scope only |
| Verified local confirmation or poll | No | No | Matching active assertion | No staff override |
| Submit community post | No | Yes | Yes | Separate citizen identity |
| Assign, inspect, submit work, close | No | No | No | Existing role and case checks |
| Moderate, publish, verify residence | No | No | No | Separate explicit grants |

| Staff permission | Allowed | Boundary |
|---|---|---|
| Officer | Triage, group, assign, post official case updates, review resolution | Jurisdiction and category clearance |
| Department and worker | Accept assignments, update work, provide evidence | Assigned work only, no independent publication |
| Moderator | Review posts, comments, evidence and reports | Assigned locality, no access to underlying private grievance by default |
| Publisher | Draft, schedule, correct and retire notices | Named authority and target hierarchy |
| Residence reviewer | Approve, reject, revoke or renew membership | Minimal proof, no self-review |
| Administrator | Manage grants, locality directory and audit | No implicit right to unmask or bypass clearance |

### Identity and recovery rules

- Use a stable account UUID. Keep provider identities, phone confirmation and residency separate. Require fresh authentication for provider changes, recovery and sensitive exports.
- Home selection is self-declared. Rural hierarchy supports state, district, block, Gram Panchayat and village. Urban hierarchy supports state, district, municipality, ward and locality. Use stable IDs and configurable parent relationships.
- Record verification method, authority, jurisdiction, expiry, decision and audit reference. Minimise retained documents. Pilot authority must approve verification and deletion procedures before accepting proofs.
- Shared phones need a visible exit, session expiry, account switching and generic lock-screen notifications. A recycled number or lost device requires an approved recovery route before release.
- Protected and anonymous paths are separate from saved history. No silent association with account identity. Keep proof and appeal rights available outside the feed.

## 5. Publication, discovery and participation rules

### Privacy classification

| Class | Example | Audience |
|---|---|---|
| Public | Broken public streetlight | Sanitised public projection |
| Locality restricted | Local service matter approved for restricted distribution | Verified members and assigned staff |
| Private | Personal benefit or document dispute | Authorised filer and assigned staff |
| Protected | Harassment, abuse, corruption allegation or protected identity | Explicitly cleared workflow only |

**BR-01** Default to unpublished while screening, during errors or when classification is uncertain. Publication requires an eligible category, applicable consent, a passed screening result and an authorised release. A filer may narrow visibility. Mandatory restrictions always win. No bulk publication of legacy records.

**BR-02** Use a separate public ID and allowlisted projection containing approved title, summary, category, approximate site, department, public milestones, sanitised evidence and aggregate participation. Exclude receipt IDs, names, original recordings, phone numbers, private coordinates, documents, internal notes, hashes and model traces. Check text, faces, plates, metadata, attachments and translations. Withhold unsafe media.

**BR-03** Re-evaluate visibility after edits, regrouping, policy changes or withdrawal. Check audience before ranking and on every detail or media fetch. Invalidate stale projections, caches, saved previews and queued deliveries. Suppress small aggregates where re-identification is possible. Pilot administrators must set the threshold before release.

**BR-04** Publish neutral labels such as newly reported, community corroborated, evidence available, officially verified and under review. Proposed pilot threshold for community corroboration is three distinct eligible observations. Show underlying counts. Only an authorised inspection can establish official verification.

### Home ranking and map behaviour

Show critical official alerts first, then personal updates, a report action and the feed. Include issues, approved notices, projects, community posts and resolution requests. Present For You, Nearby, Following and Resolved views. Offer latest, nearest, most affected and recently resolved sorting. Provide a short reason such as “In your home village”.

**BR-05** Proposed pilot ranking uses values in [0,1]. Exclude unavailable signals and divide by the sum of available weights. Never request GPS merely to fill a missing signal.

| Signal | Weight | Initial calculation |
|---|---:|---|
| Proximity | 25 | max(0, 1 − distance / selected radius) using the safe public site |
| Locality | 20 | Home 1, followed 0.7, other 0 |
| Urgency | 20 | Approved policy level critical 1, high 0.75, medium 0.5, low 0.25 |
| Freshness | 15 | 0.5 raised to elapsed days / 7 since publication or meaningful progress |
| Impact | 10 | min(1, log(1 + distinct affected accounts) / log(101)) |
| Relevance | 10 | Followed issue 1, subscribed category 0.5, otherwise 0 |

**BR-06** Break ties by latest meaningful update then stable public ID. Comments do not refresh an issue. Collapse duplicate incidents. Reserve one slot per ten general results for an older unresolved or underrepresented eligible issue when available. Never let ranking change official priority, SLA or routing. Verify deterministic ordering with fixed time, missing GPS, ties and repeated pages.

**BR-07** Nearby uses consented current location or manual area, category, department, urgency, status, age and confirmation filters. Use a geospatial index after checking hosting support. Avoid retaining exact movement history. Offer list parity for screen readers and low-data devices.

### Discussion, evidence and feedback

**BR-08** Enforce uniqueness for participant actions and idempotency for writes. Preserve action timestamps, retractions and decision history. Display public aliases only. Verified badges disclose no documents. No public list of affected people.

**BR-09** Screen user-generated text and uploads before publication. Constrain types and sizes, quarantine files, validate content, remove metadata and require review for uncertain material. Rate-limit accounts and suspicious bursts. Queue suspected coordination for staff review. Preserve the underlying complaint.

**BR-10** Keep personal feedback separate from community sentiment. Route unresolved feedback to the responsible reviewer. Carry original deadlines through assignment changes and grouping. Prevent concurrent updates from overwriting a more recent decision.

## 6. Village, staff and intelligence requirements

| Area | Required behaviour | Release test |
|---|---|---|
| Village overview | Monthly reported, active, overdue and resolved counts with period, scope, freshness and definitions | Reconcile fixture totals with deduplicated public incidents. Suppress restricted detail. |
| Notices | Water, power, roads, health, school, agriculture, schemes, emergency and development notices with issuing authority, local time, expiry and attachments | Test adjacent wards, delayed delivery, correction and cancellation |
| Meetings and polls | Gram Sabha agenda, place, schedule, minutes, reminders and optional advisory polls | One eligible response per poll. No substitution for formal voting. |
| Projects | Authorised records, department, budget source, schedule, milestones, dated photos and related reports | Preserve revision history and show stale or missing sources |
| Command Centre | Grouped backlog, oldest linked case, affected count, deadlines, assignment, investigation and common updates | One public update fans out once. Private fields remain separate. |
| Review queues | Moderator decisions, appeals, unresolved repairs and ageing | Out-of-scope staff denied. Reason, actor and time recorded. |
| Analytics | Recurrence, repeated repairs, backlog, dispute patterns and underserved areas | Show denominators, time window and source. No automatic sanctions. |
| AI assistance | Existing speech, language, classification and similarity plus summaries, screening and grounded answers | Test mixed languages, uncertain matches, redaction and unavailable providers. Human fallback remains usable. |

### Notifications

| Event | Default treatment |
|---|---|
| Authorised emergency warning | Immediate, geographically scoped under approved policy |
| Personal action, assignment, resolution or deadline | Immediate private inbox with generic external preview |
| Followed issue or village notice | Configurable immediate or digest |
| Planned disruption or meeting | Optional advance reminder in local time |
| Nearby discoveries and weekly village summary | Opt-in digest with aggregated counts |

Start with an in-app inbox. Add push, SMS and WhatsApp only after channel approval, consent and delivery testing. Respect language, quiet hours, unsubscribe and jurisdiction. Deduplicate by recipient, event, revision and channel. Recheck audience at send time. Retry transient failures, surface permanent failures and prevent duplicate fan-out. A disabled notification must never suppress a formal acknowledgement.

## 7. Engineering contract

Keep existing grievance and incident records authoritative. Extend the existing Next.js, Supabase, PostgreSQL, pgvector, speech and AI services. Reuse the policy and audit workflows. Validate PostGIS availability before selecting a map implementation.

| Data group | Proposed records and invariants |
|---|---|
| Identity | Auth users, citizen profiles, account links, residence assertions, locality hierarchy and subscriptions. Separate owner, home and verification keys. |
| Publication | Public issues, visibility decisions, incident mappings, revisions and timeline. Public ID independent of formal receipt. |
| Participation | Participants, follows, confirmations, comments, evidence, disputes and feedback. Unique active actions and versioned moderation. |
| Governance | Publisher grants, notices, posts, meetings, polls, projects and milestones. Scoped approval and expiry. |
| Delivery | Preferences, inbox, outbox and audit events. No raw complaint content in telemetry. |

Proposed API groups under /api/v1 include citizen profile and localities, citizen cases, public issues, issue actions, village content, staff moderation, notifications and assistant queries. Use schema validation, bounded cursor pages, scoped object checks, idempotent writes and safe errors. Never pass a client-provided owner ID into an ownership decision.

### M1 pilot implementation contract

- The welcome and eligible receipt screens open My Cases. The current client accepts a ten-digit Indian number and six-digit SMS code. Google uses a popup with PKCE. Sessions stay in memory while the citizen flow is mounted. Closing the panel keeps the account available for filing. Reload or sign out to end local access.
- GET /api/v1/citizen/cases takes a bearer token and optional after cursor. It returns at most 20 saved IDs, dates and current official statuses plus a continuation cursor. No private text is returned.
- POST on the same route requires a verified phone or Google session, x-grievance-id and x-receipt-token. Only the digest reaches the database. A unique case key prevents reassignment. Protected, identity-hidden, pending analysis, failed analysis and tokenless cases are ineligible.
- The migration [citizen cases](../../01_Source_Code/Database/supabase/migrations/202612190001_citizen_cases.sql) adds a private index and two server functions. A link proves receipt possession. It grants no new edit, publication or unmasking authority.
- Configure Supabase phone authentication, an SMS provider, project keys and abuse controls in isolation. Apply migrations in order. Verify two test accounts, invalid OTP, wrong receipt, sign-out, expiry and status refresh before enabling a pilot. Do not log headers. Roll back by hiding the entry and disabling the route while retaining private links.

Eligible receipts are saved on final confirmation unless the signed-in citizen opts out. Residence review uses a local office check with a separate scoped reviewer. The pilot supports identity linking, sign-out on other devices, receipt search, status and overdue filters, acknowledgement downloads and an encrypted local draft. See the [provider handoff](m1-auth-handoff.md). Citizens can recover access through an already linked provider. Lost-proof cases go to an in-person ownership check. There is no automatic transfer, staff identity reassignment or device inventory. Joined and followed issues depend on M3. Resolve recycled-number recovery, shared-device retention, receipt possession disputes and approved retention schedules before production.

## 8. Quality requirements and measurements

| Requirement | Proposed pilot gate |
|---|---|
| Accessibility | Keyboard and screen reader operation, visible focus, text alternatives, 44 px primary targets, 200% zoom, colour-independent status and list alternatives |
| Language | English, Hindi and Marathi journeys, speech review, original text fallback and readable dates. Human review of safety-critical translations. |
| Performance | On agreed pilot hardware and network, p95 first feed data within 2 seconds and case history within 2 seconds excluding OTP delivery. Measure before rollout. |
| Resilience | Filing remains available during feed, mapping, translation or notification outages. Retry keeps the same submission key. |
| Privacy | Zero protected records exposed in cross-account, direct URL, map, attachment, search, cache, translation and notification tests |
| Operations | Staff action logs, redacted failure traces, queue ageing alerts, rollback rehearsal and named escalation owner |

Baseline the preceding four weeks where available. Compare pilot weeks by locality, language and connectivity with small-cell suppression. Measure completed submissions / started submissions, formal duplicates per incident, median first response and resolution time, confirmed repairs / reported repairs, feedback coverage, disputed outcomes, repeat issues within 30 days, announcement reach, moderation delay and privacy incidents. Count distinct eligible users for reach. Distinguish missing feedback from approval.

**Pilot decision** — after four weeks, continue only if no unresolved privacy incident exists, filing completion has not fallen by more than two percentage points and duplicate formal filings per matched incident have fallen by at least 15% against a sufficient baseline. These are proposed decision thresholds, not measured results. Extend evaluation when sample sizes are insufficient. Stop affected publication immediately on a confirmed disclosure.

## 9. Phased delivery and release gates

| Phase | Work in delivery order | Exit criteria | Accountable teams |
|---|---|---|---|
| M1 · Identity | M1a phone sign-in and explicit receipt links. M1b profiles, Google linking, device controls, recovery, account-aware intake, full history and drafts. M1c locality directory and reviewed residence assertions. | AC-01–04 and AC-15. Two-account isolation, migration replay, live OTP and assisted recovery exercised. | Identity, citizen UX, pilot administrator |
| M2 · Safe discovery | Publication rules and staff preview first. Then public timelines, Home ranking, map and list, subscriptions and private inbox. | AC-05–06, BR-01–07, withdrawal and cache tests, no legacy publication by default. | Policy, data, citizen UX |
| M3 · Collective work | Extend grouping, linked filing, moderation and evidence controls before enabling participation. Then comments, feedback, disputes and officer worklists. | AC-07–11, BR-08–10, concurrent join, split and contested repair rehearsal. | Grievance operations, moderation, engineering |
| M4 · Village | Scoped publishing, corrections, meetings, schemes, community approval, analytics, reminders and optional polls. | AC-12–13, cross-ward denial, translation review, expiry and appeal rehearsal. | Local administration and moderation |
| M5 · Intelligence | Verified project imports, multilingual assistant, trend review, weekly summaries and approved external channels. | AC-14, source and permission evaluation, delivery replay and low-connectivity checks. | Data, AI, operations |

Release each phase behind an independently reversible switch. Start with fixtures, then isolated staging, staff rehearsal and a limited locality pilot. Do not expand an audience until the previous phase's privacy and operating checks pass. On failure pause the affected surface, keep formal receipt access available and preserve audit records. M1 through M4 define the first complete release.

### Decisions required before rollout

1. Pilot authority names residence reviewers, accepted proof, validity, appeals and recovery policy.
2. Policy owner approves publication categories, consent text, minimum aggregate size and retention periods.
3. Operations names moderators, response windows, emergency publishers and escalation coverage.
4. Engineering confirms OTP configuration, provider budgets, map data, storage controls and delivery channels.
5. Product owner approves baseline, sample size and pilot targets after instrumenting the existing flow.
