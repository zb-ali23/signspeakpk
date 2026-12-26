from datetime import timedelta
from secrets import token_urlsafe

from argon2 import PasswordHasher, Type
from fastapi.testclient import TestClient
import httpx

from backend import identity, password_policy
from backend.core import digest, hasher, now
from test_workflows import ORIGIN, PASSWORD, ROOT, account, application, login  # noqa: F401


PASSPHRASE = "four words with room to spare"
SIGNUP = {"name": "Test account", "email": " Example@Example.org ", "password": PASSPHRASE,
          "confirmation": PASSPHRASE, "communicationProfile": "deaf"}


def latest_token(sender):
    return sender.call_args.args[-1].split("/verify-email#", 1)[1].splitlines()[0]


def test_email_verification_proves_mailbox_and_original_password(database, account_mail_sender):
    with TestClient(application(database), headers={"Origin": ORIGIN}) as client:
        accepted = client.post(ROOT + "/auth/register", json=SIGNUP)
        assert (accepted.status_code, accepted.json()) == (201, {"ok": True})
        assert account_mail_sender.call_args.args[1] == "example@example.org"
        token = latest_token(account_mail_sender)
        pending = database.pending_registrations.find_one({"_id": digest(token)})
        assert pending and token not in repr(pending) and PASSPHRASE not in repr(pending)
        assert not database.users.find_one({"email": "example@example.org"})
        assert login(client, "Example@example.org", PASSPHRASE).status_code == 401
        verify = ROOT + "/auth/verify-email"
        wrong = client.post(verify, json={"token": token, "password": "wrong"})
        unknown = client.post(verify, json={"token": token_urlsafe(32), "password": PASSPHRASE})
        assert (wrong.status_code, wrong.json()) == (unknown.status_code, unknown.json())
        assert wrong.status_code == 400
        proof = {"token": token, "password": PASSPHRASE}
        assert client.post(verify, json=proof, headers={"Origin": "https://other.example"}).status_code == 403
        assert client.post(verify, json=proof).status_code == 200
        assert client.post(verify, json=proof).status_code == 400
        assert login(client, "EXAMPLE@example.org", PASSPHRASE).is_success
        duplicate = client.post(ROOT + "/auth/register", json={**SIGNUP, "email": "EXAMPLE@EXAMPLE.ORG"})
        assert (duplicate.status_code, duplicate.json()) == (accepted.status_code, accepted.json())
        assert account_mail_sender.call_count == 1
        assert database.users.count_documents({"email": "example@example.org"}) == 1
        assert not database.pending_registrations.find_one({"_id": digest(token)})
        assert database.users.find_one({"email": "example@example.org"})["emailVerifiedAt"]


def test_unavailable_mail_and_expired_or_rate_limited_verification(database, account_mail_sender):
    with TestClient(application(database, smtp_host=""), headers={"Origin": ORIGIN}) as client:
        assert client.post(ROOT + "/auth/register", json=SIGNUP).status_code == 503
        assert not account_mail_sender.called
    with TestClient(application(database, login_limit=2), headers={"Origin": ORIGIN}) as client:
        account_mail_sender.side_effect = OSError("synthetic relay outage")
        assert client.post(ROOT + "/auth/register", json=SIGNUP).status_code == 201
        assert not database.users.find_one()
        assert not database.pending_registrations.find_one()
        account_mail_sender.side_effect = None
        assert client.post(ROOT + "/auth/register", json=SIGNUP).status_code == 201
        token = latest_token(account_mail_sender)
        database.pending_registrations.update_one({"_id": digest(token)},
                                                  {"$set": {"expiresAt": now() - timedelta(seconds=1)}})
        data = {"token": token, "password": PASSPHRASE}
        assert client.post(ROOT + "/auth/verify-email", json=data).status_code == 400
        assert client.post(ROOT + "/auth/verify-email", json=data).status_code == 400
        limited = client.post(ROOT + "/auth/verify-email", json=data)
        assert limited.status_code == 429 and int(limited.headers["Retry-After"]) > 0
        assert client.post(ROOT + "/auth/register", json=SIGNUP).status_code == 429
        assert not database.users.find_one()


def test_two_pending_links_cannot_claim_the_same_normalized_email(database, account_mail_sender):
    with TestClient(application(database), headers={"Origin": ORIGIN}) as client:
        assert client.post(ROOT + "/auth/register", json=SIGNUP).status_code == 201
        first = latest_token(account_mail_sender)
        original = "another long test passphrase"
        requested = {**SIGNUP, "email": "EXAMPLE@example.org", "password": original, "confirmation": original}
        assert client.post(ROOT + "/auth/register", json=requested).status_code == 201
        second = latest_token(account_mail_sender)
        verify = ROOT + "/auth/verify-email"
        assert client.post(verify, json={"token": second, "password": original}).status_code == 200
        assert client.post(verify, json={"token": first, "password": PASSPHRASE}).status_code == 400
        assert login(client, SIGNUP["email"], original).is_success
        assert database.users.count_documents({"email": "example@example.org"}) == 1


def test_password_blocklist_uses_padded_prefix_and_fails_closed(database, password_range_lookup):
    with TestClient(application(database), headers={"Origin": ORIGIN}) as client:
        short = {**SIGNUP, "password": "Shortpass123", "confirmation": "Shortpass123"}
        assert client.post(ROOT + "/auth/register", json=short).status_code == 422
        assert not password_range_lookup.called
        prefix, suffix = password_policy.fingerprint(PASSPHRASE)
        url = f"https://api.pwnedpasswords.com/range/{prefix}"
        password_range_lookup.side_effect = None
        password_range_lookup.return_value = httpx.Response(200, request=httpx.Request("GET", url), text=f"{suffix}:7")
        assert client.post(ROOT + "/auth/register", json=SIGNUP).status_code == 422
        password_range_lookup.assert_called_once_with(url, headers={"Add-Padding": "true"}, timeout=3)
        password_range_lookup.side_effect = httpx.ConnectError("synthetic outage")
        assert client.post(ROOT + "/auth/register", json=SIGNUP).status_code == 503
        assert not database.users.find_one() and not database.pending_registrations.find_one()


def test_legacy_argon2_upgrade_and_progressive_cooldown(database, monkeypatch):
    timestamp = now()
    monkeypatch.setattr(identity, "now", lambda: timestamp)
    with TestClient(application(database, login_limit=2), headers={"Origin": ORIGIN}) as client:
        legacy = "old pass"
        encoded = PasswordHasher(time_cost=1, memory_cost=1024, parallelism=1, type=Type.I).hash(legacy)
        account = identity.new_user("Legacy user", "legacy@example.org", "hearing", passwordHash=encoded)
        database.users.insert_one(account)
        unknown = login(client, "other@example.org", "wrong")
        wrong = login(client, account["email"], "wrong")
        assert (wrong.status_code, wrong.json()) == (unknown.status_code, unknown.json())
        assert database.users.find_one({"_id": account["_id"]})["passwordHash"] == encoded
        assert login(client, account["email"], "wrong").status_code == 401
        limited = login(client, account["email"], legacy)
        assert limited.status_code == 429 and limited.headers["Retry-After"] == "5"
        timestamp += timedelta(seconds=6)
        assert login(client, account["email"], "wrong").status_code == 401
        limited = login(client, account["email"], legacy)
        assert limited.status_code == 429 and limited.headers["Retry-After"] == "10"
        timestamp += timedelta(seconds=11)
        assert login(client, account["email"], legacy).status_code == 200
        stored = database.users.find_one({"_id": account["_id"]})["passwordHash"]
        assert stored.startswith("$argon2id$") and hasher.verify(stored, legacy)
        assert not hasher.check_needs_rehash(stored)
        assert not database.login_attempts.find_one({"_id": "login-backoff:" + digest(account["email"])})


def test_change_password_revokes_old_session_and_sends_notice(account, account_mail_sender):
    app, client = account
    with TestClient(app, headers={"Origin": ORIGIN}) as other:
        assert login(other, "member@example.org").is_success
        account_mail_sender.reset_mock()
        change = ROOT + "/auth/change-password"
        assert client.post(change, json={"currentPassword": "wrong", "newPassword": PASSPHRASE}).status_code == 401
        assert not account_mail_sender.called
        original = PASSWORD
        result = client.post(change, json={"currentPassword": original, "newPassword": PASSPHRASE})
        assert result.status_code == 200
        assert other.get(ROOT + "/auth/me").status_code == 401
        assert login(other, "member@example.org", original).status_code == 401
        assert login(other, "member@example.org", PASSPHRASE).is_success
        assert account_mail_sender.call_args.args[1] == "member@example.org"
        notice = account_mail_sender.call_args.args[-1]
        assert "password was changed" in notice and PASSPHRASE not in notice
