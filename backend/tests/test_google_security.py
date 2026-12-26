from base64 import urlsafe_b64encode
from hashlib import sha256
from json import dumps
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from google.auth import crypt, jwt
import httpx
import pytest

from backend import google_oidc
from backend.core import Config, digest, now
from test_workflows import ORIGIN, PASSWORD, ROOT, application, login, register


CLIENT_ID = "local-test-client"
CALLBACK = ROOT + "/auth/google/callback"


def signer():
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public = key.public_key().public_bytes(serialization.Encoding.PEM,
                                           serialization.PublicFormat.SubjectPublicKeyInfo).decode()
    return crypt.RSASigner(key, key_id="test-key"), public


def test_google_verifies_signed_claims_and_fixed_redirect(database, monkeypatch):
    trusted, public = signer()
    other, _ = signer()
    app = application(database, google_client_id=CLIENT_ID, google_client_secret="synthetic")
    callback_url = ORIGIN + CALLBACK
    exchange = "https://oauth2.googleapis.com/token"
    token_claims = {}
    authorization = {}
    signing_key = trusted

    def cert_request(url, method="GET"):
        assert url == "https://www.googleapis.com/oauth2/v1/certs" and method == "GET"
        return SimpleNamespace(status=200, data=dumps({"test-key": public}).encode())

    def token_exchange(url, **options):
        assert url == exchange
        data = options["data"]
        assert data["client_id"] == CLIENT_ID and data["redirect_uri"] == callback_url
        assert data["code"] == "authorization-code" and data["grant_type"] == "authorization_code"
        verifier = data["code_verifier"]
        challenge = urlsafe_b64encode(sha256(verifier.encode()).digest()).decode().rstrip("=")
        assert challenge == authorization["code_challenge"][0]
        signed = jwt.encode(signing_key, token_claims).decode()
        return httpx.Response(200, request=httpx.Request("POST", url), json={"id_token": signed})

    monkeypatch.setattr(google_oidc, "GoogleTransport", lambda: cert_request)
    monkeypatch.setattr(google_oidc.httpx, "post", token_exchange)
    with TestClient(app, headers={"Origin": ORIGIN}, follow_redirects=False) as client:
        assert client.post(ROOT + "/auth/google/start", headers={"Host": "other.example"}).status_code == 400

        def flow(**overrides):
            nonlocal authorization, token_claims
            start = client.post(ROOT + "/auth/google/start", headers={"X-Forwarded-Host": "other.example"})
            assert start.status_code == 200
            authorization = parse_qs(urlsplit(start.json()["url"]).query)
            assert authorization["redirect_uri"] == [callback_url]
            assert authorization["code_challenge_method"] == ["S256"]
            issued = int(now().timestamp())
            token_claims = {"iss": "https://accounts.google.com", "aud": CLIENT_ID, "iat": issued - 600,
                            "exp": issued + 600, "sub": "synthetic-subject", "email": "oidc@example.org",
                            "email_verified": True, "nonce": authorization["nonce"][0], **overrides}
            return client.get(CALLBACK, params={"state": authorization["state"][0], "code": "authorization-code"})

        for invalid in ({"iss": "https://other.example"}, {"aud": "other-client"}, {"azp": "other-client"},
                        {"exp": int(now().timestamp()) - 300}, {"email_verified": False},
                        {"sub": ""}, {"nonce": "different"}):
            result = flow(**invalid)
            assert result.headers["Location"] == "/login?google=failed"
            assert client.get(ROOT + "/auth/me").status_code == 401
        signing_key = other
        assert flow().headers["Location"] == "/login?google=failed"
        assert not database.users.find_one({"email": "oidc@example.org"})
        signing_key = trusted
        assert flow().headers["Location"] == "/app/onboarding"
        user = database.users.find_one({"googleSubject": "synthetic-subject"})
        assert user["loginHistory"][0]["method"] == "google"


def test_google_state_binding_and_revoked_linking_session(database, monkeypatch):
    app = application(database, google_client_id=CLIENT_ID, google_client_secret="synthetic")
    with (TestClient(app, headers={"Origin": ORIGIN}, follow_redirects=False) as primary,
          TestClient(app, headers={"Origin": ORIGIN}, follow_redirects=False) as other):
        def start(path="start"):
            response = primary.post(ROOT + "/auth/google/" + path,
                                    json={"password": PASSWORD} if path == "link" else None)
            assert response.status_code == 200
            query = parse_qs(urlsplit(response.json()["url"]).query)
            return query["state"][0], query["nonce"][0]

        def finish(client, state):
            return client.get(CALLBACK, params={"state": state, "code": "authorization-code"}).headers["Location"]

        state, nonce = start()
        for client in (other, primary):
            if client is primary:
                database.oauth_states.update_one({"_id": digest(state)}, {"$set": {"expiresAt": now()}})
            assert finish(client, state) == "/login?google=failed"

        assert register(primary, "member@example.org").is_success
        assert login(primary, "member@example.org").is_success
        assert login(other, "member@example.org").is_success
        assert primary.post(ROOT + "/auth/google/link", json={"password": "incorrect"}).status_code == 401
        state, nonce = start("link")
        monkeypatch.setattr(google_oidc, "google_claims", lambda *_: {
            "sub": "synthetic-subject", "email": "different@example.org", "email_verified": True, "nonce": nonce,
        })
        assert finish(primary, state) == "/app/profile?google=failed"
        state, nonce = start("link")
        monkeypatch.setattr(google_oidc, "google_claims", lambda *_: {
            "sub": "synthetic-subject", "email": "member@example.org", "email_verified": True, "nonce": nonce,
        })
        sessions = other.get(ROOT + "/auth/sessions").json()["devices"]
        remote = next(device for device in sessions if not device["current"])
        assert other.delete(ROOT + "/auth/sessions/" + remote["id"]).status_code == 204
        assert finish(primary, state) == "/app/profile?google=failed"
        assert not database.users.find_one({"email": "member@example.org"}).get("googleSubject")


def test_google_timeout_consumes_state_and_clears_verifier(database, monkeypatch):
    calls = []

    def unavailable(url, **options):
        calls.append((url, options["timeout"]))
        raise httpx.ReadTimeout("synthetic-provider-error")

    monkeypatch.setattr(google_oidc.httpx, "post", unavailable)
    app = application(database, google_client_id=CLIENT_ID, google_client_secret="synthetic")
    with TestClient(app, headers={"Origin": ORIGIN}, follow_redirects=False) as client:
        started = client.post(ROOT + "/auth/google/start")
        state = parse_qs(urlsplit(started.json()["url"]).query)["state"][0]
        cookie_name = google_oidc.cookie_key(app.state.config)
        verifier = client.cookies.get(cookie_name)
        query = {"state": state, "code": "authorization-code"}
        reply = client.get(CALLBACK, params=query)
        assert reply.headers["Location"] == "/login?google=failed"
        assert "Max-Age=0" in reply.headers["Set-Cookie"] and client.cookies.get(cookie_name) is None
        assert "synthetic-provider-error" not in reply.text
        assert database.oauth_states.find_one({"_id": digest(state)}) is None
        assert client.get(CALLBACK, params=query, headers={"Cookie": f"{cookie_name}={verifier}"}).status_code == 303
        assert len(calls) == 1 and calls[0][0] == "https://oauth2.googleapis.com/token"
        assert database.users.count_documents({}) == 0


@pytest.mark.parametrize("origin", ["https://example.org/", "https://example.org?x=1", "https://example.org#next",
                                     "https://user@example.org", "https://example.org:99999", "http://example.org"])
def test_production_origin_requires_an_unambiguous_https_origin(origin):
    with pytest.raises(ValueError):
        Config(environment="production", origin=origin)
