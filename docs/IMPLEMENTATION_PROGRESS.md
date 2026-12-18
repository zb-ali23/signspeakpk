# Implementation progress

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
