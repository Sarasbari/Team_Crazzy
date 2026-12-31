# M3 · Collective work

The [PRD](nivaranos_2_prd.md) acceptance scenarios AC-07–11 apply to the Nanded pilot. Start with the [M2 release and discovery controls](m2-publication.md). Apply [the collective migration](../../01_Source_Code/Database/supabase/migrations/202612190005_collective.sql) last. Enable NEXT_PUBLIC_M2_PREVIEW and NEXT_PUBLIC_M3_COLLECTIVE at build time and runtime only in the rehearsal environment. No staff grants or real messages are created by the migration.

## Rehearsal

In a fresh PowerShell session use the existing Node 22, Chrome and Python Playwright setup. Close the shell after the test to discard the temporary environment.

```powershell
$env:NIVARAN_QA_BUILD='true'
$env:NEXT_PUBLIC_M2_PREVIEW='true'
$env:NEXT_PUBLIC_M3_COLLECTIVE='true'
$env:RESOLUTION_ENABLED='false'
$env:NEXT_PUBLIC_SUPABASE_URL='http://127.0.0.1:38912'
$env:NEXT_PUBLIC_SUPABASE_ANON_KEY='isolated'
$env:SUPABASE_SERVICE_ROLE_KEY='isolated'
npm run build
python Other_Files/tests/integration/m1-browser.py
node --import tsx --test Other_Files/tests/collective.test.ts Other_Files/tests/integration/collective.test.ts
```

## Citizen journey

1. Open a released issue in Home or Nearby. Follow, affected and observed are independent. Toggle a response to retract it. Only report what you personally know. Totals below the configured M2 threshold are hidden.
2. To receive a formal receipt, file a separate complaint and save it in My Cases. Return to the issue and choose Link a formal complaint. Matching uses category, department, locality and time, with embedding similarity when available. Filing remains available when no match exists. A link requires officer approval.
3. Add an update or flag a concern privately. Dictation uses the existing speech provider and produces editable text. Public comments and photos await review. A flag never determines the truth of an issue. Approved translations appear alongside the original.
4. Check Inbox → My participation. Withdraw contributions or appeal a denial. A different reviewer must handle the appeal.
5. After resolution or closure, affected residents can confirm the repair or report remaining damage. A review outcome is a recommendation. Any formal reopening must use the existing authorised workflow.

## Staff and privacy

The database administrator grants a verified account one or more explicit roles through collective_staff. Each grant specifies actor UUID, locality, department, duty and expiry. An M2 reviewer has no implicit M3 rights. Moderators handle comments, citizen photos and private reports. Officers handle receipt links, splits, repair feedback and official progress or work evidence. Workers can submit before and after photos. No one can approve their own submission.

Open Inbox → Review worklist. Check the original, attachments and any translation for personal information, people, licence plates or unsafe claims. Withhold uncertain content. Record a reason for each decision. A stale version requires refreshing. Use the original private workflow to handle individual case exceptions. Public grouping uses the released issue ID and separate reviewed links. It never rewrites the legacy incident graph, receipt, SLA, history, appeals or formal status.

Only JPEG and PNG uploads up to 2 MiB and 12 megapixels are accepted. The application decodes and re-encodes a single image without original metadata. The private database stores at most 512 KiB per image. The media endpoint checks current visibility and approval on each read. Do not widen the pilot without a retention schedule, capacity tests, human moderation coverage and production abuse controls.

## Operating limits

- The local browser rehearsal uses synthetic accounts, deterministic classification and a loopback database. The database tests issue concurrent client requests to one PGlite engine. Rehearse multi-connection contention on staging before deployment.
- The first pilot shows 50 approved posts, 50 recent participation records and up to 50 assigned reviews, prioritising undecided reviews. Limit the pilot to a staffed queue of this size until pagination is added.
- Common progress and split notices appear in My participation on the next read. No external alerts are sent. All translations are supplied by a reviewer. Live speech recognition and visual moderation require separate field checks.
- Text screening catches common contact details and formal IDs. It cannot recognise every private detail or detect faces in photos. A human must inspect every release. Denied content is kept private for review and appeals.

For rollback disable NEXT_PUBLIC_M3_COLLECTIVE and rebuild. Preserve moderation history and private evidence according to the approved retention policy.
