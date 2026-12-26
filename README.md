# SignSpeakPK

SignSpeakPK is a Pakistani Sign Language communication project for Shifa Tameer-e-Millat University. The browser app uses React and Vite. A FastAPI service provides accounts, sessions, preferences, consent, history, feedback, vocabulary, administrative actions, and model-independent translation workflows.

## Local development

Use Node.js 22 LTS or newer, Python 3.11, and MongoDB 7.x. Run MongoDB as a replica set, including for a single-node development setup. Administration, password recovery, finalized phrases, and eligible text-to-sign history use transactions.

From PowerShell in the project directory:

```powershell
npm ci
python -m venv .venv
.venv/Scripts/python -m pip install -r backend/requirements.lock
Copy-Item .env.example .env.local
```

In `.env.local`, set `SSP_MONGO_URI` to the running replica set and choose a development database name. Use the same hostname when visiting the app and setting `SSP_ORIGIN`. Run the services in separate terminals:

```powershell
.venv/Scripts/python -m uvicorn backend.app:create_app --factory --env-file .env.local --no-proxy-headers --no-access-log
npm run dev
```

Open [the local app](http://localhost:5173). Vite proxies `/api` to port 8000. Local API documentation is at [the API docs](http://localhost:8000/api/docs).

Register a password account, then provision the first administrator from a trusted terminal with the account's current password:

```powershell
.venv/Scripts/python -m dotenv -f .env.local run -- .venv/Scripts/python -m backend.admin
```

Open **Administration → Accounts** for database-backed counts, account search, session controls and audit history. Sensitive actions require confirmation and the administrator's current password.

Administrators use MFA, with a 10-minute idle limit and a two-hour absolute limit by default. A regular account needs an active password, completed profile and enrolled authenticator before promotion. Suspension and deactivation can be lifted separately. To erase an account, deactivate it, then use **Permanently delete** and type the registered email. Deletion removes account-owned records in MongoDB and retains opaque IDs in administrative audit records. Apply your separate retention policy to backups and external copies.

Configure `SSP_SMTP_HOST`, `SSP_SMTP_PORT` and `SSP_SMTP_FROM` in server-only `.env.local` for email registration, reset and security notices. Set `SSP_SMTP_USERNAME` and `SSP_SMTP_PASSWORD` together if the relay requires authentication. The sender uses implicit TLS, with port 465 by default. New password accounts activate after the user opens a 30-minute verification link and enters the password chosen at signup. Registration cannot activate an account during a mail outage. Existing account sign-in and Google OAuth remain available. Development browser mocks support their existing accounts without accepting email registration.

New passwords must be 15–128 characters. Password creation, change and reset require server access to `https://api.pwnedpasswords.com/range/`. The service receives a padded range request containing a five-character hash prefix. Creation and password updates pause if the safety check is unavailable. After verifying a recovery request, an administrator can send a reset link to the account address. A successful reset consumes the 30-minute link, revokes all account sessions and retains any Google account link. Google-only users recover through Google. Account-change notices are delivered in the background. Delivery failures are logged without recipient addresses or secret values.

Open **Profile → Sign-in activity** to review the last 20 successful sign-ins, sign out a listed device, or sign out everywhere. The device list shows up to 50 active sessions and uses coarse browser names. Older sessions may show an unknown browser. Sign out everywhere includes the current browser.

## Two-factor authentication and administrator rollout

Provision `SSP_MFA_ENCRYPTION_KEYS` in the backend secret store before enabling the new version. Use a Fernet key shared by all API instances and backed up separately from MongoDB. For rotation, deploy a comma-separated key list with the new key first. Retain older keys while any enrolled authenticator still uses them. Configure the same key for the trusted operator CLI.

Before restarting the API, stage the updated code and issue a 30-minute enrollment grant for each existing administrator who needs migration. Use the target environment's configured database and the administrator's registered email on a trusted terminal. For local development with a server-only `.env.local`, run:

```powershell
.venv/Scripts/python -m dotenv -f .env.local run -- .venv/Scripts/python -m backend.mfa admin@example.org
```

Deliver each grant privately to its intended administrator after verifying their identity. The terminal displays the grant once. After restart, have the administrator sign out of any old browser session, sign in again, enter the grant, enroll their authenticator and save the eight recovery codes. Confirm admin access with an enrolled account before relying on admin-only operations. A candidate for promotion can enroll from Profile before their role changes. Existing administrator sessions without 2FA cannot access admin APIs. User-initiated password changes and administrator-issued resets preserve the enrolled authenticator.

Run `python -m backend.mfa --check-readiness` with the staged key configuration after enrollment and before retiring any key version. The read-only check reports counts of active admins by enrollment and secret readability. Exit code 1 means there are no readable factors, enrollment is outstanding, a stored factor is unreadable, or the key configuration is invalid. Verify a staging administrator can complete an authenticator sign-in and use a single-use recovery code before rollout.

Regular users can enable, replace or disable 2FA in **Profile → Two-factor authentication**. Replacement and disabling require reauthentication. Google-only users sign in again with Google before making changes. Recovery codes are one-use alternatives to authenticator codes. If an administrator loses the authenticator and all codes, a trusted operator can issue a new grant after verifying their identity. The grant also requires a fresh primary sign-in and confirmation with the replacement authenticator. Keep server system clocks synchronized for TOTP.

## Providers and translation

- For development simulations, set `SSP_DEV_SIMULATION=true` and restart the API. Manual labels require a signed-in account and are marked **DEV**. Production disables simulation regardless of this flag. Camera preview is available while the M1 model is unavailable.
- For Google sign-in, use a Google OIDC web client. Register `<SSP_ORIGIN>/api/auth/google/callback` and configure both server-side Google variables. A new user chooses a communication profile. An existing password account can link Google from Profile after re-entering its password.
- For Groq, set `SSP_LLM_PROVIDER=groq` and `SSP_GROQ_API_KEY` in `.env.local`. The default Groq model is `openai/gpt-oss-120b`, with an optional `SSP_GROQ_MODEL` override. To use OpenAI, set `SSP_LLM_PROVIDER=openai`, `SSP_OPENAI_API_KEY`, and `SSP_OPENAI_MODEL` for a model supporting Responses API Structured Outputs. Set the Azure Speech key and region to enable cloud speech. Speech output also requires the account preference and its own provider consent. Provider approval and live verification are tracked in the implementation ledger.
- Text and edited voice transcripts use the same matching endpoint. The current vocabulary release contains zero reviewed PSL clips. Unsupported words remain readable, and the optional developer rig test is marked as technical motion. See [avatar provenance and release requirements](docs/IMPLEMENTATION_DECISIONS.md).

## Verification

```powershell
npm test
npm run build
npm audit
.venv/Scripts/python -m pytest backend/tests -q

# Run the full API suite against a local test replica set.
$env:SSP_TEST_MONGO_URI = 'mongodb://127.0.0.1:27017/?replicaSet=rs0'
.venv/Scripts/python -m pytest backend/tests -q

# Optional browser smoke test in an isolated running development stack.
.venv/Scripts/python -m pip install playwright
.venv/Scripts/python backend/tests/browser_smoke.py --auth-ui
.venv/Scripts/python backend/tests/browser_smoke.py --mfa-ui
.venv/Scripts/python backend/tests/browser_smoke.py
```

The full API suite creates randomly named temporary test databases and removes them afterward. Without a test URI, transaction-dependent cases are skipped and the other cases use an in-memory MongoDB fixture. Browser checks need installed Chrome. The full-stack smoke also needs an isolated API database, development simulation enabled, and `SSP_BROWSER_TEST_EMAIL` and `SSP_BROWSER_TEST_PASSWORD` set for a dedicated, verified synthetic account.

## Deployment boundary

Use the incident runbook to configure monitoring, verify delivery and respond to compromised accounts, leaked credentials and provider abuse. [Security incident response](docs/SECURITY_INCIDENT_RESPONSE.md)

FastAPI accepts production WebSocket upgrades only over WSS with exactly one Origin header matching `SSP_ORIGIN`. A separate signaling or recognition service must enforce its own transport, origin, authentication and participant controls.

Camera preview and device checks use the devices locally. Starting recognition asks for consent to send sampled frames to the configured recognition service. Voice-to-sign asks before browser speech recognition, which may use the browser vendor's speech service. Users review the transcript before translation. Translation history can retain text when enabled.

Starting or accepting a video call shares live audio and video with the other participant. A configured TURN service may relay that traffic. The application has no recording or media upload endpoint. M6 opens reference videos and animation files in the browser for local review and releases the temporary playback URLs when files are replaced or the review closes. Verify recognition, speech and relay service retention separately before deployment.

The signaling relay must bind each outgoing call's `requestId` to the authenticated caller and the server-assigned `callId`. Echo the original `requestId` to that caller in `accepted`, `rejected` and `unavailable` replies before the call is bound in the browser. Verify the relay contract and participant authorization in staging before enabling calls.

The calling client waits for `registered` with a user ID before exchanging call messages. The relay must validate the WebSocket Origin and the authenticated session at upgrade, derive participant identity from that session, and authorize each call action. Enforce connection and message quotas on the relay and close sockets when sessions expire or are revoked. Use short-lived, server-issued TURN credentials when a relay is deployed. Keep session credentials, SDP, ICE candidates and caption content out of proxy and relay logs. [OWASP WebSocket security guidance](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html)

Serve `dist/` and proxy `/api` on the same HTTPS origin. Use `SSP_ENV=production`, an HTTPS `SSP_ORIGIN` containing only the scheme, hostname and optional port, a private authenticated replica set, and reverse-proxy access logs that omit OAuth query strings. Set maximum request-body size and trust forwarding headers only from the reverse proxy. The SPA needs history fallback for routes such as `/app/settings`. Keep provider secrets server-side and use the environment example as a template. All `VITE_` settings are public.

Set `SSP_FRONTEND_DIST=dist` to serve the built SPA through FastAPI with the production browser policy. If the proxy or a static host serves the bundle, apply the equivalent headers from `backend/browser_policy.py` to its document responses and enforce HTTPS there. Keep HTML, authentication responses and account API responses at `Cache-Control: no-store`. Use `VITE_SIGNALING_URL=/signal` for same-origin WSS or configure the exact external HTTPS API and WSS signaling origins in `SSP_CSP_CONNECT_ORIGINS` when needed. Keep camera and microphone available to the top-level app through Permissions-Policy. Google OAuth uses a top-level navigation with the registered callback.

The production browser regression fixture runs with a build made with `VITE_API_BASE_URL=/api`, `VITE_SIGNALING_URL=/signal` and no external ICE servers. Run `python -m backend.tests.browser_policy_smoke dist` with Chrome, the test dependencies, and a Uvicorn WebSocket backend such as `websockets` installed in the test environment. Add `--storage-fallback` to exercise cross-tab logout without BroadcastChannel.

Run Uvicorn with `--no-proxy-headers --no-access-log` so the application applies its own forwarded-header trust policy. Set `SSP_TRUSTED_PROXY_IPS` to the exact IPs of the direct reverse proxies that overwrite forwarded headers. The default empty list ignores forwarding. Preserve the public `Host` at the proxy and list any additional direct health-check hostnames in `SSP_TRUSTED_HOSTS`. The app allows credentialed CORS for `SSP_ORIGIN` and requires Origin and CSRF proof for authenticated writes.

Set `SSP_ENV=production` and run the API as a dedicated unprivileged service identity with read access to the built frontend and configured model artifacts. Supply environment values from the deployment secret store. Terminate TLS at the trusted proxy, restrict the upstream listener to the private application network, and leave Uvicorn reload disabled. Confirm HTTPS, forwarded-header stripping and runtime privileges against staging before promoting the build.

The API accepts up to 64 KiB of JSON per request by default. Configure the edge to enforce the same `SSP_API_BODY_LIMIT_BYTES`, bound header sizes, and limit concurrent requests and unauthenticated health traffic. Keep the upstream timeout compatible with the local MMS wait of up to 77 seconds when MMS is enabled. MongoDB deadlines and endpoint quotas also apply in the app. All workers share quota counters through the configured MongoDB database.

Sentence generation and cloud speech also share database-backed admission limits across API workers. Sentence generation allows up to 240 attempts per minute and 3,000 per UTC day. Cloud speech allows 300 per minute and 5,000 per UTC day. Each API process permits four concurrent external provider requests. Responses are streamed into bounded buffers of 128 KiB for model JSON and 8 MiB for speech. Set provider-side budget limits for the deployment as well.

MMS audio stays in a bounded in-memory session cache with a two-minute TTL. Logout and individual device revocation clear the affected cache in the process handling the request. Other process-local copies age out under the same TTL, and the API rechecks session and workflow access before returning speech.

Keep unpublished PSL assets under the private authoring paths. The production build checks each file under `public/avatar/clips` against the available release manifest, validates the clip, and requires linguistic approval for PSL entries. The existing synthetic rig test remains available for playback checks.

### MongoDB maintenance and recovery

Store `SSP_MONGO_URI` in the server secret store and use an authenticated application database principal. Production forces TLS, checks the authenticated principal at startup, and rejects certificate and hostname validation bypasses. Use a trusted CA or configure the CA path with the PyMongo `tlsCAFile` option. Restrict the replica set to application and operator networks. [PyMongo TLS settings](https://www.mongodb.com/docs/languages/python/pymongo-driver/current/security/tls/)

Run `python -m backend.db_maintenance` from a trusted environment with a read-only database credential before rollout. It reports counts for invalid emails, noncanonical emails and normalized duplicate groups. Resolve flagged records individually after review and keep an encrypted rollback record of changes. The preflight leaves documents and indexes intact. Run `python -m backend.db_maintenance --ensure-indexes` with an operator credential after the preflight passes. It creates missing indexes and preserves existing definitions. Keep any index created by this tool when rolling back application code.

After provisioning, set `SSP_MONGO_MANAGE_INDEXES=false`. Run `python -m backend.db_maintenance --runtime-role <database>` to print the collection-scoped role definition without connecting to MongoDB. Review the definition before provisioning it under an operator identity. Assign the runtime user only that role. Keep user administration, index maintenance, backup and restore under separate operator identities.

Temporary collections have TTL indexes and application queries enforce expiry before MongoDB removes documents. Expiring reset and recovery fields inside user records are checked in application queries. Translation history belongs to its owner and stays available for user deletion. A confirmed permanent account deletion removes linked live application records in one transaction. Encrypted backups and immutable audit retention follow the approved backup and audit schedule.

Create encrypted, access-controlled backups of the replica set on the approved schedule. Store backup keys separately from database backups and retain the MFA and audit key versions needed for recovery. Test decryption and restore to an isolated replica set with a restricted operator identity. Check indexes, ownership, deleted-account handling and key compatibility before restoring service. Apply deletions recorded after the snapshot before exposing restored data, and expire backups under the approved retention policy. Record restore and retention evidence in EXT-02 and EXT-09.

### Repository security checks

Run `python scripts/check_tracked_security.py` against tracked working-tree files or add `--staged` for the Git index. The check reports counts for restricted paths and common credential formats. Keep actual configuration in ignored environment files and commit only the blank secret placeholders in `.env.example`.

The Security checks workflow runs the tracked-file scan, npm and Python dependency audits, frontend lint, strict JavaScript type checks for navigation and review-file boundaries, the production build, and tests against an isolated replica set. Run `npm run lint` and `npm run typecheck` locally with npm registry access. Review Dependabot updates for npm, Python and Actions. Verify that Python proposals update the exact versions in `backend/requirements.lock` and run `pip check` and the backend suite before merging. In GitHub, enable the dependency graph, Dependabot alerts, secret scanning and push protection where the repository plan supports them. Require the CI checks in the branch ruleset. [GitHub repository security settings](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-security-and-analysis-settings-for-your-repository)

Set `SSP_AUDIT_SIGNING_KEYS` to dedicated 32-byte URL-safe-base64 keys for audit HMACs, newest first. The default derives distinct audit keys from the configured MFA keys. Retain old keys so historical signatures stay verifiable. Provision the audit index using the maintenance command. The generated runtime role permits finding and inserting audit records. Use a separate identity for immutable collection and reconciliation. Set `SSP_SECURITY_ALERT_EMAIL` and configure SMTP to send threshold alerts to a monitored mailbox.

The [implementation ledger](docs/IMPLEMENTATION_PROGRESS.md), [handoff](docs/HANDOFF.md), [decisions](docs/IMPLEMENTATION_DECISIONS.md), and [bilingual review fixtures](docs/PSL_REVIEW_FIXTURES.md) track evidence and prerequisites.

