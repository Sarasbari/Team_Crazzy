# M2 · Community sharing pilot

The [Safe discovery](nivaranos_2_prd.md) pilot covers consent, staff preview, release, Home, Nearby, timelines, subscriptions, inbox and withdrawal. The feature defaults off. Never put a service key or reviewer ID in a public environment variable.

## Isolated rehearsal

1. Use Node 22 and the existing Chrome and Python Playwright setup. In a fresh PowerShell session run the following from the project root.

```powershell
$env:NIVARAN_QA_BUILD='true'
$env:NEXT_PUBLIC_M2_PREVIEW='true'
$env:RESOLUTION_ENABLED='false'
$env:NEXT_PUBLIC_SUPABASE_URL='http://127.0.0.1:38912'
$env:NEXT_PUBLIC_SUPABASE_ANON_KEY='isolated'
$env:SUPABASE_SERVICE_ROLE_KEY='isolated'
npm run build
python Other_Files/tests/integration/m1-browser.py
```

2. The loopback fixture provides a synthetic citizen and a separate reviewer. It configures C003 for the pilot and supplies a deterministic assignment. Only the fixture provisions these grants. No Google or SMS credentials are required.
3. Run `npm test` for route checks and `npm run test:db` for the real SQL against PGlite. Close the rehearsal shell when done.

## Staging procedure

1. Apply [publication](../../01_Source_Code/Database/supabase/migrations/202612190003_issue_publication.sql) then [discovery](../../01_Source_Code/Database/supabase/migrations/202612190004_discovery.sql) after M1 in isolation. A database administrator can explicitly allow a category in issue_policy with maximum audience local or public. Configure issue_reviewers with a separate verified account UUID, department, taluka and expiry. A residence reviewer has no publication authority by default.
2. Enable NEXT_PUBLIC_M2_PREVIEW=true at build and runtime in that environment. The initial allowlist covers C001, C003 and C007 in the six Nanded headquarters localities. Unassigned, protected, hidden, grouped, synthetic and unsupported cases are excluded. Existing receipts never publish automatically.
3. In My Cases → Community sharing, enter a saved receipt ID. Inspect the structured preview, select the audience and explicitly consent. Only the owner can submit it. The preview excludes narratives, personal data, evidence, coordinates and the formal receipt number. The local option requires current verified residence at the issue locality.
4. A separate assigned reviewer opens Staff review → Load assigned previews. Check privacy, location and audience, then release or withhold. The queue shows up to 20 outstanding items per request. If uncertain, withhold. Reviewers see only the proposed card. Source investigation remains in the authorized staff workflow.
5. The owner can preview again to see the decision or withdraw. GET /api/v1/issues?id=<issue UUID> returns the released card with a no-store header. Local reads require a bearer token. Inaccessible and missing issues both return 404. A source or policy row change invalidates the release. Withdraw and submit a new preview to obtain a fresh decision.

For rollback disable the flag and rebuild. Preserve decisions. The pilot requires approved areas, publication rules, language review, staff grants and a staging rehearsal before wider deployment.

## Discovery and privacy

1. Populate discovery_places only with approved Nanded locality centres rounded to two decimals. Synthetic fixture locations are test data. No private pins are used. PGlite lacks PostGIS. The migration uses a native GiST point index. The pilot ranks the visible district set in server memory, so the current radius calculation does not issue an indexed GIS query. Benchmark before widening the district scope.
2. Home scores available signals, uses a fixed page time and a stable ID tie-break, and reserves space for unresolved cases older than a week. The browser receives ten cards per page. Nearby accepts an explicit one-time location reading or manual locality. A reading expires after five minutes. GPS is sent only to the local application endpoint for distance filtering. The map is a zoomable north-up coordinate grid with grouped locality pins and a matching list. Unmapped areas remain available by manual selection.
3. GET /api/v1/issues exposes a minimal card. POST /api/v1/discovery supports feed, detail, subscribe, preferences, inbox and seen. The browser link uses #issue=<UUID>. The timeline starts at release and records subsequent status transitions. Other source changes require review. Regrouping invalidates publication. All reads check visibility again. The UI refreshes on focus, dialog close, navigation and once a minute. A previously rendered page may retain visible text until the next refresh.
4. Signed-in readers can follow issues, areas or categories and mute updates. An issue mute overrides area or category alerts. The private inbox derives eligible events on read and stores only read markers and preferences. Daily batches release at 08:00 India time. Quiet hours defer followed updates from 22:00 until 08:00. Current receipt status and deadline reminders remain independent. No external messages are sent.
5. Approved aggregate counts go into discovery_counts by public ID. A pilot administrator must set discovery_threshold.minimum to at least three. Without this configuration no counts appear. Most affected falls back to newest when counts are unavailable. M3 supplies participatory actions. M4 supplies village content.
