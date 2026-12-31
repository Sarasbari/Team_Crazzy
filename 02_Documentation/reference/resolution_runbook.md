---
type: guide
status: live
description: How to run the isolated five-role pilot, verify individual outcomes and prepare a controlled rollout.
---

# Run a grievance from intake to closure

## Paper City in five tabs

Run `npm run dev` from the repository root. Keep its terminal open. All five tabs share one local training database and Next development server. When any default port is occupied, use the printed addresses on 3100–3104. Set `$env:PAPER_NO_OPEN="1"` before launching to print the URLs without opening browser windows. The separate `npm run demo:all` command builds a standalone rehearsal on the default ports.

Use `npm run dev:live` for the signed-in app at [127.0.0.1:3200](http://127.0.0.1:3200/). Include that origin's citizen callback in the OAuth redirect allowlist when testing real sign-in. The real feed uses approved village publications. Only the local training feed includes CSV status summaries and the fictional collector. In development, the citizen tab offers News, Announcements, Nearby and My Cases. Use My Village for the full community board.

| Portal | Start independently | Address | Initial scope |
|---|---|---|---|
| Citizen | `npm run dev:citizen` | [Citizen](http://127.0.0.1:3000/) | 12 non-protected reports in [My Cases](http://127.0.0.1:3000/my-cases) |
| Officer | `npm run dev:officer` | [Mira](http://127.0.0.1:3001/) | 800 district cases |
| Department | `npm run dev:department` | [Lead D002](http://127.0.0.1:3002/) | 79 Water Supply cases |
| Field worker | `npm run dev:worker` | [Crew D002](http://127.0.0.1:3003/) | 10 assigned jobs |
| Administrator | `npm run dev:admin` | [Dev](http://127.0.0.1:3004/) | 800 district records and aggregate outcomes |

The first development command owns the shared in-memory database and coordinator on port 3497. Later development commands join that process. The standalone coordinator uses 3496. When both run, `demo:reset` targets development first. Use the exact 127.0.0.1 addresses. Do not expose these automatic logins on a public interface. Use fictional reports and images only.

1. Start a C003 pipeline report with site evidence and consent. Copy its receipt number. My Cases lists the new non-protected report automatically. Keep the private code separately for protected reports.
2. In the officer tab search for the receipt, review evidence and assign it to D002. In the department tab accept and allocate to Crew D002.
3. In the worker tab start the job, attach before and after photos and submit. The lead approves quality. Mira reviews each photo, releases safe evidence and verifies the repair.
4. In My Cases open the report, select **View progress**, review the photographs, acknowledge and confirm or dispute. Check district totals in the admin tab. Focus or refresh each tab when changing roles.
5. Run `npm run demo:reset` in a second terminal to discard training changes, then refresh the tabs. Ctrl+C in the original terminal ends the session. `npm run demo:seed` validates the seed when stopped and leaves an active session intact.

The source files are `Database/data/department_directory.csv`, `Database/data/grievance_category_master.csv` and `Database/data/mock_grievance_history.csv`. The loader preserves 800 historical IDs, dates and statuses. Resident links, work orders, stage assignments and a CIDCO training notice are derived for this demonstration. No resident or staff authentication from the main database is used. Import history does not include repair photos. Demonstrate evidence with a fresh report. Pilot publication rules still exclude synthetic history from the public feed. Google and phone sign-in remain in the main application. Training signs in automatically. Local training uses text intake and local routing suggestions by default. To enable external services for fictional data, set PAPER_PROVIDERS=1 and supply SARVAM_API_KEY for speech or GEMINI_API_KEY for classification in the launcher environment before starting the coordinator. Provider requests may incur charges. The QA launcher disables both.

The staff identity menu stays within the current role. Try Lead D003 and Crew D003 together. For policy changes, propose as Dev and approve as Asha. See the [Phase 6 audit](phase6_portal_audit.md) for verification steps.

For automated verification start a fresh demo and run `npm run test:portals:smoke`; it is read-only and checks all five role portals, injected training sessions, persona scoping and gateway boundaries. `npm run test:portals` covers seeded scopes and role operation boundaries offline, and `PROFILE=smoke npm run loadtest` verifies the k6 portal load script. See [Other_Files/tests/portals/README.md](../../01_Source_Code/Other_Files/tests/portals/README.md). `npm run test:db` also runs the portal contract tests.

## Main application on Supabase

Run `npm run dev` from the repository root when port 3000 is stopped. Keep all five roles on [localhost:3000](http://localhost:3000/). Use separate browser profiles or sign out before changing staff accounts. Training credentials from port 3477 do not work here.

1. **Citizen** — Choose **Type report**, select **C003 · Pipeline leakage** or leave the automatic suggestion on, describe the leak and check the location. Attach a photo and consent to sharing. Review the draft and press **Confirm & Finalize**. Wait for the delivery message. Keep the GRV number and private code. A saved draft alone is insufficient. Select the locality for C007.
2. **Officer** — Open [Officer or Staff](http://localhost:3000/resolution) and sign in as `mira` with a username and password (see [Staff sign-in](#staff-sign-in)). Search **All** by GRV number and refresh. Check citizen evidence. Assign C003 to D002 if it needs review. Existing automatic assignments appear under their assigned stage.
3. **Department** — Sign in as `lead-d002` and accept the case. Check the location and allocate the job to Crew D002. Use the department code shown on the report for other categories.
4. **Worker** — Sign in as `crew-d002`. Start the task, inspect the pin and photo, perform the repair and submit evidence. Return to the lead for quality approval, then Mira for verification. The citizen opens **View progress**, acknowledges the response and confirms or disputes it. Returning citizens can look up the GRV number, enter their private code and open progress.
5. **Administrator** — Sign in as `dev` and open **Outcomes**. Review verified work, outstanding reports, disputes and overdue follow-ups.

### Staff sign-in

Every staff desk asks for a username and password, including under `npm run dev:live`. On ports 3201–3204 a desk accepts only its own role. A session lasts 8 hours. Five wrong passwords lock the account for 15 minutes.

- **Deployed site:** each desk also has its own page (`/resolution/officer`, `/department`, `/worker`, `/admin`) and its own session, so one browser can stay signed in to all four. Set `STAFF_SWITCHER=true` to link them from the citizen page. Serve the site over HTTPS: browsers drop the session cookie on plain HTTP.
- **First passwords:** after applying `202612310009_staff_password_login.sql`, run `npm run staff:passwords` in the folder that holds `.env.resolution.local`. For each person listed there who has no password, it sets a username (`mira`, `dev`, `lead-d002`, `crew-d002`) and a random password, and saves them to `.env.staff-logins.local`. Keep that file private.
- **A new password for an admin or a cleared account:** the admin screen cannot reset admins, cleared officers such as Mira, or the lead and crew of the protected departments (D004, D005, D016–D018). Run `npm run staff:passwords -- mira`.
- **Everyone else:** the administrator uses **Administration → Staff accounts** to add a person or reset a password, and **Revoke** to switch an account off. Anyone signed in can use **My profile → Change password**.
- **Several departments:** after applying `202612310014_multi_department.sql`, choose a department head under **Staff accounts**, tick their departments and **Save departments**. The head signs in once and changes department from the header. The account needs a username first, and keeps one password and one expiry date. **Revoke** works on one department at a time, so to switch such a person off, revoke every row with their name.
- **Access keys** in `.env.resolution.local` work only against the database they were made for. The screen no longer asks for them; `./scripts/resolution-staff.ps1 -Verify` still checks four of them. Accounts expire on the date set when they were made.

The main application writes to the configured Supabase database. Use only authorized reports. The 30-category regression runs against a transaction-scoped schema on the same PostgreSQL server. Set `NIVARAN_QA_BUILD=main`, build with Webpack and run `python Other_Files/scripts/check_resolution_supabase.py` for the browser journey plus database matrix. Set `NIVARAN_HTTP_MATRIX=1` for the 30-category Next HTTP run. Both use a temporary loopback RPC adapter on a disposable server and roll back their test data.

## Isolated training

**Use one server for the whole demonstration.** Start `npm run demo:resolution` and open [Citizen](http://127.0.0.1:3477/) for submission. Open [the training desk](http://127.0.0.1:3477/resolution) in a second tab to reach Mira. Enter the eight-digit presenter code shown in the launcher window once. Use **Switch demo role** for subsequent handoffs. Use Refresh in the inbox after each handoff. The desk also reloads on focus and at 30-second intervals when idle. The original portal on port 3000 uses its configured database. Its real receipts never appear in the disposable training database, even if the two issue similar GRV numbers.

For a leaking pipe select **C003 · Pipeline leakage**. Take or choose a synthetic JPEG, PNG or WebP image up to 12 MB. Check the photo GPS suggestion or request current location only when standing at the incident site. Drag a pin or enter coordinates if necessary. Loading online tiles sends the displayed area to OpenStreetMap. Directions opens Google Maps with the chosen destination. Check the consent box and save. Mira → Approve & assign → D002 → Lead D002 → Accept case → Allocate task → Crew D002. Use **View citizen evidence** to inspect the site and optionally open the coordinates in Google Maps. The supplied context helps locate the problem and still needs field verification. Return to the lead for quality review, Mira for verification, then the original receipt for confirmation or dispute.

Apply [citizen site evidence](../../01_Source_Code/Database/supabase/migrations/202612180005_citizen_site.sql) and [category confirmation](../../01_Source_Code/Database/supabase/migrations/202612180006_resolution_finalize.sql) after the evidence controls, followed by [workspace](../../01_Source_Code/Database/supabase/migrations/202612180007_workspace.sql). New reports enroll on confirmation. The dedicated intake photo record is separate from work completion photos. It requires its own approved retention period before production use. No public receipt, admin report or training account can retrieve a live site attachment. Protected cases omit site attachments.

From the repository root, run `npm run build` once and `npm run demo:resolution` each time you want a fresh database. Use [the training desk](http://127.0.0.1:3477/resolution). The launcher binds to loopback, generates temporary identities and routes requests to disposable PGlite. It reads the existing category and department directories. Stopping it discards reports and evidence. The launcher also understands an isolated Webpack build made with NIVARAN_QA_BUILD=true.

Use separate browser profiles for simultaneous sessions. Tabs in a single profile share a staff cookie. For one browser, sign out between staff roles. Save the GRV number **and** private credential before leaving the citizen view. Never include credentials in a recording.

| Role | How to run C007 | Check before handing off |
| --- | --- | --- |
| Citizen | Citizen → enter a fictional problem such as “Um, garbage behind the hall near Vazirabad.” → Review dictation → Save report → View progress. | The training form uses a selected category and synthetic locality. Real voice capture stays on the original Citizen screen. |
| Grievance officer | Staff → Enter presenter code → Mira → Needs review → select report → assign to D003 → Confirm. After quality review, Refresh → Verification → Verify resolution and write a safe public summary. | Ask for details when necessary. Request rework if the proof is inadequate. An officer cannot verify their own field or supervisory work. |
| Department officer | Staff → Lead D003 → Accept case → Allocate task → Crew D003 → Rear plot → Separate job. Later use Quality review → Send for verification or Return to worker with a reason. | D001–D020 use the same layout with separate server scopes. A department may return a misrouted assignment. |
| Field worker | Staff → Crew D003 → My tasks → Start work → optionally attach before and after photographs for review → Submit proof with a reference. | A blocker requires a reason. Work remains open until supervisor and officer review. Use imaginary data and images without identifiers. |
| Administrator | Staff → Dev → Exceptions → select case → Escalate. Administration contains staff access, response policy and audit. Asha can approve a proposed policy change. | Administrators cannot verify work. Revocation ends existing sessions. The audit screen displays the latest 100 events. |

Return to Citizen → View progress → Acknowledge update. Choose **Yes, it's fixed** to close, **Still unresolved** to dispute, or **Request review** after closure. In the officer inbox a dispute can lead to reinspection and rework. An explicit acknowledgment starts the response clock. The default is 72 hours. A human reviewer must record a reason for administrative closure. Protected, disputed and escalated cases are excluded. No timer counts silence as confirmation.

## Four reports and three work orders

Create separate receipts for A and B before verifying either. Allocate A to Rear plot and attach B using the same site, worker and **Same site and active crew**. Give C a different entrance. Finish the shared work once and verify A and B separately. Create D after verification and select **Returned after verified cleanup** at Rear plot. A late observation cannot establish recurrence. A dispute flags affected proof, including dependent orders, for review. Signed outcomes remain separate.

For the timed inspection queue, sign in as Inspector → Stage → My inspections. The first independent officer available at verification receives the 48-hour and seven-day tasks. Record a reference and result when due. The database test moves deadlines in isolation.

## Before a real pilot

1. Back up staging. Apply earlier migrations in order, then [enrollment](../../01_Source_Code/Database/supabase/migrations/202612180002_resolution.sql), [operations](../../01_Source_Code/Database/supabase/migrations/202612180003_operations.sql) and [evidence controls](../../01_Source_Code/Database/supabase/migrations/202612180004_evidence.sql). Next apply migrations 005, 006 and 007 in order before deploying the new app. The operations migration makes the original function private and adds the checked entry point. Never replay enrollment alone over operations. Check grants, receipt access and old-route rejection on a test report. Leave RESOLUTION_ENABLED off during preparation.
2. Provision resolution_members using a trusted database administrator. Use a unique immutable staff identifier for person across memberships, never a shared display name. Set district to Nanded. Set department only for worker and department roles. Grant clearance only after approval. Store a SHA-256 hex digest of a randomly generated 32-byte secret as credential and provide the membership UUID and original secret privately. Assign separate people to each review step and a second officer for inspections. Do not deploy training settings.
3. Enable RESOLUTION_ENABLED=true on an HTTPS staging instance. Confirm the ordinary Citizen draft and verify delivery in /resolution. Previously filed cases remain separate until the owner enrolls an eligible receipt. Membership sessions last eight hours. Protect the database service key.
4. Schedule `select resolution_tick('Nanded')` under a trusted service account for timely reminders and escalation. Inbox and receipt reads also run this check. The 24-hour reminder is in-app only. Unaccepted work escalates after 24 hours and blocked work at the next check. Agree on contact handling, escalation ownership, redaction, evidence retention and assisted access before accepting real data.
5. To pause, stop new enrollment and preserve open work, proof and audit records. Disabling the feature hides the desk and stops API writes. The guard still blocks legacy edits to enrolled records. Restore the compatible application to finish them or reconcile them in an approved migration. Never drop the guard to clear a backlog.

## Verification and boundaries

Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:db` and `python -I Other_Files/map/_tools/links.py .`. With Python Playwright and Chromium installed, run `python Other_Files/scripts/check_resolution_browser.py` and `python Other_Files/scripts/check_cleanup_browser.py` against the standalone build. Screenshots are local under test-results. Use synthetic inputs only.

For Supabase PostgreSQL, set DATABASE_URL in the local environment file and install Python asyncpg, aiohttp, Playwright and Chromium. Build the standalone app, then run `python Other_Files/scripts/check_resolution_supabase.py`. If using the isolated build set NIVARAN_QA_BUILD=true for both commands. The test requires the postgres role, vector in public and pgcrypto in extensions. It uses a random schema inside a rollback-only transaction. A loopback adapter forwards the Next server's requests to the SQL function as service_role. It does not test deployed PostgREST, real credentials, multiple concurrent database connections or provider delivery. The training clock stays at transaction start. The script checks that the schema is absent after rollback.

## Parallel work and outcomes

1. On Lead D003's allocated case, choose **Add subtask**, enter a short non-identifying instruction, assign Relief D003 and confirm. Each task has an independent revision. The main work order can continue while the relief worker is busy.
2. Sign in as Relief D003 → **Parallel tasks**. Start, block or submit a reference and optionally record minutes. The department can reassign unfinished work or return a submission for correction. A reassigned worker loses access. Approve every subtask before sending the main proof for verification.
3. Sign in as Dev → **Outcomes**. Choose dates in IST, department and category. The cohort uses original submission time. Each selected job counts once. The report-level SLA uses first verification and the response rate uses elapsed acknowledgment windows. Pending checks stay in the due denominator. Staff minutes reflect the latest recorded entries, without inferring missing values. Live and isolated training use different source filters.
4. In **Administration → Staff access → Staff accounts** add a standard account or reset its password. A reset ends that person's sessions. Privileged identities and multi-role grants require separate provisioning. A department head's departments are set on the same screen. **Audit → Export masked audit** requires a reason and date range. The export omits actors, reports, notes, evidence and credentials.

## Evidence and site policy

Private photos expire from the viewer after one minute. The database retains them by default. A database administrator can configure resolution_evidence_policy only after obtaining the district's approved reference and retention period. The owner-only function `resolution_expire_evidence()` previews the number eligible. Applying deletion requires the explicit true argument and a separate authorized maintenance action. No deletion is scheduled. Holds, disputed orders, incomplete inspections, active successor reviews and open linked reports preserve proof. The erasure log retains proof and order IDs, checksums, authorization reference and time.

For approved sites, load resolution_sites with district, department, lowercase locality and entrance separated by “ / ”, reference and approving administrator. Then enable require_registered_site for that district. Unknown locations will be rejected on new orders. No municipal locations are inferred from the synthetic fixture.

Partner dispatch, external messaging, identity-provider integration and assisted recovery remain outside the tested path. Human privacy review is required. Provider spend, time saved, exact duplicates and confirmed incorrect links require validated source data. Complete the release matrix before rollout, including independent PostgreSQL connections, recovery, physical devices, accessibility, spoken-language accuracy and partner sign-off.

## Five-role presentation

The [role guide](resolution_role_guide.md) walks through a new report. The Windows launcher also prepares two nearby leaks, a crew assignment, a confirmed repair and a linked recurrence. Keep the citizen receipt open in a separate tab. The location label is a simulated routing area. Coordinates come from the citizen.

The priority inbox ranks exceptions, escalations, overdue work, deadlines within 24 hours and the next due dates. It covers the five highest ranked cases across the authorized queue. The suggested worker has the fewest active jobs and unfinished subtasks among eligible staff. Confirm availability with the team. Repeat rate counts reports explicitly linked to earlier closures. The bottleneck column shows the most frequent open stage.

## Offline use

Open the citizen form or assigned task while connected. In **Offline draft** choose an 8–16 digit PIN and save. Each form has one encrypted slot. Worker slots are separated by membership, report, job and action. IndexedDB holds encrypted text and images with a random salt and IV. A new PIN cannot unlock an existing slot. Browser storage eviction or clearing local data can remove drafts.

Reconnect and unlock the same form, review, consent where applicable and submit explicitly. Delete the local draft once it is no longer needed. The application does not cache authenticated pages, provide a cold offline start or send drafts automatically. Map tiles are optional and are never prefetched for offline use.

## Isolated end-to-end checks

From PowerShell with the project dependencies installed, Chrome, Python Playwright and Pillow available, run the following sequentially. The browser tests launch their own loopback server on port 3498 with fresh PGlite and disposable credentials. The main test selects a category manually and omits external AI and speech calls.

```powershell
$env:NIVARAN_QA_BUILD='true'
npm run build
python Other_Files/tests/resolution_browser.py --main
python Other_Files/tests/resolution_browser.py
```

Both runs exercise an unavailable tile service, synthetic GPS and PNG files, offline save and unlock, staff handoffs, review, confirmation, appeal, rework and sign-out.
