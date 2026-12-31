# M4 · My Village

[Village acceptance criteria](nivaranos_2_prd.md) cover AC-12 and AC-13. The pilot adds a locality board, moderation and advisory voting. It uses the existing citizen account, current residence assertion, locality directory and public M2 case projections.

## Local rehearsal

In a fresh PowerShell window use the existing Node 22, Python Playwright and Chrome setup. Run from the repository root. The browser test uses two synthetic accounts and guest sessions. It starts a private PGlite fixture and a separately built Next app on loopback. Close the shell to clear these temporary settings.

```powershell
$env:NIVARAN_QA_BUILD='true'
$env:NEXT_PUBLIC_M2_PREVIEW='true'
$env:NEXT_PUBLIC_M3_COLLECTIVE='true'
$env:NEXT_PUBLIC_M4_VILLAGE='true'
$env:RESOLUTION_ENABLED='false'
$env:NEXT_PUBLIC_SUPABASE_URL='http://127.0.0.1:38912'
$env:NEXT_PUBLIC_SUPABASE_ANON_KEY='isolated'
$env:SUPABASE_SERVICE_ROLE_KEY='isolated'
npm run build
python -B Other_Files/tests/integration/m1-browser.py
node --import tsx --test Other_Files/tests/village.test.ts Other_Files/tests/integration/village.test.ts
```

## Staff setup

1. In staging apply migrations in filename order through [village](../../01_Source_Code/Database/supabase/migrations/202612190006_village.sql). The migration creates no grants. Enable NEXT_PUBLIC_M4_VILLAGE at build time and runtime. Enable M2 for the private inbox.
2. A database administrator assigns a verified account UUID, taluka, locality, issuing office and expiry in village_grants. Assign publish and moderate separately. Other roles confer no village rights. Keep different reviewers available for appeals.
3. A publisher chooses the assigned area in My Village, previews an announcement, saves a draft and explicitly publishes it. Future publication starts automatically at the selected time. Corrections require a description. A public poll must be cancelled and replaced if its options change.
4. A resident submits a Community post. A different moderator checks the text, dates and safety in Submissions and review. Returned and edited posts await fresh review. Rejection allows appeal to another moderator. Use the practice accounts only for synthetic content.
5. To roll back, disable NEXT_PUBLIC_M4_VILLAGE and rebuild. Retain the history and ballots according to the approved retention policy.

## Data and delivery

- Times are in India Standard Time. An event must fall inside its publication window. Residents can save an official item or opt into an hour-ahead reminder. The private inbox computes current reminders, corrections and withdrawals on read. No SMS, push or email is sent.
- The board counts public issues first published in the current local month. Active excludes resolved and closed issues. Overdue is a subset of active. Only public projections are used, even for a verified viewer.
- Only a currently verified resident of the exact locality can vote during an open poll. One ballot per account is enforced by a database key. Staff have no override. Voting is advisory. The API returns no voter identities. Closed results require the M2 disclosure threshold and hide small option counts.
- Publishers provide original text, reviewed translations, HTTPS attachment links and project references. A budget needs a source. A project photo link needs a date. Related reports open an editable intake with the project reference. Citizens must review and submit it themselves.
- This pilot displays up to 100 board items, 100 work items and 100 saved updates per request. Check pagination, link safety, language quality, on-device speech availability and multi-connection voting under staging load before expanding access. Speech uses the browser's installed voices.
