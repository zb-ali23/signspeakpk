import os
from dataclasses import replace
from datetime import timedelta
from urllib.parse import parse_qs, urlsplit

from fastapi.testclient import TestClient
import pytest

from backend import google_oidc
from backend.core import digest, now
from test_admin import PROOF, setup_admin
from test_workflows import ORIGIN, ROOT, account, login, register  # noqa: F401

pytestmark = pytest.mark.skipif(not os.getenv("SSP_TEST_MONGO_URI"), reason="Requires MongoDB replica set.")


def test_deactivation_restoration_and_confirmed_deletion(account, database, monkeypatch):
    app, actor, actor_id, target = setup_admin(account, database)
    app.state.config = replace(app.state.config, google_client_id="fixture", google_client_secret="fixture")
    target_path = ROOT + f"/admin/users/{target}"
    delete_proof = {**PROOF, "confirmEmail": "target@example.org"}
    assert actor.patch(ROOT + f"/admin/users/{actor_id}/activation", json={**PROOF, "deactivated": True}).status_code == 409
    assert actor.request("DELETE", target_path, json=delete_proof).status_code == 409
    database.users.update_one({"_id": target}, {"$set": {"googleSubject": "linked-target"}})
    with TestClient(app, headers={"Origin": ORIGIN}, follow_redirects=False) as member:
        assert login(member, "target@example.org").is_success
        assert member.patch(target_path + "/activation", json={**PROOF, "deactivated": True}).status_code == 403
        assert member.request("DELETE", target_path, json=delete_proof).status_code == 403
        assert member.post(ROOT + "/feedback", json={"category": "general", "message": "synthetic feedback"}).is_success
        assert actor.patch(target_path + "/status", json={**PROOF, "suspended": True}).is_success
        assert actor.patch(target_path + "/activation", json={**PROOF, "deactivated": True}).is_success
        assert member.get(ROOT + "/auth/me").status_code == 401
        assert login(member, "target@example.org").status_code == 401
        start = member.post(ROOT + "/auth/google/start").json()["url"]
        query = parse_qs(urlsplit(start).query)
        monkeypatch.setattr(google_oidc, "google_claims", lambda *_: {"email": "target@example.org",
                            "email_verified": True, "sub": "linked-target", "nonce": query["nonce"][0]})
        failed = member.get(ROOT + "/auth/google/callback", params={"state": query["state"][0], "code": "fixture"})
        assert failed.headers["Location"] == "/login?google=failed"
        assert actor.post(target_path + "/reset-link", json=PROOF).status_code == 409
        assert actor.get(ROOT + "/admin/users", params={"status": "deactivated"}).json()["items"][0]["id"] == target
        assert actor.patch(target_path + "/activation", json={**PROOF, "deactivated": False}).is_success
        assert login(member, "target@example.org").status_code == 401  # A separate suspension remains in effect.
        assert actor.patch(target_path + "/status", json={**PROOF, "suspended": False}).is_success
        assert login(member, "target@example.org").is_success
        assert actor.patch(target_path + "/activation", json={**PROOF, "deactivated": True}).is_success
        for name in ("workflows", "history", "mfa_enrollments"):
            database[name].insert_one({"_id": f"fixture-{name}", "userId": target, "expiresAt": now() + timedelta(minutes=5)})
        database.history_receipts.insert_one({"_id": f"{target}:fixture", "expiresAt": now() + timedelta(minutes=5)})
        database.oauth_states.insert_one({"_id": "related-oauth", "link": {"userId": target}, "expiresAt": now() + timedelta(minutes=5)})
        database.pending_registrations.insert_one({"_id": "old-registration", "account": {"email": "target@example.org"},
                                                   "expiresAt": now() + timedelta(minutes=5)})
        assert actor.request("DELETE", target_path, json={**delete_proof, "confirm": False}).status_code == 422
        assert actor.request("DELETE", target_path, json={**delete_proof, "confirmEmail": "wrong@example.org"}).status_code == 422
        assert actor.request("DELETE", target_path, json=delete_proof).status_code == 200
        assert member.get(ROOT + "/auth/me").status_code == 401
        assert not database.users.find_one({"_id": target})
        assert database.users.find_one({"_id": actor_id})
        for name in ("sessions", "workflows", "history", "feedback", "mfa_enrollments"):
            assert not database[name].find_one({"userId": target})
        assert not database.history_receipts.find_one({"_id": f"{target}:fixture"})
        assert not database.oauth_states.find_one({"_id": "related-oauth"})
        assert not database.pending_registrations.find_one({"_id": "old-registration"})
        assert database.audit.find_one({"target": target, "action": "account permanently deleted"})
        assert register(member, "target@example.org").is_success
        replacement = database.users.find_one({"email": "target@example.org"})
        assert replacement["_id"] != target and replacement["role"] == "user" and "googleSubject" not in replacement


def test_privileged_session_deadlines(account, database):
    app, client, actor, _ = setup_admin(account, database)
    key = digest(client.cookies.get(app.state.config.cookie))
    row = database.sessions.find_one({"_id": key})
    assert row["idleWindow"] == 600 and row["expiresAt"] - row["createdAt"] == timedelta(hours=2)
    assert row["mfaVerified"] and not row["remembered"]
    database.sessions.update_one({"_id": key}, {"$set": {"lastSeen": now() - timedelta(minutes=11), "idleWindow": 1800}})
    assert client.get(ROOT + "/admin/overview").status_code == 401
    database.sessions.update_one({"_id": key}, {"$set": {"lastSeen": now(), "createdAt": now() - timedelta(hours=3),
                                                       "expiresAt": now() + timedelta(hours=8)}})
    assert client.get(ROOT + "/auth/me").status_code == 401
    assert database.users.find_one({"_id": actor})["role"] == "admin"


def test_privileged_change_alert_is_deduplicated(account, database, account_mail_sender, caplog):
    app, actor, _, target = setup_admin(account, database)
    app.state.config = replace(app.state.config, security_alert_email="alerts@example.org")
    account_mail_sender.reset_mock()
    with caplog.at_level("INFO", logger="backend.security_audit"):
        assert actor.patch(ROOT + f"/admin/users/{target}/status", json={**PROOF, "suspended": True}).is_success
        assert actor.patch(ROOT + f"/admin/users/{target}/status", json={**PROOF, "suspended": True}).is_success
        assert actor.patch(ROOT + f"/admin/users/{target}/status", json={**PROOF, "suspended": False}).is_success
    assert caplog.text.count('"privileged_change_committed"') == 2
    assert caplog.text.count('"privileged_change_alert"') == 1
    assert [call.args[1] for call in account_mail_sender.call_args_list].count("alerts@example.org") == 1
    assert "target@example.org" not in caplog.text


def test_suspicious_access_alert_and_audit_integrity(account, database, account_mail_sender):
    app, actor, _, target = setup_admin(account, database)
    app.state.config = replace(app.state.config, security_alert_email="alerts@example.org")
    account_mail_sender.reset_mock()
    with TestClient(app, headers={"Origin": ORIGIN}) as member:
        assert login(member, "target@example.org").is_success
        for _ in range(6):
            assert member.get(ROOT + "/admin/audit").status_code == 403
    alerts = list(database.audit.find({"actor": target, "result": "alert"}))
    assert len(alerts) == 1
    assert account_mail_sender.call_count == 1 and account_mail_sender.call_args.args[1] == "alerts@example.org"
    entry = next(row for row in actor.get(ROOT + "/admin/audit").json()["items"] if row["id"] == alerts[0]["_id"])
    assert entry["integrity"] == "verified" and "seal" not in entry
    database.audit.update_one({"_id": entry["id"]}, {"$set": {"action": "tampered fixture"}})
    damaged = next(row for row in actor.get(ROOT + "/admin/audit").json()["items"] if row["id"] == entry["id"])
    assert damaged["integrity"] == "invalid" and "tampered fixture" not in repr(damaged)
    database.audit.update_one({"_id": entry["id"]}, {"$unset": {"seal": ""}})
    assert any(row["id"] == entry["id"] and row["integrity"] == "invalid"
               for row in actor.get(ROOT + "/admin/audit").json()["items"])
