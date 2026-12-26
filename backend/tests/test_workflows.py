import os
from datetime import timedelta
from urllib.parse import parse_qs, urlparse
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from backend import account_mail, google_oidc
from backend.app import create_app
from backend.core import Config, hasher, now
from backend.identity import throttle_key
from backend.providers import ProviderRateLimited, ProviderUnavailable, Sentence

ORIGIN = "http://localhost:5173"
PASSWORD = "Testing this passphrase 1"
ROOT = "/api"


class Sentences:
    def __init__(self):
        self.calls = []
        self.failure = False

    def generate(self, glosses, language):
        self.calls.append((glosses, language))
        if self.failure:
            raise ProviderUnavailable
        return Sentence(status="generated", sentence="Please give me water." if language == "en" else "مجھے پانی چاہیے۔")


class Speech:
    def __init__(self):
        self.calls = []

    def synthesize(self, text, language, voice, rate):
        self.calls.append((text, language, voice, rate))
        return b"mock-audio"


def application(db, **config):
    return create_app(Config(environment="development", origin=ORIGIN, dev_simulation=True, **config), db,
                      sentence_service=Sentences(), speech_service=Speech())


def register(client, email, **overrides):
    data = {
        "name": "Test user", "email": email, "password": PASSWORD, "confirmation": PASSWORD,
        "communicationProfile": "hearing", **overrides,
    }
    result = client.post(ROOT + "/auth/register", json=data)
    if result.is_success:
        body = account_mail.send.call_args.args[-1]
        token = body.split("/verify-email#", 1)[1].splitlines()[0]
        verified = client.post(ROOT + "/auth/verify-email", json={"token": token, "password": data["password"]})
        assert verified.status_code == 200
    return result


def login(client, email, password=PASSWORD):
    response = client.post(ROOT + "/auth/login", json={"email": email, "password": password})
    if response.status_code == 200:
        client.headers["X-CSRF-Token"] = response.json()["csrfToken"]
    return response


@pytest.fixture
def account(database):
    app = application(database)
    with TestClient(app, headers={"Origin": ORIGIN}) as client:
        assert register(client, "member@example.org").status_code == 201
        assert login(client, "member@example.org").status_code == 200
        yield app, client


def create(client):
    response = client.post(ROOT + "/recognition/sessions")
    assert response.status_code == 201
    return response.json()


def add(client, workflow, label, segment=None):
    return client.post(ROOT + f"/recognition/sessions/{workflow['id']}/events",
                       json={"revision": workflow["revision"], "segmentId": str(segment or uuid4()), "label": label})


def finalize(client, workflow, lang="en"):
    return client.post(ROOT + "/language/sentence",
                       json={"workflowId": workflow["id"], "revision": workflow["revision"], "language": lang})


@pytest.mark.skipif(not os.getenv("SSP_TEST_MONGO_URI"), reason="Requires MongoDB finalization transaction.")
def test_exhausted_global_provider_budgets_skip_billable_calls(account, database):
    app, client = account
    assert client.put(ROOT + "/users/me/consents/sentence", json={"allowed": True}).is_success
    assert client.put(ROOT + "/users/me/consents/speech", json={"allowed": True}).is_success
    assert client.patch(ROOT + "/users/me/settings", json={"speechEnabled": True}).is_success
    workflow = add(client, create(client), "HELLO").json()
    for scope, count in (("sentence", 3000), ("cloud-speech", 5000)):
        database.login_attempts.insert_one({"_id": throttle_key("global", 86400, f"{scope}-global-day"),
                                          "count": count, "expiresAt": now() + timedelta(days=1)})
    assert finalize(client, workflow).json()["status"] == "rate_limited"
    speech = client.post(ROOT + "/speech/tts", json={"workflowId": workflow["id"], "revision": workflow["revision"],
                                                   "language": "en", "output": "sequence"})
    assert speech.status_code == 429 and int(speech.headers["Retry-After"]) > 0
    assert not app.state.sentence_service.calls
    assert not app.state.speech_service.calls


@pytest.mark.skipif(not os.getenv("SSP_TEST_MONGO_URI"), reason="Requires MongoDB history transaction.")
def test_sequence_revision_consent_provider_and_history(account, database):
    app, client = account
    assert client.get(ROOT + "/users/me/settings").json()["settings"]["saveHistory"] is False
    workflow = create(client)
    segment = uuid4()
    first = add(client, workflow, "WATER", segment).json()
    assert add(client, first, "WATER", segment).status_code == 409
    second = add(client, first, "WATER").json()
    assert [item["label"] for item in second["events"]] == ["WATER", "WATER"]
    assert all(event["source"] == "dev" and "confidence" not in event for event in second["events"])
    assert finalize(client, first).status_code == 409

    denied = finalize(client, second)
    assert denied.json()["status"] == "consent_required"
    assert not app.state.sentence_service.calls
    assert client.get(ROOT + "/history").json()["items"] == []
    assert client.patch(ROOT + "/users/me/settings", json={"saveHistory": True, "speechEnabled": True,
                                                           "speechVoice": "asad", "speechRate": 1.2}).is_success
    assert client.put(ROOT + "/users/me/consents/sentence", json={"allowed": True}).is_success
    retried = finalize(client, second, "en")
    assert retried.json()["status"] == "generated"
    assert client.get(ROOT + "/history").json()["items"] == []
    workflow = client.post(ROOT + f"/recognition/sessions/{second['id']}/undo",
                           json={"revision": second["revision"]}).json()
    result = finalize(client, workflow, "ur")
    assert result.json()["status"] == "generated"
    assert finalize(client, workflow, "ur").json() == result.json()
    assert app.state.sentence_service.calls == [(["WATER", "WATER"], "en"), (["WATER"], "ur")]
    records = client.get(ROOT + "/history").json()["items"]
    assert len(records) == 1 and records[0]["source"] == "dev"
    speech = {"workflowId": workflow["id"], "revision": workflow["revision"], "language": "ur", "output": "sentence"}
    assert client.post(ROOT + "/speech/tts", json=speech).status_code == 403
    assert client.put(ROOT + "/users/me/consents/speech", json={"allowed": True}).is_success
    assert client.post(ROOT + "/speech/tts", json=speech).content == b"mock-audio"
    assert app.state.speech_service.calls == [(result.json()["text"], "ur", "asad", 1.2)]
    assert client.delete(ROOT + "/history/" + records[0]["id"]).status_code == 204
    finalize(client, workflow, "ur")
    assert not client.get(ROOT + "/history").json()["items"]


@pytest.mark.skipif(not os.getenv("SSP_TEST_MONGO_URI"), reason="Requires MongoDB finalization transaction.")
def test_provider_failure_and_stale_result(account, database):
    app, client = account
    client.put(ROOT + "/users/me/consents/sentence", json={"allowed": True})
    first = add(client, create(client), "WATER").json()
    app.state.sentence_service.failure = True
    assert finalize(client, first).json()["status"] == "unavailable"
    app.state.sentence_service.failure = False
    assert finalize(client, first).json()["status"] == "generated"
    unknown = add(client, create(client), "UNKNOWN-FIXTURE").json()
    assert finalize(client, unknown).json()["status"] == "uncertain"
    current = add(client, create(client), "WANT").json()

    def stale(glosses, lang):
        database.workflows.update_one({"_id": current["id"]}, {"$inc": {"revision": 1}})
        return Sentence(status="generated", sentence="Stale fixture.")

    app.state.sentence_service.generate = stale
    assert finalize(client, current).status_code == 409


@pytest.mark.skipif(not os.getenv("SSP_TEST_MONGO_URI"), reason="Requires MongoDB history transaction.")
def test_isolation_expiration_and_role_guards(account, database):
    app, client = account
    item = add(client, create(client), "HELLO").json()
    assert client.get(ROOT + "/admin/users").status_code == 403
    client.patch(ROOT + "/users/me/settings", json={"saveHistory": True})
    finalize(client, item)
    record = client.get(ROOT + "/history").json()["items"][0]["id"]
    with TestClient(app, headers={"Origin": ORIGIN}) as second:
        assert register(second, "second@example.org").is_success
        login(second, "second@example.org")
        assert second.get(ROOT + "/history").json()["items"] == []
        assert second.delete(ROOT + "/history/" + record).status_code == 404
        assert second.post(ROOT + "/feedback", json={"category": "general", "message": "test",
                                                    "sessionId": item["id"]}).status_code == 404
        assert finalize(second, item).status_code == 409
    assert client.post(ROOT + "/feedback", json={"category": "general", "message": "test",
                                                "sessionId": item["id"]}).is_success
    database.workflows.update_one({"_id": item["id"]}, {"$set": {"expiresAt": now() - timedelta(seconds=1)}})
    assert finalize(client, item).status_code == 409
    database.sessions.update_many({}, {"$set": {"lastSeen": now() - timedelta(hours=2)}})
    assert client.get(ROOT + "/auth/me").status_code == 401


@pytest.mark.skipif(not os.getenv("SSP_TEST_MONGO_URI"), reason="Requires MongoDB recovery transaction.")
def test_temporary_password_is_single_use_and_restricts_routes(account, database):
    _, client = account
    temporary = "Temporary credential 01"
    database.users.update_one({"email": "member@example.org"}, {
        "$set": {"recovery": {"hash": hasher.hash(temporary), "used": False,
                              "expiresAt": now() + timedelta(minutes=10)}}, "$inc": {"authVersion": 1},
    })
    assert client.get(ROOT + "/auth/me").status_code == 401
    recovered = login(client, "member@example.org", temporary)
    assert recovered.json()["user"]["mustChangePassword"] is True
    assert client.get(ROOT + "/history").status_code == 403
    assert login(client, "member@example.org", temporary).status_code == 401
    changed = client.post(ROOT + "/auth/change-password",
                          json={"currentPassword": temporary, "newPassword": "New account password 02"})
    assert changed.json()["user"]["mustChangePassword"] is False
    client.headers["X-CSRF-Token"] = changed.json()["csrfToken"]
    assert client.get(ROOT + "/history").status_code == 200


def test_login_lockout_and_wrong_origin(database):
    app = application(database, login_limit=2)
    with TestClient(app, headers={"Origin": ORIGIN}) as client:
        assert register(client, "test@example.org").is_success
        assert client.post(ROOT + "/auth/login", headers={"Origin": "https://invalid.example"},
                           json={"email": "test@example.org", "password": PASSWORD}).status_code == 403
        assert login(client, "test@example.org", "wrong").status_code == 401
        assert login(client, "test@example.org", "wrong").status_code == 401
        assert login(client, "test@example.org").status_code == 429


def test_production_disables_simulation_and_sets_secure_cookie(database):
    origin = "https://localhost"
    app = create_app(Config(environment="production", origin=origin, dev_simulation=True), database)
    with TestClient(app, headers={"Origin": origin}, base_url=origin) as client:
        assert register(client, "test@example.org").is_success
        response = login(client, "test@example.org")
        assert "__Host-ssp-session=" in response.headers["set-cookie"]
        assert "Secure" in response.headers["set-cookie"]
        assert client.get(ROOT + "/recognition/dev").json() == {"enabled": False}
        assert client.post(ROOT + "/recognition/sessions").status_code == 404


def test_google_state_onboarding_collision_and_linking(database, monkeypatch):
    app = application(database, google_client_id="test-id", google_client_secret="test-secret")
    with TestClient(app, headers={"Origin": ORIGIN}, follow_redirects=False) as client:
        assert client.get(ROOT + "/auth/google/status").json() == {"available": True, "origin": ORIGIN}
        assert client.post(ROOT + "/auth/google/start", headers={"Origin": "http://localhost:5174"}).status_code == 403

        def flow(path, email, subject, link_password=None, wrong_nonce=False):
            started = client.post(ROOT + "/auth/google/" + path,
                                  json={"password": link_password} if link_password else None)
            assert started.is_success
            query = parse_qs(urlparse(started.json()["url"]).query)
            assert query["code_challenge_method"] == ["S256"]
            assert query["scope"] == ["openid email profile"]
            monkeypatch.setattr(google_oidc, "google_claims", lambda *_: {
                "sub": subject, "email": email, "email_verified": True,
                "nonce": "wrong" if wrong_nonce else query["nonce"][0]
            })
            callback = ROOT + "/auth/google/callback"
            assert client.get(callback, params={"state": "invalid", "code": "mock"}).headers["location"].endswith("failed")
            # Start again after the browser clears the invalid attempt cookie.
            started = client.post(ROOT + "/auth/google/" + path,
                                  json={"password": link_password} if link_password else None)
            query = parse_qs(urlparse(started.json()["url"]).query)
            params = {"state": query["state"][0], "code": "mock"}
            result = client.get(callback, params=params)
            assert client.get(callback, params=params).headers["location"].endswith("failed")
            return result.headers["location"]

        assert flow("start", "new@example.org", "google-new", wrong_nonce=True).endswith("failed")
        assert flow("start", "new@example.org", "google-new") == "/app/onboarding"
        client.headers["X-CSRF-Token"] = client.get(ROOT + "/auth/me").json()["csrfToken"]
        assert client.get(ROOT + "/history").status_code == 403
        assert client.post(ROOT + "/auth/onboarding", json={"profile": "deaf"}).is_success
        assert flow("start", "new@example.org", "google-new") == "/app"
        assert register(client, "existing@example.org").is_success
        assert flow("start", "existing@example.org", "google-existing").endswith("collision")
        assert login(client, "existing@example.org").is_success
        assert flow("link", "existing@example.org", "google-existing", PASSWORD).endswith("linked")
        assert client.get(ROOT + "/auth/me").json()["user"]["googleLinked"]
        assert database.users.count_documents({}) == 2
        assert database.users.find_one({"googleSubject": "google-new"})["lastLoginAt"]
        database.users.update_one({"googleSubject": "google-new"}, {"$set": {"suspendedAt": now()}})
        assert flow("start", "new@example.org", "google-new").endswith("failed")


def test_session_rotation_and_successful_logins_do_not_lock_account(database):
    app = application(database, login_limit=2)
    with TestClient(app, headers={"Origin": ORIGIN}) as client:
        assert register(client, "rotation@example.org").is_success
        first = login(client, "rotation@example.org")
        first_csrf = first.json()["csrfToken"]
        for _ in range(3):
            assert login(client, "rotation@example.org").is_success
        changed = client.get(ROOT + "/history", headers={"X-CSRF-Token": first_csrf})
        assert changed.status_code == 403
        assert changed.headers["X-Session-Changed"] == "true"
        assert client.get(ROOT + "/history").status_code == 200
        database.sessions.update_many({}, {"$set": {"expiresAt": now() - timedelta(seconds=1)}})
        assert client.get(ROOT + "/auth/me").status_code == 401

@pytest.mark.skipif(not os.getenv("SSP_TEST_MONGO_URI"), reason="Requires MongoDB finalization transaction.")
def test_groq_requires_its_own_consent_and_preserves_limited_sequence(database, monkeypatch):
    monkeypatch.setenv("SSP_LLM_PROVIDER", "groq")
    app = create_app(Config(environment="development", origin=ORIGIN, dev_simulation=True), database)
    calls = []

    def mock_generate(glosses, language):
        calls.append((glosses, language))
        if len(calls) == 1:
            raise ProviderRateLimited
        return Sentence(status="generated", sentence="مجھے پانی چاہیے۔")

    monkeypatch.setattr(app.state.sentence_service, "generate", mock_generate)
    with TestClient(app, headers={"Origin": ORIGIN}) as client:
        assert register(client, "groq@example.org").is_success
        assert login(client, "groq@example.org").is_success
        assert client.get(ROOT + "/users/me/settings").json()["sentenceConsentService"] == "sentenceGroq"
        workflow = add(client, create(client), "WATER").json()
        assert client.put(ROOT + "/users/me/consents/sentence", json={"allowed": True}).is_success
        assert finalize(client, workflow, "ur").json()["status"] == "consent_required"
        assert not calls
        assert client.put(ROOT + "/users/me/consents/sentenceGroq", json={"allowed": True}).is_success
        limited = finalize(client, workflow, "ur").json()
        assert limited["status"] == "rate_limited" and limited["text"] == ""
        assert finalize(client, workflow, "ur").json()["status"] == "rate_limited"
        assert calls == [(["WATER"], "ur")]
        database.workflows.update_one({"_id": workflow["id"]}, {
            "$set": {"result.retryAt": now() - timedelta(seconds=1)},
        })
        assert finalize(client, workflow, "ur").json()["status"] == "generated"
        assert calls == [(["WATER"], "ur"), (["WATER"], "ur")]
