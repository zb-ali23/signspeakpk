import os
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from backend import admin
from backend.core import now
from test_workflows import ORIGIN, PASSWORD, ROOT, account, login, register  # noqa: F401

pytestmark = pytest.mark.skipif(not os.getenv("SSP_TEST_MONGO_URI"), reason="Requires MongoDB replica set.")
PROOF = {"adminPassword": PASSWORD, "confirm": True}


def setup_admin(account, database):
    app, client = account
    assert client.get(ROOT + "/admin/overview").status_code == 403
    database.users.update_one({"email": "member@example.org"}, {"$set": {"role": "admin"}})
    assert register(client, "target@example.org").is_success
    users = {row["email"]: row for row in client.get(ROOT + "/admin/users").json()["items"]}
    return app, client, users["member@example.org"]["id"], users["target@example.org"]["id"]


def test_overview_accounts_and_admin_controls(account, database):
    app, client, actor, target = setup_admin(account, database)
    path = ROOT + f"/admin/users/{target}"
    overview = client.get(ROOT + "/admin/overview").json()
    assert overview["users"] == {"total": 2, "active": 2, "suspended": 0, "admins": 1}
    assert overview["health"]["database"] == "ok"
    assert client.get(ROOT + "/admin/users", params={"q": "TARGET", "role": "user"}).json()["total"] == 1
    assert client.put(path + "/role", json={"role": "admin"}).status_code == 422
    assert client.put(path + "/role", json={**PROOF, "adminPassword": "Incorrect", "role": "admin"}).status_code == 401
    assert client.put(ROOT + f"/admin/users/{actor}/role", json={**PROOF, "role": "user"}).status_code == 409
    assert client.patch(ROOT + f"/admin/users/{actor}/status", json={**PROOF, "suspended": True}).status_code == 409
    assert client.put(path + "/role", json={**PROOF, "role": "admin"}).is_success
    assert client.put(path + "/role", json={**PROOF, "role": "user"}).is_success
    with TestClient(app, headers={"Origin": ORIGIN}) as member:
        assert login(member, "target@example.org").is_success
        found = client.get(ROOT + "/admin/users", params={"q": "target"}).json()["items"][0]
        assert found["createdAt"] and found["lastLoginAt"]
        assert client.post(path + "/revoke-sessions", json=PROOF).is_success
        assert member.get(ROOT + "/auth/me").status_code == 401
        assert login(member, "target@example.org").is_success
        assert client.patch(path + "/status", json={**PROOF, "suspended": True}).is_success
        assert member.get(ROOT + "/auth/me").status_code == 401
        assert login(member, "target@example.org").status_code == 401
        assert client.get(ROOT + "/admin/users", params={"status": "suspended"}).json()["total"] == 1
        assert client.patch(path + "/status", json={**PROOF, "suspended": False}).is_success
        assert login(member, "target@example.org").is_success
    database.audit.update_one({"target": target}, {"$set": {"privateFixture": "sensitive-marker"}})
    records = client.get(ROOT + "/admin/audit", params={"q": "sessions", "limit": 1}).json()
    assert records["total"] == 1
    assert "sensitive-marker" not in repr(client.get(ROOT + "/admin/audit").json())


def test_reset_links_expire_are_single_use_and_preserve_google_link(account, database, monkeypatch):
    app, client, actor, target = setup_admin(account, database)
    path = ROOT + f"/admin/users/{target}/reset-link"
    database.users.update_one({"_id": target}, {"$set": {"googleSubject": "linked-fixture"}})
    sent = []
    monkeypatch.setattr(admin, "deliver_reset_link", lambda config, recipient, url: sent.append((recipient, url)))
    with TestClient(app, headers={"Origin": ORIGIN}) as member:
        assert login(member, "target@example.org").is_success
        assert client.post(ROOT + f"/admin/users/{actor}/reset-link", json=PROOF).status_code == 409
        result = client.post(path, json=PROOF)
        assert result.is_success and result.json() == {"ok": True}
        assert sent[-1][0] == "target@example.org"
        token = sent[-1][1].split("#")[1]
        assert token not in repr(database.users.find_one({"_id": target}))
        assert token not in repr(client.get(ROOT + "/admin/audit").json())
        database.users.update_one({"_id": target}, {"$set": {"passwordReset.expiresAt": now() - timedelta(seconds=1)}})
        payload = {"token": token, "newPassword": "Replacement passphrase 42"}
        reset = ROOT + "/auth/reset-password"
        assert member.post(reset, json=payload).status_code == 400
        assert client.post(path, json=PROOF).is_success
        payload["token"] = sent[-1][1].split("#")[1]
        assert member.post(reset, json=payload).is_success
        assert member.post(reset, json=payload).status_code == 400
        assert member.get(ROOT + "/auth/me").status_code == 401
        assert login(member, "target@example.org").status_code == 401
        assert login(member, "target@example.org", payload["newPassword"]).is_success
        assert database.users.find_one({"_id": target})["googleSubject"] == "linked-fixture"


def test_failed_delivery_and_rate_limited_reauthentication(account, database, monkeypatch):
    _, client, _, target = setup_admin(account, database)
    path = ROOT + f"/admin/users/{target}"

    def mail_unavailable(*_):
        raise OSError("Private infrastructure information")

    monkeypatch.setattr(admin, "deliver_reset_link", mail_unavailable)
    result = client.post(path + "/reset-link", json=PROOF)
    assert result.status_code == 503 and "Private infrastructure" not in result.text
    assert "passwordReset" not in database.users.find_one({"_id": target})
    for _ in range(5):
        assert client.post(path + "/revoke-sessions", json={**PROOF, "adminPassword": "Wrong"}).status_code == 401
    assert client.post(path + "/revoke-sessions", json=PROOF).status_code == 429

