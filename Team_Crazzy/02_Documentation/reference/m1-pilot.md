# Citizen accounts · Nanded pilot

For the Google and Twilio credential handoff, start with [Sign-in setup](m1-auth-handoff.md). Provider activation is separate from the database migrations.

## What works locally

Open My Cases from the citizen welcome screen. Sign in with a ten-digit Indian phone number and SMS code or Google. The Google popup sends an authorization code back to its original window. The client verifies origin and popup identity, then exchanges the code using the original in-memory PKCE verifier. No account token is stored in local storage. Closing the panel keeps the session available to the filing flow. Sign out on shared devices. Reloading the page requires sign-in again.

Choose a display name, taluka and locality. The pilot uses the existing Nanded directory. The saved home does not populate a complaint site or prove residence. Select Request verification after consenting to share the saved name and home. Present the request reference and proof in person. No document upload or government ID number is requested.

A separate reviewer signs in through My Cases and opens Residence reviews. The queue shows up to 100 pending or verified requests in the reviewer's active talukas. Compare the reference and name and check original proof before approving. Record a short citizen-visible reason without document numbers. Rejection and revocation allow a new request. Verification expires after 365 days. Changing name or home withdraws a current assertion. These defaults require local approval before rollout.

Signed-in filing offers automatic saving by default at final confirmation. Uncheck it to leave a receipt separate. The database rechecks eligibility and proof. Protected and unanalysed cases are excluded. If saving fails, keep the receipt and retry from My Cases. Account history conveys status only. It does not replace the private receipt code.

## Account and recovery checks

- Link a second sign-in method from My Cases within five minutes of signing in. Phone changes require an SMS challenge. Google linking requires the hosted manual linking setting. A different account ID fails the linking check. To recover access use the other linked method. Use Sign out other devices if a handset is lost. Previously issued access tokens can remain valid until expiry.
- For unlinked cases use the receipt ID and private code. If proof is unavailable, refer the citizen to the local office for independent verification. Staff should not ask for an OTP or change ownership based on an ID, name or address alone. Account reassignment requires an approved procedure outside this pilot.
- Search by all or part of a receipt number. Active, resolved and overdue filters apply before pagination. Downloaded text acknowledgements contain only case ID, filing date, status, department ID and due date when available. Track returns to the existing receipt flow. Private actions still require the original code.
- The existing encrypted device draft is available from My Cases or the reporting page. An account and guest have separate slots. A saved draft stays on the device until deleted. Save and unlock work in an already loaded page offline. Reopening after a reload requires connectivity and another sign-in. Review before submitting. Never store a draft PIN in the account.

## Staging checklist

1. In an isolated Supabase project apply migrations through [account links](../../01_Source_Code/Database/supabase/migrations/202612190001_citizen_cases.sql) and [profiles](../../01_Source_Code/Database/supabase/migrations/202612190002_citizen_profiles.sql) in order. Configure the existing server and public Supabase variables. Never expose the service key.
2. Enable [phone login](https://supabase.com/docs/guides/auth/phone-login) with SMS abuse controls. Configure [Google in Supabase](https://supabase.com/docs/guides/auth/social-login/auth-google), register the Supabase callback with Google and allow the exact application URL ending in /citizen/callback in Supabase. Allow popups for the app. Test both identities independently. Do not assume existing phone and Google accounts share history.
3. An authorised database administrator grants a reviewed staff UUID one taluka and a bounded validity period. Example parameterised SQL follows. Never give browser roles write access to this table.

```sql
insert into public.residence_reviewers(reviewer,taluka,valid_until)
values ($1::uuid, $2::text, $3::timestamptz);
```

4. Exercise a real SMS, cancelled Google consent, successful Google return, reviewer approval, rejection, expiry, transfer to another home, guest reporting and a sign-out on a shared handset. Verify an ordinary user cannot access any queue or reviewer action.
5. Before production, approve identity recovery, independent appeals, retention and review procedures. Configure distributed rate limits, redact authorisation and receipt headers, and verify provider logs. For rollback disable entry points and block the two citizen routes while preserving private links and receipt access.

## Local browser regression

Use the repository dependencies plus Python Playwright and installed Chrome. Build from PowerShell in a fresh shell. The QA output is separate. Next may add QA type paths to tsconfig.json.

```powershell
$env:NIVARAN_QA_BUILD='true'
$env:RESOLUTION_ENABLED='false'
$env:NEXT_PUBLIC_SUPABASE_URL='http://127.0.0.1:38912'
$env:NEXT_PUBLIC_SUPABASE_ANON_KEY='isolated'
$env:SUPABASE_SERVICE_ROLE_KEY='isolated'
npm run build
python Other_Files/tests/integration/m1-browser.py
```

The test starts loopback servers on ports 38912 and 38913. The fixture provides synthetic Google and SMS identities, validates the PKCE exchange and simulates AI classification. Next route handlers, client SDK, receipt creation, PostgreSQL functions and migrations execute locally. No hosted identity, real SMS, managed resolution provider or physical proof check is exercised. Use npm run test:db for permission and lifecycle checks.
