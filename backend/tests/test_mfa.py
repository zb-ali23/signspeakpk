from base64 import b64decode
from datetime import datetime, timedelta, timezone
import os
from secrets import token_urlsafe
from urllib.parse import parse_qs, urlsplit

from fastapi import HTTPException
from fastapi.testclient import TestClient
import pyotp
import pytest

from backend import google_oidc, identity, mfa
from backend.core import digest, hasher, now
from test_workflows import ORIGIN, PASSWORD, ROOT, account, application, login, register  # noqa: F401


MFA = ROOT + "/auth/mfa"
pytestmark = pytest.mark.skipif(not os.getenv("SSP_TEST_MONGO_URI"), reason="Requires MongoDB MFA transactions.")


def test_rfc6238_sha1_reference_and_clock_window():
    reference_key = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
    timestamp = datetime.fromtimestamp(59, tz=timezone.utc)
    # RFC 6238 Appendix B at t=59 uses eight digits. The six-digit form is its low six digits.
    assert mfa.matching_step(reference_key, "287082", timestamp) == 1
    assert mfa.matching_step(reference_key, "287082", timestamp + timedelta(seconds=30)) == 1
    assert mfa.matching_step(reference_key, "287082", timestamp + timedelta(seconds=60)) is None


def accept(client, response):
    assert response.status_code == 200
    data = response.json()
    client.headers["X-CSRF-Token"] = data["csrfToken"]
    return data


def code_at(secret, timestamp):
    return pyotp.TOTP(secret).at(timestamp)


def enroll(client, timestamp, **proof):
    setup = client.post(MFA + "/enroll", json=proof)
    assert setup.status_code == 200
    data = setup.json()
    confirm = {"enrollmentId": data["enrollmentId"], "code": code_at(data["setupKey"], timestamp)}
    result = accept(client, client.post(MFA + "/confirm", json=confirm))
    return data, result


def test_optional_enrollment_encryption_replay_and_session_revocation(account, database, monkeypatch):
    app, client = account
    timestamp = now()
    monkeypatch.setattr(mfa, "now", lambda: timestamp)
    with TestClient(app, headers={"Origin": ORIGIN}) as other:
        assert login(other, "member@example.org").is_success
        assert client.post(MFA + "/enroll", json={"password": "wrong"}).status_code == 401
        data, result = enroll(client, timestamp, password=PASSWORD)
        assert b"<svg" in b64decode(data["qrSvg"])
        assert result["user"]["mfaEnabled"] and not result["user"]["mfaRequired"]
        assert len(set(result["recoveryCodes"])) == 8
        stored = database.users.find_one({"email": "member@example.org"})["mfa"]
        assert data["setupKey"] not in repr(stored)
        assert stored["recoveryHashes"] == [digest(value) for value in result["recoveryCodes"]]
        assert all(value not in repr(stored) for value in result["recoveryCodes"])
        assert other.get(ROOT + "/auth/me").status_code == 401
        assert other.post(MFA + "/verify", json={"code": code_at(data["setupKey"], timestamp)}).status_code == 401
        pending = login(other, "member@example.org")
        assert pending.json()["user"]["mfaRequired"] and "Max-Age=300" in pending.headers["Set-Cookie"]
        assert other.get(ROOT + "/auth/sessions").status_code == 403
        assert other.post(MFA + "/disable", json={"password": PASSWORD}).status_code == 403
        assert other.post(MFA + "/verify", json={"code": "invalid"}).status_code == 401
        assert other.post(MFA + "/verify", json={"code": code_at(data["setupKey"], timestamp)}).status_code == 401
        timestamp += timedelta(seconds=90)
        old_cookie = other.cookies.get(app.state.config.cookie)
        verified = accept(other, other.post(MFA + "/verify", json={"code": code_at(data["setupKey"], timestamp)}))
        assert not verified["user"]["mfaRequired"]
        assert other.cookies.get(app.state.config.cookie) != old_cookie
        assert other.get(ROOT + "/auth/sessions").status_code == 200
        assert other.get(ROOT + "/auth/me", headers={"Cookie": f"{app.state.config.cookie}={old_cookie}"}).status_code == 401


def test_recovery_code_single_use_and_reauthenticated_disable(account, database, monkeypatch):
    app, client = account
    _, enabled = enroll(client, now(), password=PASSWORD)
    backup = enabled["recoveryCodes"][0]
    with TestClient(app, headers={"Origin": ORIGIN}) as other:
        assert login(other, "member@example.org").json()["user"]["mfaRequired"]
        with monkeypatch.context() as interrupted:
            def fail_session(*args, **kwargs):
                raise HTTPException(503, "Synthetic session write failure")

            interrupted.setattr(mfa, "persist_session", fail_session)
            assert other.post(MFA + "/verify", json={"code": backup}).status_code == 503
        assert other.get(ROOT + "/auth/me").json()["user"]["mfaRequired"]
        assert digest(backup) in database.users.find_one({"email": "member@example.org"})["mfa"]["recoveryHashes"]
        accept(other, other.post(MFA + "/verify", json={"code": backup}))
        assert digest(backup) not in database.users.find_one({"email": "member@example.org"})["mfa"]["recoveryHashes"]
        assert login(client, "member@example.org").json()["user"]["mfaRequired"]
        assert client.post(MFA + "/verify", json={"code": backup}).status_code == 401
        assert other.post(MFA + "/disable", json={"password": "wrong"}).status_code == 401
        disabled = accept(other, other.post(MFA + "/disable", json={"password": PASSWORD}))
        assert not disabled["user"]["mfaEnabled"]
        assert not database.users.find_one({"email": "member@example.org"}).get("mfa")
        assert client.get(ROOT + "/auth/me").status_code == 401
        assert not login(client, "member@example.org").json()["user"]["mfaRequired"]


def test_admin_migration_recovery_and_no_bypass(account, database, monkeypatch):
    app, client = account
    timestamp = now()
    monkeypatch.setattr(mfa, "now", lambda: timestamp)
    monkeypatch.setattr(identity, "now", lambda: timestamp)
    database.users.update_one({"email": "member@example.org"}, {"$set": {"role": "admin"}})
    assert client.get(ROOT + "/admin/overview").status_code == 403
    expired = mfa.issue_admin_grant(database, "member@example.org")
    database.users.update_one({"email": "member@example.org"}, {"$set": {"mfaGrant.expiresAt": timestamp}})
    assert client.post(MFA + "/enroll", json={"grant": expired}).status_code == 403
    pending = login(client, "member@example.org")
    assert pending.json()["user"]["mfaRequired"] and "Max-Age=300" in pending.headers["Set-Cookie"]
    assert client.get(ROOT + "/admin/overview").status_code == 403
    assert client.post(MFA + "/enroll", json={}).status_code == 403
    assert client.post(MFA + "/enroll", json={"grant": expired}).status_code == 403
    grant = mfa.issue_admin_grant(database, "member@example.org")
    _, enabled = enroll(client, timestamp, grant=grant)
    assert client.get(ROOT + "/admin/overview").status_code == 200
    assert client.post(MFA + "/disable", json={"password": PASSWORD}).status_code == 403
    assert not database.users.find_one({"email": "member@example.org"}).get("mfaGrant")
    assert login(client, "member@example.org").json()["user"]["mfaRequired"]
    assert client.post(MFA + "/enroll", json={"grant": grant}).status_code == 403
    timestamp += timedelta(seconds=301)
    assert login(client, "member@example.org").json()["user"]["mfaRequired"]
    replacement = mfa.issue_admin_grant(database, "member@example.org")
    _, newer = enroll(client, timestamp, grant=replacement)
    assert set(newer["recoveryCodes"]).isdisjoint(enabled["recoveryCodes"])
    with TestClient(app, headers={"Origin": ORIGIN}) as other:
        assert login(other, "member@example.org").json()["user"]["mfaRequired"]
        assert other.post(MFA + "/verify", json={"code": enabled["recoveryCodes"][0]}).status_code == 401
        assert other.get(ROOT + "/admin/overview").status_code == 403
        accept(other, other.post(MFA + "/verify", json={"code": newer["recoveryCodes"][0]}))
        assert other.get(ROOT + "/admin/overview").status_code == 200


def test_setup_challenge_expiry_attempt_limits_and_missing_keys(database):
    app = application(database, mfa_encryption_keys="")
    with TestClient(app, headers={"Origin": ORIGIN}) as client:
        assert register(client, "member@example.org").is_success
        assert login(client, "member@example.org").is_success
        assert client.post(MFA + "/enroll", json={"password": PASSWORD}).status_code == 503
        assert not database.mfa_enrollments.find_one()
    app = application(database)
    with TestClient(app, headers={"Origin": ORIGIN}) as client:
        assert login(client, "member@example.org").is_success
        data = client.post(MFA + "/enroll", json={"password": PASSWORD}).json()
        proof = {"enrollmentId": data["enrollmentId"], "code": code_at(data["setupKey"], now())}
        database.mfa_enrollments.update_one({"id": data["enrollmentId"]}, {"$set": {"expiresAt": now()}})
        assert client.post(MFA + "/confirm", json=proof).status_code == 400
        second = client.post(MFA + "/enroll", json={"password": PASSWORD}).json()
        enabled = accept(client, client.post(MFA + "/confirm", json={
            "enrollmentId": second["enrollmentId"], "code": code_at(second["setupKey"], now())}))
        assert client.post(MFA + "/confirm", json=proof).status_code == 400
        assert login(client, "member@example.org").json()["user"]["mfaRequired"]
        for _ in range(5):
            assert client.post(MFA + "/verify", json={"code": "bad-code"}).status_code == 401
        assert client.post(MFA + "/verify", json={"code": enabled["recoveryCodes"][0]}).status_code == 429
        database.sessions.update_one({"mfaPending": True}, {"$set": {"expiresAt": now()}})
        assert client.post(MFA + "/verify", json={"code": enabled["recoveryCodes"][0]}).status_code == 401


def test_google_only_account_enrollment_login_and_reauthentication(database, monkeypatch):
    app = application(database, google_client_id="test-id", google_client_secret="synthetic")
    with TestClient(app, headers={"Origin": ORIGIN}, follow_redirects=False) as client:
        def google_login():
            start = client.post(ROOT + "/auth/google/start").json()["url"]
            query = parse_qs(urlsplit(start).query)
            monkeypatch.setattr(google_oidc, "google_claims", lambda *_: {
                "sub": "google-mfa", "email": "google-mfa@example.org", "email_verified": True, "nonce": query["nonce"][0],
            })
            callback = client.get(ROOT + "/auth/google/callback", params={"state": query["state"][0], "code": "mock"})
            assert callback.status_code == 303
            return accept(client, client.get(ROOT + "/auth/me"))

        assert not google_login()["user"]["hasPassword"]
        accept(client, client.post(ROOT + "/auth/onboarding", json={"profile": "deaf"}))
        _, enabled = enroll(client, now())
        assert google_login()["user"]["mfaRequired"]
        assert client.get(ROOT + "/history").status_code == 403
        accept(client, client.post(MFA + "/verify", json={"code": enabled["recoveryCodes"][0]}))
        database.sessions.update_one({"_id": digest(client.cookies.get(app.state.config.cookie))},
                                     {"$set": {"primaryAt": now() - timedelta(minutes=6)}})
        assert client.post(MFA + "/disable", json={}).status_code == 403
        assert google_login()["user"]["mfaRequired"]
        accept(client, client.post(MFA + "/verify", json={"code": enabled["recoveryCodes"][1]}))
        assert not accept(client, client.post(MFA + "/disable", json={}))["user"]["mfaEnabled"]


def test_temporary_password_does_not_bypass_or_consume_mfa_early(account, database):
    _, client = account
    _, enabled = enroll(client, now(), password=PASSWORD)
    temporary = "Synthetic temporary password"
    database.users.update_one({"email": "member@example.org"}, {
        "$inc": {"authVersion": 1}, "$set": {"recovery": {"hash": hasher.hash(temporary), "used": False,
                                                            "expiresAt": now() + timedelta(minutes=10)}},
    })
    assert login(client, "member@example.org", temporary).json()["user"]["mfaRequired"]
    assert client.post(MFA + "/verify", json={"code": "incorrect"}).status_code == 401
    assert not database.users.find_one({"email": "member@example.org"})["recovery"]["used"]
    verified = accept(client, client.post(MFA + "/verify", json={"code": enabled["recoveryCodes"][0]}))
    assert verified["user"]["mustChangePassword"] and not verified["user"]["mfaRequired"]
    assert login(client, "member@example.org", temporary).status_code == 401
    changed = accept(client, client.post(ROOT + "/auth/change-password", json={"currentPassword": temporary,
                                                                                "newPassword": "A new permanent passphrase"}))
    assert changed["user"]["mfaEnabled"] and not changed["user"]["mfaRequired"]


def test_password_reset_preserves_enrolled_factor(account, database):
    _, client = account
    _, enabled = enroll(client, now(), password=PASSWORD)
    user = database.users.find_one({"email": "member@example.org"})
    token = token_urlsafe(32)
    database.users.update_one({"_id": user["_id"]}, {"$set": {"passwordReset": {
        "hash": digest(token), "expiresAt": now() + timedelta(minutes=5),
        "authVersion": user["authVersion"], "issuer": "test-actor",
    }}})
    new_password = "a permanent synthetic recovery passphrase"
    assert client.post(ROOT + "/auth/reset-password", json={"token": token, "newPassword": new_password}).status_code == 200
    assert client.get(ROOT + "/auth/me").status_code == 401
    assert login(client, "member@example.org", new_password).json()["user"]["mfaRequired"]
    assert client.get(ROOT + "/history").status_code == 403
    accept(client, client.post(MFA + "/verify", json={"code": enabled["recoveryCodes"][0]}))
    assert client.get(ROOT + "/history").status_code == 200
