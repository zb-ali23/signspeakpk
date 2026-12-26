# Implementation handoff

## State

Production FastAPI can serve the built frontend with HTTPS enforcement, CSP and sensitive-response cache controls. The [browser policy checklist](../SECURITY_PROGRESS.md#frontend-sessions-and-browser-policy) records local verification and separate checks for a deployed edge, Google callback and TURN.

Email signup now requires SMTP verification and password proof. Existing accounts and Google OAuth retain their sign-in paths. New password writes require outbound access to the padded Pwned Passwords range API. The [security checklist](../SECURITY_PROGRESS.md#authentication-follow-up) tracks remaining staging checks for SMTP and password screening egress.

Profile includes recent sign-ins, active-device revocation and sign-out everywhere. Google OIDC tests use signed local tokens and a fixed redirect derived from `SSP_ORIGIN`. The registered localhost redirect remains `http://localhost:5173/api/auth/google/callback`. Provider callback, onboarding and linking still need a dedicated Google test account for live verification.

Administrator sign-in now requires authenticator 2FA, and regular accounts can opt in from Profile. Before deploying, configure the shared MFA encryption key and prepare administrator grants using the [rollout instructions](../README.md#two-factor-authentication-and-administrator-rollout).

Administrators now have shortened session windows and can deactivate, restore and confirm permanent deletion in Accounts. Promotion requires enrolled MFA. See the [audit deployment requirements](../README.md#deployment-boundary) for audit database permissions, signing keys, immutable retention and delivery of suspicious-access alerts.

The workspace root contains the project architecture DOCX. The parent contains the SRS/SDS v1.2 and 30 percent progress report, which also describes the implementation sequence.

React/Vite calls same-origin FastAPI endpoints backed by MongoDB 7.x. The server factory is `backend.app:create_app`. Use a MongoDB replica set and the exact setup commands in [README](../README.md). The database uses indexes and transactions. The development browser proxy sends `/api` to port 8000. Mock browser accounts are disabled by default and unavailable in production. The real DEV sequence adapter needs `SSP_DEV_SIMULATION=true` and a signed-in account.

Verified work and blockers are in the [implementation ledger](IMPLEMENTATION_PROGRESS.md). Security, provider, and asset decisions are in [implementation decisions](IMPLEMENTATION_DECISIONS.md). The [bilingual review cases](PSL_REVIEW_FIXTURES.md) await live provider results and a human reviewer.

## Local sign-in recovery

The current development configuration uses database `signspeakpk_local_dev` on the `ssp-final-qa` replica set at port 27128. If Vite serves the page and `/api/health` returns 500, check that this replica and FastAPI are running. On this machine the existing WiredTiger files are under `ssp-final-qa-mongodb-7.0.37/data-7431727328e641a88e32b2b7de9e162a` in the temporary directory. Restart `mongod` with that existing data directory, loopback port 27128 and replica name `ssp-final-qa`. Then start FastAPI using `.env.local` as described in the [README](../README.md#local-development).

This recovery added missing expiry indexes for the empty `pending_registrations` and `mfa_enrollments` collections with the maintenance command. The email preflight reported zero findings. The development configuration and existing accounts were preserved.

If password sign-in works and Google returns a generic error after redirect, check outbound HTTPS from the FastAPI process to `oauth2.googleapis.com` and `www.googleapis.com`. The restricted launcher could reach neither. Both endpoints responded from a network-enabled Windows shell. Restarting only the localhost FastAPI process from that shell preserved the existing `.env.local` and database. Google accepted the localhost authorization handoff, and the local cancellation path and isolated OAuth tests passed. A user must still complete the Google account prompt to verify the real callback.

## Continue here

The product-refined screens and comparison captures are in `UI Screens/After refinement`. The latest login follows the supplied desktop screenshot. The earlier prototype remains in `signspeakpk-react/`. The working auth layout uses `src/styles/auth.css`, with final EN/UR captures in `UI Screens/After auth redesign` named `reference-verified-login-*`. Remembered sessions use `SSP_SESSION_REMEMBER_SECONDS` (default 2592000 seconds) and the server supplies the current session preference during hydration. The signed-in private review tool loads draft clips and references from local file selections in development. Set the optional public `VITE_SUPPORT_EMAIL` value to display the recovery contact link. For the next acceptance pass, use a screen reader and a physical phone, review the revised Urdu copy with a fluent reader, and complete the provider-dependent checks below.

Earlier work used MongoDB 7.0.37 on port 27127 with replica set name `ssp-test`. The final QA pass could not locate the documented original temporary WiredTiger directory or a backup. Locate the original data or a backup before attempting recovery. The final QA run used a separate loopback replica set on port 27128 and never wrote to the original path. If the original runtime and data directory become available again, check that port 27127 is free and use the recorded locations.

```powershell
$mongoRuntime = Join-Path $env:TEMP 'ssp-mongodb-7.0.37'
if (-not (Test-Path -LiteralPath "$mongoRuntime/test-db/WiredTiger")) { throw "Original WiredTiger data is missing." }
& "$mongoRuntime/mongod.exe" --bind_ip 127.0.0.1 --port 27127 --replSet ssp-test --dbpath "$mongoRuntime/test-db" --logpath "$mongoRuntime/mongo.log" --logappend
```

The isolated QA member reported `PRIMARY` and writable-primary status. FastAPI and the Vite proxy returned HTTP 200 for `/api/health` while configured for that QA database.

1. **M6-05** is the next unblocked task. Localized API and device errors and verified keyboard navigation, Chromium accessibility roles, and Urdu RTL at 390 and 1280 px with the browser smoke test. The browser smoke test also covers background controls being hidden from the accessibility tree while a shared dialog is open, reduced motion, and missing-clip and missing-WebGL fallbacks. Run a manual screen-reader pass for login, settings, translation, and history and review the Urdu copy with a fluent reader. The Windows Computer Use runtime failed to start with a kernel-assets path error, so Narrator was unavailable for this session. Keep call-translation implementation outside this increment.
2. **M6-03** reached Google's live sign-in prompt from the local login page. The backend loads `.env.local` and the local callback is `http://localhost:5173/api/auth/google/callback`. Use the login page on port 5173 for account approval. On other ports the Google panel links to the registered origin. Vite now stops when port 5173 is unavailable instead of selecting another port. Check the callback and hydrated session, then verify onboarding and explicit linking. **M2-02** uses Groq with `openai/gpt-oss-120b`. The full DEV workflow passed five paired live cases with identical EN/UR gloss inputs. Provider meaning is checked before controlled rendering. The next M2-02 check is human meaning review across the bilingual fixture set and decisions about the supported gloss grammar. Reload FastAPI with `--env-file .env.local` whenever the key changes.
3. **AV-02** has formal visual prototype approval for all seven clips, each rated Good by the user. Sign in to the development app, open Text to Sign, and choose Private M6 prototype. Load the seven draft JSON files and map the prefilled conversation. The development API and the normal avatar viewer were tested together at mobile width. The separate synchronized preview remains available for signer review. [Test instructions](PSL_DEMO_AUTHORING.md#test-the-prototype-within-signspeakpk)
4. **AV-01 and QA-01** need physical-device measurements and broader assistive technology verification. Capture separately the model transfer, time to ready, frame rate, heap and device/browser details.

5. **M2-03** uses local MMS. The development configuration selects MMS and the verified English OpenVINO graph. Authenticated HTTP smoke tests ran on the restored replica set using throwaway databases. English matched the OpenVINO reference with the graph configured and PyTorch with a missing graph. Urdu produced the same WAV bytes in both modes. Azure remains separately selectable. Next checks are English listening review, integrated Urdu phrasing review and physical phone playback. [MMS setup](MMS_TTS.md)

## Remaining M6 avatar checks

- [ ] Have a fluent PSL signer review all seven clips, their flagged intervals and the six transitions. Record linguistic approval per clip after any corrections.
- [ ] Measure load time, frame rate and memory on a physical phone, and run a manual screen-reader pass for the mapping and playback controls.
- [ ] Confirm permission to publish each animation before adding it to the released vocabulary.

## Administration

Open `/app/admin/accounts` with an admin account. The panel shows live counts, API and database health, module availability, account filters and searchable audit history. Administrative writes require the acting admin's password and explicit confirmation. Demoting, suspending or sending a reset link to the last eligible admin requires a second active password-based admin. Google-only accounts keep Google sign-in and use Google for account recovery. A Google-only admin can view the panel and needs a local password before performing writes.

The 47 backend tests, 28 frontend tests and production build passed. A 390 px Chromium smoke test completed account and audit workflows and reset by link using a test mail sender. FastAPI restarted successfully and the Vite proxy returned a healthy response. An anonymous admin API request received HTTP 401.

- [ ] Configure the server-side `SSP_SMTP_*` settings, restart FastAPI and verify delivery to a real test mailbox from the deployed HTTPS origin. Password reset delivery is disabled until SMTP is configured. [SMTP setup](../README.md)
- [ ] Revisit PSL content, dataset and model administration when the corresponding modules are ready.

The current 3D release ships a technical clip and zero genuine PSL clips. Text and editable voice transcripts have fully functional coverage/fallback through the shared endpoint. A local test replica set and throwaway browser database were used for verification. Provision a dedicated database for continued development.

