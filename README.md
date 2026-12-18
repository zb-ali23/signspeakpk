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
.venv/Scripts/python -m uvicorn backend.app:create_app --factory --env-file .env.local --no-access-log
npm run dev
```

Open [the local app](http://localhost:5173). Vite proxies `/api` to port 8000. Local API documentation is at [the API docs](http://localhost:8000/api/docs).

Register a password account, then provision the first administrator from a trusted terminal with the account's current password:

```powershell
.venv/Scripts/python -m dotenv -f .env.local run -- .venv/Scripts/python -m backend.admin
```

Open **Administration → Accounts** for database-backed counts, account search, session controls and audit history. Sensitive actions require confirmation and the administrator's current password.

For reset emails, configure `SSP_SMTP_HOST`, `SSP_SMTP_PORT` and `SSP_SMTP_FROM` in server-only `.env.local`. Set `SSP_SMTP_USERNAME` and `SSP_SMTP_PASSWORD` together if the SMTP relay requires authentication. The sender uses implicit TLS, with port 465 by default. After verifying a recovery request, the administrator can send a link to the registered address. A successful reset consumes the 30-minute link, revokes account sessions and retains any Google account link. Google-only users recover through Google.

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
.venv/Scripts/python backend/tests/browser_smoke.py
```

The full API suite creates randomly named temporary test databases and removes them afterward. Without a test URI, transaction-dependent cases are skipped and the other cases use an in-memory MongoDB fixture. The browser test needs installed Chrome, an isolated API database, and development simulation enabled.

## Deployment boundary

Serve `dist/` and proxy `/api` on the same HTTPS origin. Use `SSP_ENV=production`, an HTTPS `SSP_ORIGIN`, a private authenticated replica set, and reverse-proxy access logs that omit OAuth query strings. Set maximum request-body size and trust forwarding headers only from the reverse proxy. The SPA needs history fallback for routes such as `/app/settings`. Keep provider secrets server-side and use the environment example as a template. All `VITE_` settings are public.

The [implementation ledger](docs/IMPLEMENTATION_PROGRESS.md), [handoff](docs/HANDOFF.md), [decisions](docs/IMPLEMENTATION_DECISIONS.md), and [bilingual review fixtures](docs/PSL_REVIEW_FIXTURES.md) track evidence and prerequisites.

