from contextlib import ExitStack
from datetime import timedelta
from secrets import token_urlsafe

from fastapi.testclient import TestClient

from backend.app import create_app
from backend.core import Config, digest, now
from test_workflows import ORIGIN, PASSWORD, ROOT, login, register


def test_production_session_fixation_cookie_and_expiry(database):
    origin = "https://localhost"
    config = Config(environment="production", origin=origin)
    app = create_app(config, database)
    with TestClient(app, base_url=origin, headers={"Origin": origin}) as client:
        assert register(client, "member@example.org").is_success
        fixed = token_urlsafe(32)
        first = client.post(ROOT + "/auth/login", headers={"Cookie": f"{config.cookie}={fixed}"},
                            json={"email": "member@example.org", "password": PASSWORD})
        assert first.is_success
        original = client.cookies.get(config.cookie)
        assert original != fixed
        cookie = first.headers["Set-Cookie"].lower()
        assert all(flag in cookie for flag in ("httponly", "secure", "samesite=lax", "path=/")) and "domain=" not in cookie
        assert original not in first.text
        stored = database.sessions.find_one({"_id": digest(original)})
        assert stored and original not in repr(stored) and first.json()["csrfToken"] not in repr(stored)
        assert client.get("http://localhost" + ROOT + "/auth/me").status_code == 403
        assert client.get(ROOT + "/auth/me", headers={"Cookie": f"{config.cookie}=invalid"}).status_code == 401
        second = login(client, "member@example.org")
        assert second.is_success and client.cookies.get(config.cookie) != original
        old_cookie = {"Cookie": f"{config.cookie}={original}", "X-CSRF-Token": first.json()["csrfToken"]}
        assert client.get(ROOT + "/auth/me", headers=old_cookie).status_code == 401
        assert database.sessions.find_one({"_id": digest(original)}) is None
        # An expired absolute window is rejected even when the last activity is fresh.
        database.sessions.update_one({"_id": digest(client.cookies.get(config.cookie))},
                                     {"$set": {"expiresAt": now() - timedelta(seconds=2), "lastSeen": now()}})
        denied = client.get(ROOT + "/auth/sessions")
        assert denied.status_code == 401 and denied.headers["X-Session-Changed"] == "true"
        assert "X-Session-Changed" not in client.get(ROOT + "/auth/me").headers


def test_device_listing_legacy_sessions_revoke_and_logout_all(database, account_mail_sender):
    config = Config(environment="development", origin=ORIGIN)
    app = create_app(config, database)
    with ExitStack() as stack:
        def browser(agent):
            return stack.enter_context(TestClient(app, headers={"Origin": ORIGIN, "User-Agent": agent}))

        primary = browser("Mozilla Chrome/123 synthetic-user-agent")
        secondary = browser("Mozilla Firefox/123")
        idle = browser("Mozilla Safari/123")
        outsider = browser("test-user-agent")
        assert register(primary, "member@example.org").is_success
        assert register(outsider, "other@example.org").is_success
        for client in (primary, secondary, idle):
            assert login(client, "member@example.org").is_success
        assert login(outsider, "other@example.org").is_success
        retired = digest(idle.cookies.get(config.cookie))
        database.sessions.update_one({"_id": retired}, {"$set": {"lastSeen": now() - timedelta(hours=1)}})
        secondary_token = secondary.cookies.get(config.cookie)
        legacy = {"_id": digest(secondary_token)}
        database.sessions.update_one(legacy, {"$unset": {"deviceId": "", "browser": "", "createdAt": "", "idleWindow": ""}})
        listing = ROOT + "/auth/sessions"
        result = primary.get(listing).json()
        current = next(device for device in result["devices"] if device["current"])
        remote = next(device for device in result["devices"] if not device["current"])
        assert len(result["devices"]) == 2
        assert current["browser"] == "Chrome" and remote["browser"] is None
        assert database.sessions.find_one(legacy)["deviceId"] == remote["id"]
        assert retired not in repr(result) and secondary_token not in repr(result) and "synthetic-user-agent" not in repr(result)
        assert {item["browser"] for item in result["loginHistory"]} == {"Chrome", "Firefox", "Safari"}
        assert len(outsider.get(listing).json()["devices"]) == 1
        remote_url = listing + "/" + remote["id"]
        account_mail_sender.reset_mock()
        assert outsider.delete(remote_url).status_code == 404
        assert primary.delete(listing + "/" + current["id"]).status_code == 404
        assert primary.delete(remote_url, headers={"Origin": "https://other.example"}).status_code == 403
        assert primary.delete(remote_url, headers={"X-CSRF-Token": ""}).status_code == 403
        account_mail_sender.assert_not_called()
        assert primary.delete(remote_url).status_code == 204
        assert primary.delete(remote_url).status_code == 404
        notice = account_mail_sender.call_args.args
        assert account_mail_sender.call_count == 1 and notice[1] == "member@example.org"
        assert "signed out remotely" in notice[3] and secondary_token not in notice[3]
        assert secondary.get(ROOT + "/auth/me").status_code == 401
        assert login(secondary, "member@example.org").is_success
        old_session = database.sessions.find_one({"_id": digest(secondary.cookies.get(config.cookie))})
        assert primary.post(ROOT + "/auth/logout-all", headers={"X-CSRF-Token": ""}).status_code == 403
        result = primary.post(ROOT + "/auth/logout-all")
        assert result.status_code == 204 and "Max-Age=0" in result.headers["Set-Cookie"]
        assert primary.get(ROOT + "/auth/me").status_code == 401
        assert database.sessions.count_documents({"userId": old_session["userId"]}) == 0
        # Even if cleanup could not delete an old record, its generation is obsolete.
        database.sessions.insert_one(old_session)
        assert secondary.get(ROOT + "/auth/me").status_code == 401
        assert outsider.get(ROOT + "/auth/me").status_code == 200
        assert login(primary, "member@example.org").is_success
        assert len(primary.get(listing).json()["devices"]) == 1
