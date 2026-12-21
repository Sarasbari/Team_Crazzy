# Jan Sabha screen coverage

Open NivaranOS.html, choose a role and select **All pages**. Screen numbers follow the [registry](../src/components/showcase/screens.ts). Each column has two workspace views followed by fifteen focused views. Some use a shared form, queue or timeline with a different filter or action.

| # | Citizen | Officer | Department | Field worker | Administration |
|---|---|---|---|---|---|
| 1 | Welcome (`welcome`) | Officer home (`officerHome`) | Department home (`departmentHome`) | Field home (`workerHome`) | District home (`adminHome`) |
| 2 | Home (`home`) | Case workspace (`workspace`) | Assignment desk (`assignments`) | My work orders (`myOrders`) | District overview (`district`) |
| 3 | Set up profile (`setup`) | Officer profile (`officerProfile`) | My profile (`profile`) | My profile (`profile`) | My profile (`profile`) |
| 4 | My profile (`profile`) | Case queue (`queue`) | Incoming (`incoming`) | Today (`today`) | Case monitor (`monitor`) |
| 5 | Today (`today`) | Case details (`detail`) | Case details (`detail`) | My jobs (`jobs`) | Case history (`history`) |
| 6 | Report an issue (`report`) | Request details (`askDetails`) | Return case (`return`) | Job details (`job`) | Escalations (`escalations`) |
| 7 | Location (`location`) | Route case (`route`) | Work orders (`orders`) | Site map (`map`) | Escalate case (`escalate`) |
| 8 | Review report (`review`) | Case journey (`journey`) | Field team (`team`) | On site (`site`) | Departments (`departments`) |
| 9 | Report received (`receipt`) | Verify repair (`verify`) | Assign worker (`allocate`) | Work checklist (`checklist`) | Staff directory (`directory`) |
| 10 | My cases (`cases`) | Rework (`rework`) | Case journey (`journey`) | Site photos (`photos`) | Role access (`access`) |
| 11 | Track case (`track`) | Appeals (`appeals`) | Blocked jobs (`blocked`) | Report blocker (`block`) | Audit log (`audit`) |
| 12 | Repair review (`confirm`) | Incidents (`incidents`) | Reassign (`reassign`) | Repair notes (`notes`) | Village notices (`publish`) |
| 13 | Nearby (`nearby`) | District insights (`insights`) | Quality queue (`quality`) | Review repair (`submit`) | Performance (`performance`) |
| 14 | Public issue (`public`) | Cleanup review (`cleanup`) | Check repair (`inspect`) | Work submitted (`submitted`) | District reports (`reports`) |
| 15 | My Village (`village`) | Residence checks (`residence`) | Send back (`sendBack`) | Returned job (`returned`) | Inbox (`inbox`) |
| 16 | Ask Nivaran (`ask`) | Village desk (`notices`) | Department report (`departmentReport`) | Job history (`jobHistory`) | System health (`health`) |
| 17 | Inbox (`inbox`) | Moderation (`moderation`) | Inbox (`inbox`) | Inbox (`inbox`) | Settings (`settings`) |

## How to reproduce the checks

1. Run `node scripts/package-showcase.mjs`, then `python tests/integration/portal-pages.py`. Headless Chrome opens the offline file with the network blocked, visits each destination at 1280 and 390 pixels and checks the language attribute and document width in three languages. The gallery in `.next/jan-pages/index.html` contains English screenshots. The test also submits a sample report at each width.
2. Run `python tests/integration/showcase.py` for a sample role handoff including rework and escalation. Reloading the file clears the sample session.
3. Use the [isolated QA environment](m1-pilot.md) and set `NIVARAN_ALL_PAGES=true`. Build and run `python tests/resolution_browser.py --main` with `NIVARAN_WIDTH` set to 390 and 1280. Staff credentials are ephemeral.
4. For the citizen suite set `NEXT_PUBLIC_M2_PREVIEW`, `NEXT_PUBLIC_M3_COLLECTIVE`, `NEXT_PUBLIC_M4_VILLAGE` and `NEXT_PUBLIC_M5_INTELLIGENCE` to `true` before building and keep them set during the tests. Set `M5_GEMINI_ENABLED=false` and `PAPER_PREVIEW=true`. Rebuild and run `python tests/integration/m1-browser.py` at both widths. Google callbacks and external services are simulated.

## Boundaries

### Hosted verification

The hosted project has the workspace migration `202612180007_workspace.sql`. The migration was applied directly in a PostgreSQL transaction after checking the prerequisite functions and columns. It did not seed staff, complaints or evidence. The workspace RPC is executable by the service role. Anonymous and authenticated clients do not have direct execute permission. Row-level security is enabled on both new tables.

The local `scripts/check_resolution_supabase.py` harness uses a temporary schema in the real project. It loads only the schema-relative migrations through `202612180007_workspace.sql`, runs the app through a loopback RPC adapter and verifies that the schema is absent after rollback. The test uses synthetic identities, cases and photos. The browser runs at 390 and 1280 pixels exercise citizen reporting, officer routing, department acceptance and allocation, field evidence, quality review, verification, citizen responses, administration and rework. Each run also exercises all 30 categories and 20 departments against hosted PostgreSQL.

This verifies the database workflow without inserting test records into the live workspace. It does not validate an interactive Google login, existing staff credentials or a deployed frontend. The hosted Auth settings endpoint reports Google enabled. The hosted REST schema was checked separately with server credentials. Anonymous zero-row reads on both new tables were denied.

### Language coverage

The interface translates the 30 category and 20 department codes with `src/lib/i18n/catalog.ts`. These codes and their English labels were compared with the live catalogue. Official village content prefers reviewed body translations. Untranslated notices, free-text reports, comments, names and staff notes remain in the original language. No private content is sent to a translation provider.

The sample test checks visible Hindi and Marathi text for unexpected Latin words at both widths and checks that the role bar fits without scrolling. It permits NivaranOS, English, Google, CSV and NV. This applies to the fixed sample fixtures, not to real residents’ names, addresses, case notes or translated content returned by other services. Localized sample labels are separate from the values used to assign work and check permissions.

The file does not connect to a server. In the connected app use the citizen entry point and the protected /resolution workspace for persisted records. The role switcher opens samples. Authorised village and incident workflows can link to existing consoles. Access requires the relevant account and permissions. The screen count describes navigation coverage, not 85 independent API endpoints.

Browser checks cover workflows and viewport layout. They do not establish exact visual agreement with the concept boards, full translation of legacy controls, hardware camera or GPS behavior, hosted OAuth or production deployment.
