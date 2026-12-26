# Implementation progress

## Local sign-in recovery

- For Google OAuth, confirmed that the restricted backend launcher could reach neither the token endpoint nor the signing certificates. Restarted FastAPI with outbound network access and kept the registered localhost callback. The live handoff reached Google's sign-in prompt. Eleven isolated OAuth tests passed. The interactive callback still needs the user's Google sign-in.

- Restarted the existing development replica set and FastAPI after Vite returned 500 for API requests. After provisioning the missing expiry indexes, Vite returned 200 for health, 401 for an anonymous session check and 422 for an empty login submission. Eight account and session tests passed on a separate synthetic replica set. Retry sign-in with an existing account. [Recovery steps](HANDOFF.md#local-sign-in-recovery)

## Final security verification

- Passed 110 backend tests on isolated MongoDB, 49 frontend tests, the production build, two production browser modes, three development UI modes and the real loopback browser run. The ledger records middleware overhead and WebGL performance samples. [Final verification](../SECURITY_PROGRESS.md#final-release-verification)
- Next, verify the staging release gates and obtain advisory scan results. Static lint and type check configuration is missing.

## Security monitoring

- Passed 109 backend tests on isolated MongoDB, including correlation, redaction, cross-worker thresholds and unchanged signed audit access. Next, verify live SMTP and centralized retention in staging. [Security monitoring checklist](../SECURITY_PROGRESS.md#security-monitoring)

## Deployment and supply chain

- Passed 106 backend tests on isolated MongoDB, 49 frontend tests, the production build, `pip check` and the tracked-file scan. The encrypted synthetic restore checked ownership, index recreation and wrong-key rejection. [Deployment checklist](../SECURITY_PROGRESS.md#deployment-and-supply-chain)
- Verify the first hosted advisory run, GitHub secret protection settings and native MongoDB backup restore in staging.

## AI provider and avatar release controls

- Passed 48 focused backend tests on isolated MongoDB, 49 frontend tests, the production build and the HTTPS Chromium fixture. Synthetic keys and private review sources were absent from the built bundle. [AI checklist](../SECURITY_PROGRESS.md#ai-provider-and-avatar-release-controls)
- Next, verify deployed provider budgets and retention and profile MMS with synthetic text. Avatar playback passed the browser fixture and FPS was not rebenchmarked.

## MongoDB application controls

- Passed 99 backend tests on an isolated replica set and 17 focused tests after the final configuration guard changes. Verified a read-only role on local MongoDB and certificate verification through a loopback TLS proxy. Next, verify native TLS, preflight legacy addresses, and test an encrypted restore in staging. [MongoDB checklist](../SECURITY_PROGRESS.md#mongodb-application-controls)

## WebSocket and call deployment

- Passed 47 frontend tests, the production build and the HTTPS Chromium fixture with two-party WebRTC and cross-tab logout. Synthetic socket tests cover registration timeout, reconnect, stale events and traffic limits. [WebSocket checklist](../SECURITY_PROGRESS.md#websocket-and-call-deployment)
- Next, verify the deployed relay with synthetic accounts under EXT-01.

## Media privacy

- The latest HTTPS fixture verifies keyboard cancellation, late-track cleanup, an independent retry and no outgoing call from a canceled permission request. Passed 43 frontend tests and the production build.

- The HTTPS Chromium fixture passed camera and microphone denial, explicit recognition consent, frame cleanup on recognition error, two-party call end, peer failure and cross-tab logout. Local M6 reference validation checks MP4 type, signature, duration, resolution, input budgets and probe cleanup. [Security evidence](../SECURITY_PROGRESS.md)
- Passed 43 frontend tests, 14 focused backend tests on isolated MongoDB, the production build and the development UI fixture with M6, keyboard and Urdu RTL coverage.
- Deployed recognition authorization and retention, and signaling and TURN, remain external checks before rollout.

## Frontend sessions and browser policy

- The latest follow-up passed 89 backend tests on isolated MongoDB, 37 Vitest tests, both loopback HTTPS production Chromium modes and the production build. The original follow-up also passed all three existing Chromium fixture modes. [Browser policy evidence](../SECURITY_PROGRESS.md#frontend-sessions-and-browser-policy)
- SEC-01 now verifies outgoing request correlation in the HTTPS Chromium fixture. The follow-up passed 43 frontend tests, 15 backend header and Google security tests and the production build. The next check is relay authorization and request ID echo in EXT-01. Deployed headers, Google callback and TURN require staging evidence.

## Administrator lifecycle and audit

- Passed 82 backend tests on isolated MongoDB, 33 Vitest tests, all three Chromium fixture modes and the production build. Coverage includes admin promotion and demotion, last-admin protection, shortened sessions, suspended and deactivated accounts, typed-email deletion, password recovery, audit integrity and threshold alerts.
- Audit collection permissions, immutable external retention and live suspicious-access alert delivery are the next staging checks. [Admin checklist](../SECURITY_PROGRESS.md#administrator-lifecycle-and-audit)

## FastAPI boundary hardening

- Passed 79 backend tests on isolated MongoDB, 33 Vitest tests, all three Chromium fixture modes and the production build. Coverage includes strict payloads, owner-scoped workflows and history, response projections, trusted hosts and forwarding, CORS/CSRF, request budgets and worker-shared limits.
- Deployment evidence remains open for the reverse proxy, edge limits and egress. See the [API controls](../SECURITY_PROGRESS.md#fastapi-boundary-and-authorization).

## Two-factor authentication

- Passed 73 backend tests on isolated MongoDB, 33 Vitest tests, all three Chromium fixture modes, the production build and dependency checks. Evidence covers authenticator setup, password and Google challenges, administrator migration, recovery, replay, transaction rollback, revocation and Urdu RTL.
- The next unverified step is staging rollout with the shared MFA encryption key, private administrator grants and a physical authenticator. [Security checklist](../SECURITY_PROGRESS.md#two-factor-authentication)

## Session management and Google OAuth

- Verified session fixation prevention, cookie settings, CSRF, idle and absolute expiry, role/password/status revocation, device management and sign-out everywhere. Verified Google redirect pinning, state, PKCE, signed token claims and account linking against synthetic fixtures. All 65 backend tests and 33 Vitest tests passed, alongside Chromium fixture runs for bilingual account UI, M6 and admin guards, and the production build.
- Live Google callback and linking remain pending. See the [session security checklist](../SECURITY_PROGRESS.md#session-and-google-oauth-follow-up).

## Authentication security follow-up

- Passed 55 backend tests on an isolated MongoDB replica set, 33 frontend tests, both Chromium fixture smoke modes and the production build. The tests cover email verification, duplicate registration, expiration and replay, legacy Argon2 rehash, progressive cooldown, reset and change password, Google linking, temporary-password recovery and bilingual UI.
- The next unverified authentication checks are SMTP delivery and Pwned Passwords egress in staging. [Security checklist](../SECURITY_PROGRESS.md#authentication-follow-up)

Verified completion is **8 of 15 required tasks (53%, rounded)**. Only VERIFIED tasks count. Deferred work is excluded. The statuses distinguish application verification from provider, linguistic, and device verification.

| ID | Status | Acceptance, evidence, or blocker |
| --- | --- | --- |
| F-01 | VERIFIED | Existing React services, README, SRS/SDS v1.2, architecture and 30 percent report inspected. Reproduced the baseline with 19 Vitest tests and a successful Vite build. |
| F-02 | VERIFIED | FastAPI, validated REST contracts, requirements lock, environment sample, MongoDB indexes and isolated tests. Exercised a MongoDB 7.0.37 replica set and real transactions. |
| M6-01 | VERIFIED | Signup with confirmation, normalized email uniqueness, Argon2id, cookie hydration, expiry, revocation, CSRF, session-bound reads and failed-login controls. API tests and real browser signup/login/reload passed. |
| M6-02 | VERIFIED | Real overview and account statistics, module availability, account and audit search, sign-in dates, suspend/reactivate, session revocation, and expiring single-use reset links. MongoDB and mobile Chromium tests passed. Live SMTP delivery remains pending. |
| M6-03 | BLOCKED | Google authorization-code flow, state, nonce, PKCE, authenticated linking, collision rejection and restricted onboarding implemented. Callback fixture test passed. Local Google credentials are configured. Live Chromium verified the authorization redirect and reached Google's sign-in prompt using the registered callback. Interactive account approval, real token exchange, and real onboarding/linking remain pending. SRS/SDS approval is pending. |
| M2-01 | VERIFIED | Owned expiring DEV workflow, mapping and fallback, repeated labels, duplicate-event rejection, undo/clear, revisions and stale-result rejection. Verified production disables DEV input. Browser accepted a DEV label. |
| M2-02 | BLOCKED | Groq is selected locally for M2 with model `openai/gpt-oss-120b` and a configured server-side key. OpenAI remains selectable. Mocked English and Urdu responses, provider-specific consent, timeout, and rate-limit cooldown passed. Live Groq English and Urdu smoke cases passed through the full M2 workflow. An identical-input follow-up detected tense drift before the fix. M2 now checks one language-neutral meaning model and renders controlled text. Five paired live synthetic cases passed, including one deliberately withheld pair. Human linguistic accuracy review remains pending. |
| M2-03 | IMPLEMENTED | Local MMS serves English and Urdu. The restored MongoDB replica set is healthy, and FastAPI and the Vite proxy report healthy. Authenticated HTTP requests against a separate smoke database on that replica set returned WAVs in both languages. English matched the OpenVINO waveform with the graph configured and the PyTorch waveform with a missing graph. Urdu WAVs were byte-identical across both runs. All 44 backend tests, 28 frontend tests and the production build passed. Urdu has prototype listening approval. English listening review, final linguistic validation and physical phone playback remain pending. [MMS setup](MMS_TTS.md) |
| M2-04 | VERIFIED | Text-only, opt-in history with DEV provenance, workflow revision deduplication, bounded translation receipts, server filters, cursor paging and owned open/copy/delete flows. Database tests cover cross-user access and delete/retry behavior. Browser verified open and modal keyboard focus. |
| M6-04 | VERIFIED | Persistent profile, portable settings, per-service consent and feedback with owned workflow reference. Versioned vocabulary reports reviewed coverage only. Verified with API tests and browser preference hydration and vocabulary screen. |
| M6-05 | IMPLEMENTED | Localized server, camera and speech failures plus account action labels. The mobile menu uses a native dialog with keyboard and focus handling. Chromium verified Urdu RTL at 390 and 1280 px, localized failure announcements, native dialog focus restoration and background isolation in the accessibility tree. Windows Computer Use could not initialize for Narrator. Manual screen-reader and bilingual copy review are pending. |
| AV-01 | BLOCKED | The existing Rocketbox stage now uses matte materials, neutral frontal lighting and a wider orthographic frame. A separate lossless clothing map brightens fabric and preserves the original hand pixels. In desktop mobile emulation, rendered Hello playback was 15.1 to 15.7 fps before and 16.0 to 17.0 fps after. Physical phone load time, FPS and memory remain pending. [Presentation comparison](PSL_DEMO_AUTHORING.md#hello-presentation-review) |
| AV-02 | IMPLEMENTED | The user rated all seven M6 animations Good and approved them for prototype visual use. The signed-in development flow maps English and Urdu prototype aliases and plays local drafts through the standard avatar viewer. Chromium at 390 px verified all seven steps, all six transitions, keyboard play and pause, live status, reduced motion and stopping at unsupported text. Production and anonymous prototype access checks passed. Fluent signer approval, publication permission and physical phone checks are pending. [Private test instructions](PSL_DEMO_AUTHORING.md#test-the-prototype-within-signspeakpk) |
| AV-03 | VERIFIED | Shared text/editable-transcript endpoint with Urdu/English normalization, longest reviewed phrase matching, complete-letter gating and unsupported text. Matching fixtures cover reviewed, pending and missing assets. |
| QA-01 | IN_PROGRESS | Independent read-only review performed. Session drift, recovery atomicity, sentence retry, history preference and replay consistency, and pagination findings addressed. Remaining live provider, full accessibility and physical device evidence is tracked above. |
| Outside increment | DEFERRED | M1 training and live recognition integration, M4 call translation, M5 dataset/model administration. |

## Verification commands

- `npm test` passed 24 tests. Regression cases cover API error bodies, malformed avatar tracks, continuous pose blending, pause, playback speed, and a single completion event. `npm run build` passed. The avatar renderer is lazy loaded and Vite reports its roughly 892 kB minified chunk separately (about 242 kB gzip).
- `npm audit` reported zero npm vulnerabilities. Updated React Router, Vite, and Vitest to patched releases during this increment.
- `SSP_TEST_MONGO_URI` configured against an isolated MongoDB 7.0.37 replica set, followed by `python -m pytest backend/tests -q`, passed 37 tests. FastAPI's TestClient emitted a Starlette/httpx deprecation warning.
- `python backend/tests/browser_smoke.py` exercised real browser registration, login and session reload, history opt-in/open, DEV input, modal focus/keyboard dismissal, the admin route guard, unsupported typed and edited transcript text, rig playback, mobile-width layout and persisted Urdu RTL. The software WebGL desktop sample at 390 px measured a 4,477,340-byte encoded transfer in 33 ms over localhost for the 4,673,948-byte GLB, 32 FPS via browser rAF during the rig clip and 21.1 MiB page JS heap. These measurements are from the local desktop browser. The follow-up also checked localized login/API/camera errors, menu focus trapping and restoration, resizing from mobile to desktop with the menu open, native dialog background isolation, OS reduced motion, and missing-clip and missing-WebGL fallbacks. Desktop software-rendered samples varied across runs, with 14 FPS in the latest run.


- M6 demo pipeline checks verified all seven filename mappings, rejected an authoring attempt with permission pending, and exercised repeated clip URLs, replay and stopping at an unsupported step in Chromium. Direct development requests for the private registry and reference paths returned HTTP 403. The production bundle contains only the technical clip and excludes both the private registry and video files.

- Local OAuth smoke check: the restarted FastAPI/Vite stack returned HTTP 200 for health, reported Google enabled, and denied browser access to `.env.local`. Chromium verified the same-origin callback, state, nonce and S256 PKCE and reached the live Google sign-in prompt. The Google callback fixture passed against MongoDB. No credential values were logged.

- OAuth origin follow-up: reproduced the error from a second Vite port. The frontend shows a link to the registered login origin before starting OAuth on a mismatched address. Vite now uses strict port selection. The API regression test confirms alternate-origin OAuth start requests still receive HTTP 403.

- Groq M2 verification covered strict JSON payloads, mocked English and Urdu text, and consent isolation from OpenAI. Rate-limited revisions stay intact and honor the provider cooldown. [Groq Structured Outputs](https://console.groq.com/docs/structured-outputs) · [Groq rate limits](https://console.groq.com/docs/rate-limits)

- Live Groq verification passed through FastAPI with a temporary MongoDB database and Groq-specific consent. The English negation fixture returned “I do not want water.” The Urdu question fixture returned “پانی کہاں ہے؟”. Duplicate finalization returned the same stored result in both cases. No credential values were included in the evidence.

### M2 bilingual consistency

The earlier connectivity checks used different glosses. English used `I NOT WANT WATER`, and Urdu used `WHERE WATER`. An identical-input baseline on `YOU NOT GO SCHOOL TODAY` then showed a tense mismatch. English used “You do not go to school today.” Urdu used “تم آج اسکول نہیں جاؤ گے۔”.

The corrected service sends an ordered gloss list for a language-neutral structured meaning proposal. It checks the proposal against the supported synthetic grammar, then renders both languages from the same fields. Unknown or ambiguous input and changes to intent, actor, entity, time or negation are withheld. Gender alternatives in Urdu avoid selecting a gender absent from the glosses.

| Identical glosses | Live English | Live Urdu |
| --- | --- | --- |
| I NOT WANT WATER | I do not want water. | مجھے پانی نہیں چاہیے۔ |
| YOU NOT GO SCHOOL TODAY | You are not going to school today. | آپ آج اسکول نہیں جا رہے/رہی ہیں۔ |
| I GO SCHOOL TOMORROW | I will go to school tomorrow. | میں کل اسکول جاؤں گا/گی۔ |
| WHERE WATER | Where is the water? | پانی کہاں ہے؟ |
| TODAY TOMORROW | Withheld | Withheld |

These are paired synthetic workflow tests. The [24-case fixture set](PSL_REVIEW_FIXTURES.md) still requires human review before linguistic accuracy can be verified.

### M2 local speech

The full backend suite passed 42 tests against the MongoDB replica set. The frontend suite passed 24 tests and the Vite build passed. Real MMS playback passed in both languages in mobile Chrome emulation, including keyboard activation, replay and stop. A simulated busy response kept the result available and announced the failure. The [English listening samples and measured latency](MMS_TTS.md) are available for review. Prototype voice approval and final linguistic validation are tracked separately.

### M6 administration increment

- Verified server-side role checks, password reauthentication, explicit confirmation, rate limits, last-admin protection, session invalidation and redacted audit search against the local MongoDB replica set. Tested reset expiry, single use, mail failure handling and preservation of linked Google sign-in. Historical accounts without a recorded successful sign-in show an unknown last login until the next successful login.
- The 390 px Chromium smoke test exercised overview, account search, suspension and reactivation, audit search and the emailed reset flow using a test mail sender and a throwaway database. The backend passed 47 tests, the frontend passed 28 tests and the production build passed with the existing chunk size warning. After restart, the live API reported healthy and rejected anonymous admin access with HTTP 401.
- Live email delivery requires deployment SMTP configuration and a real mailbox test. PSL content, datasets and model administration remain deferred.

### Frontend accessibility and responsive design

- Reused the existing React layouts, controls and API clients. The audit found clipped focus outlines, fixed-width mobile controls, RTL password control overlap, overlapping recognition notices, and untranslated interface states. Shared styling now provides flexible controls, clearer focus and contrast, and responsive form, dashboard, and media layouts. Scrollable data tables are keyboard reachable.
- Text and voice translation now announce progress and clear stale results when source content changes. Recognition keeps status text outside the camera preview. Call, avatar, and admin controls retain visual labels and feedback. The frontend uses the existing authentication, permission and provider contracts.
- Verification passed with 28 Vitest tests, the Vite production build, and `.venv/Scripts/python.exe backend/tests/browser_smoke.py --ui`. The fixture-based Chromium run covered keyboard navigation, password visibility in RTL, translation loading and recovery, real WebGL playback in software rendering, M6 mapping, the admin confirmation dialog and route guard, and reflow at 320, 768 and 1280 px with an additional 125% font-scale check. No unexpected console errors or failed responses appeared. Sampled contrast ratios were 7.04:1 for primary button text, 5.91:1 for muted text on the page background, and 3.21:1 for input borders on white.
- The backend suite passed 38 tests and skipped nine that require a MongoDB replica set. The existing lazy 3D renderer still exceeds the Vite chunk warning threshold. The repository has no dedicated lint or type-check script.
- Next unverified UI checks include Windows Narrator, fluent Urdu wording, and physical-phone avatar performance. Live Google callback, signaling and SMTP verification remain dependent on configured services and test accounts.

### Final UI quality assurance

- Inspected 132 Chromium captures covering 22 routes at 390, 768 and 1440 px in English and Urdu, plus the English-only development review tool at all three widths. The final matrix found no page overflow, browser exceptions or unnamed interactive controls in the sampled accessibility trees. Sampled contrast was 7.04:1 for primary button text, 6.36:1 for muted authentication copy, 3.21:1 for field borders, and 5.07:1 for the focus outline. Keyboard checks included the RTL password control, scrollable vocabulary, drawer and dialog focus.
- Corrected narrow-table wrapping, tablet dashboard grid alignment, phone authentication spacing, onboarding selection and remaining Urdu copy in calls, feedback, settings, profile and audit entries.
- All 47 backend tests passed with no skips on a fresh isolated MongoDB 7.0.37 replica set using loopback port 27128. The documented original WiredTiger directory and a backup were unavailable. The QA runtime and databases used separate storage and settings.
- The 28 frontend tests, fixture and real-backend browser smoke runs, and Vite production build passed. The live browser checks covered password sign-in, protected navigation, translation, avatar rig playback and fallbacks, and admin account and audit searches with password-confirmed suspension and reactivation. The configured Google button issued the expected authorization handoff. A call could not be placed without a signaling server, and simulated camera denial produced visible feedback.
- The real M6 endpoint matched all seven private drafts and the first played through in reduced-motion Chromium. Groq rendered the same synthetic sign sequence correctly in English and Urdu. The authenticated local MMS endpoint returned valid PCM16 WAV in both languages with process-local overrides pointing at the existing runtime. The stored MMS paths are stale and were left as configured.
- The lazy 3D stage is 893.37 kB minified and 242.06 kB gzip. A Vite in-memory trial splitting Three.js reduced gzip by 356 bytes, increased Brotli by 104 bytes, added an on-demand request, and still exceeded the warning threshold. The current chunking and rendering were retained.
- Remaining manual checks include screen-reader use, fluent Urdu copy and PSL review, physical-device avatar performance, Google account approval and callback, a two-party call with configured signaling, and real SMTP delivery.

### Product-quality UI refinement

- Added a 52.7 kB conversation image, streamlined authentication and shared profile choices, moved technical diagnostics off the dashboard, tightened recognition and translation layouts, and converted narrow history, vocabulary and admin tables to readable record cards. The private review tool now requires a signed-in development session and reports invalid or missing local files. The existing API and permission contracts remain in use.
- Chromium inspected all 22 app routes and the review tool in English and Urdu at 320, 390, 768 and 1440 px. The matrix passed checks for document overflow, unnamed interactive controls, console errors, failed responses, emulated 200% desktop zoom and 130% text scaling. Before and after captures use fixture accounts. The palette contrast samples ranged from 4.93:1 to 14.87:1 for text and 3.21:1 to 5.07:1 for field and focus boundaries.
- Browser cases passed for validation focus, keyboard drawer and confirmation dialogs, history deletion and feedback recovery, Groq consent and high-contrast settings, translation loading and errors, and WebGL fallback. Simulated signaling covered keyboard acceptance, visible captions outside participant video, a red active end-call control, and release of local tracks. The integrated M6 test matched seven local drafts and advanced from the first clip after explicit Play with reduced motion enabled.
- The simulated active-call checks passed in both languages. The standalone review tool also passed its sign-in guard, keyboard file selection, invalid and missing file messages, and populated RTL layout at all four widths.
- All 28 Vitest tests and 47 backend tests on the local MongoDB replica set passed. Isolated real-backend Chromium and fixture smoke runs passed. Vite built successfully and still reports the existing 893 kB on-demand Three.js stage warning.
- Pending manual checks include real screen-reader and device use, fluent Urdu and PSL review, the full Google callback, real two-party calling with signaling, and SMTP delivery. The current public avatar release still has no approved PSL clips.

### Remember-me and authentication redesign

- Added remember-me end to end. The backend gained `Credentials.remember`, `Config.remember_seconds` (`SSP_SESSION_REMEMBER_SECONDS`, default 2592000), a per-session `idleWindow`, and cookie/session lifetimes that follow the flag; `session_user` honors the stored window so existing sessions keep the default idle. The frontend threads the checkbox through `AuthContext` and `authService`, mirrors the choice in `localStorage["ssp.remember"]`, and stands the 30-minute idle timer down for remembered sessions. Logout and any later non-remembered login clear the flag and stored mock identity.
- Applied the signspeakpk-react visual design to every auth route through the rewritten `AuthLayout` and the new scoped `src/styles/auth.css` (intro panel, scanner visual, form typography, teal actions, remember row), and kept each page's single `h1`. The supplied `signspeakpk-react/` prototype is retained; captures are in `UI Screens/After auth redesign`.
- Verification: `.venv/Scripts/python.exe -m pytest backend/tests -q` with `SSP_TEST_MONGO_URI=mongodb://127.0.0.1:27128/?replicaSet=ssp-final-qa` passed 49 tests with no skips, including two new remember-me cases; `npm test` passed 31 tests including three new remember-me cases; `npm run build` passed with the existing chunk-size warning. Live checks through the Vite proxy returned register 201, login with `remember` 200 and `Max-Age=2592000` (without it, `Max-Age=43200`), and `GET /api/auth/me` 200 on the remembered cookie. In Chromium, UI sign-in set `ssp.remember=1` and redirected to `/app`, and sign-out cleared the flag. Login, register, forgot-password, and reset-password were reviewed at 1440 px and 390 px in English and Urdu; probe accounts were deleted after the checks.

### Authentication reference verification

- Compared the prototype with the working login in desktop and mobile Chromium. At 390 px the English email field moved from y=1233 in the prototype to y=388 in the app with Google configured. The desktop treatment remains two-panel, with a labeled example instead of fake live metrics. Local English and Urdu font stacks avoid the Google Fonts network failures observed in the first smoke run.
- Login, registration, recovery instructions and invalid reset link checks passed for reflow, keyboard focus and form validation as applicable in EN and UR at 320, 390, 768 and 1440 px, including 200% text reflow. Primary white-on-teal text measured 7.03:1, input boundaries 3.79:1, and light-panel focus 5.07:1. Final login captures are named `reference-verified-login-*` in `UI Screens/After auth redesign`.
- Chromium connected to isolated FastAPI and MongoDB for registration, invalid and valid sign-in, logout, password change, and remembered-session rehydration. A delayed simulated 502 showed the busy state and localized retry feedback in both languages. The configured local Google start returned a redirect to Google. Provider account approval and callback, actual email delivery, physical-device use and manual screen reader review remain pending.
- Vitest passed 33 tests, backend pytest passed 49 tests with no skips, and the Chromium fixture smoke passed keyboard navigation, RTL reflow, translation, avatar/M6 and admin guards. The production build passed with the existing 893 kB lazy Three.js chunk warning.

### Screenshot-aligned login

- Recreated the desktop scanner artwork and matched the supplied screenshot's two-panel proportions, teal heading, full-width Google action, and form controls. The translation preview is labeled as an example. The expiry notice is shown only after the idle timeout. The shared layout keeps the compact form-first treatment on phones and tablets.
- Chromium checked EN and UR at 320, 390, 768, 920, 1440 and 1586 px, with keyboard focus and 200% text reflow. The simulated idle session reached the real expiry notice. Updated captures are in `UI Screens/After auth redesign`, including `reference-verified-login-en-1586-session-expired.png`.
- The final Chromium fixture smoke, all 33 frontend and 49 backend tests, and the production build passed. Live Google start reached the provider redirect. The provider callback remains unverified. Vite still reports the existing lazy avatar chunk warning.

### Admin account table layout

- Gave the desktop email column more space, sized the role control to its label, and kept desktop status badges on one line. The compact account cards wrap long content and keep the role and action controls readable.
- Checked the Accounts route in Chromium with synthetic account data at nine viewport widths from 320 to 1586 px, in English and Urdu at 100% and 125% app text size. The table and cards showed no horizontal overflow, including with a long email and a recovery-required badge. All 33 frontend tests passed.

### Frontend consistency audit

- Applied the approved app shell and authentication branding to the remaining routes. Updated vocabulary and sign details, feedback, account preferences, recovery and onboarding, admin records, both private review views, and access-error screens. Existing route guards, request payloads, and media pipelines remain in use.
- Chromium covered 27 route and access scenarios across seven English and Urdu viewports, with no horizontal page overflow. A separate native 200% zoom pass checked 20 routes in both languages with larger app text. Fixture interactions covered vocabulary details, settings confirmation, profile and Google linking, password changes, feedback, onboarding, and admin confirmation. The approved screens retained their desktop and mobile appearance.
