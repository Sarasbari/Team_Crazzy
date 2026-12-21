# NivaranOS · Sign-in handoff

The app already uses hosted Supabase Auth. Use one configuration method below. There is no need to create a project under the original developer's Google account. Keep the existing Supabase project and database.

## Google teammate

1. In [Google Auth Platform](https://console.cloud.google.com/auth/clients), choose a project you manage. Set the app name to NivaranOS, use your team's support and developer contact addresses, choose External and keep the audience in Testing. Add the intended Gmail accounts under Audience → Test users.
2. Create a **Web application** OAuth client. Set the authorised redirect URI to **https://fjtoasgaqswgcnbzeous.supabase.co/auth/v1/callback**. The Supabase callback must match exactly. Use only the standard identity scopes openid, email and profile.
3. Copy the client ID and newly issued secret directly into Supabase or the private file below. Do not reuse the previous project's disabled secret. Never send credentials in chat, screenshots, commits or a shared document.
4. Under [Supabase URL Configuration](https://supabase.com/dashboard/project/fjtoasgaqswgcnbzeous/auth/url-configuration) allow the live development redirect **http://127.0.0.1:3200/citizen/callback**. This second redirect returns to the app. Use 127.0.0.1 consistently. Add the exact HTTPS callback separately for any deployed origin.
5. After successful sign-in, an owner of the previous Google project can retire its unused credentials. No billing or publication is required for this test.

## Option A · Direct dashboard entry

Use [Supabase Providers](https://supabase.com/dashboard/project/fjtoasgaqswgcnbzeous/auth/providers). Enable Google, enter the client ID and secret, keep nonce checks on and save. Enable manual identity linking under Auth settings to support Link Google for existing phone users. No local Google credentials or management token are needed.

Phone sign-in is independent. If using the [Twilio Verify trial](https://www.twilio.com/docs/usage/trials/try-out-verify), verify a +91 recipient first. In Phone choose Twilio Verify, enter Account SID (AC), Auth Token and Verify Service SID (VA). Require phone confirmation and use six digits. Leave test OTP overrides empty. Do not upgrade or purchase a number for this pilot.

## Option B · Private environment file

Use Node 22. On a new checkout copy [.env.auth.example](../.env.auth.example) to .env.auth.local at the repository root. The latter is ignored by Git. Keep the Supabase URL and public anon key in .env.local. Check the project printed by the first command before applying.

| Field | Value |
|---|---|
| SUPABASE_ACCESS_TOKEN | Temporary Supabase personal access token belonging to the authorised project operator, never the service-role key |
| GOOGLE_OAUTH_CLIENT_ID | Web client ID ending in .apps.googleusercontent.com |
| GOOGLE_OAUTH_CLIENT_SECRET | Newly issued web client secret |
| TWILIO_ACCOUNT_SID | AC followed by 32 hexadecimal characters |
| TWILIO_AUTH_TOKEN | Twilio account auth token |
| TWILIO_VERIFY_SERVICE_SID | VA followed by 32 hexadecimal characters |

Leave an entire unused provider group blank. Keep the management token private to the operator. Do not grant project administration to someone solely to supply Google credentials.

```powershell
npm run auth:check
npm run auth:apply
npm run auth:check
```

The check is read-only. Apply patches only supplied provider groups through the [Supabase Management API](https://supabase.com/docs/reference/api/v1-update-auth-service-config). The Google group also enables manual linking. The phone group requires OTP confirmation. Neither command changes the redirect allowlist or touches complaint records. Remove temporary local secrets after securely storing them and revoke the temporary token. Do not put any of these values into NEXT_PUBLIC variables. The application never reads this file.

## Acceptance check

Run `npm run dev:live` and open [My Cases](http://127.0.0.1:3200/my-cases). Allow the Google popup. Verify the account can save a profile and reload history after signing back in. If adding a second method, use Sign-in methods and devices within five minutes of signing in, before creating a separate account with that method. Independent existing accounts are never merged by the app. For the two-user reviewer rehearsal keep the two identities separate. Follow the [pilot checklist](m1-pilot.md) for reviewer setup and the remaining live tests.

An enabled provider flag does not verify a secret, consent, SMS delivery or ownership. Complete a real login with each enabled provider before rollout.
