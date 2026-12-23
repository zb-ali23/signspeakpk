from datetime import timedelta

from fastapi.testclient import TestClient
from mongomock import MongoClient

from backend.app import create_app
from backend.core import Config, now

ORIGIN = "http://localhost:5173"
PASSWORD = "Passphrase for testing 1"
ACCOUNT = dict(name="Test Account", email=" Test@Example.org ", password=PASSWORD,
               confirmation=PASSWORD, communicationProfile="deaf")


def test_cookie_identity():
    app = create_app(Config(environment="development", origin=ORIGIN), MongoClient().test)
    with TestClient(app, headers={"Origin": ORIGIN}) as client:
        assert client.post("/api/auth/register", json=ACCOUNT).status_code == 201
        assert client.post("/api/auth/register", json=ACCOUNT).status_code == 409
        login = client.post("/api/auth/login", json=dict(email="test@example.org", password=PASSWORD))
        assert login.status_code == 200
        assert "HttpOnly" in login.headers["Set-Cookie"]
        assert "token" not in login.json()
        assert client.get("/api/auth/me").json()["user"]["profile"] == "deaf"
        assert client.post("/api/auth/logout").status_code == 403
        assert client.get("/api/history").status_code == 403
        assert client.get("/api/history").headers["X-Session-Changed"] == "true"
        csrf = login.json()["csrfToken"]
        assert client.post("/api/auth/logout", headers={"X-CSRF-Token": csrf}).status_code == 204
        assert client.get("/api/auth/me").status_code == 401


def test_remember_me_extends_session_window():
    config = Config(environment="development", origin=ORIGIN, idle_seconds=1800,
                    absolute_seconds=43200, remember_seconds=2592000)
    app = create_app(config, MongoClient().test)
    with TestClient(app, headers={"Origin": ORIGIN}) as client:
        assert client.post("/api/auth/register", json=ACCOUNT).status_code == 201
        before = now().replace(tzinfo=None)
        login = client.post("/api/auth/login", json=dict(
            email="test@example.org", password=PASSWORD, remember=True))
        assert login.status_code == 200
        assert "Max-Age=2592000" in login.headers["Set-Cookie"]
        assert login.json()["remembered"] is True
        assert client.get("/api/auth/me").json()["remembered"] is True
        session = app.state.db.sessions.find_one()
        assert session["idleWindow"] == 2592000
        window = timedelta(seconds=2592000)
        assert before + window <= session["expiresAt"] <= now().replace(tzinfo=None) + window
        app.state.db.sessions.update_one(
            {"_id": session["_id"]},
            {"$set": {"lastSeen": now() - timedelta(seconds=1801)}, "$unset": {"remembered": ""}})
        assert client.get("/api/auth/me").json()["remembered"] is True


def test_default_session_still_idles_out():
    config = Config(environment="development", origin=ORIGIN, idle_seconds=1800,
                    absolute_seconds=43200, remember_seconds=2592000)
    app = create_app(config, MongoClient().test)
    with TestClient(app, headers={"Origin": ORIGIN}) as client:
        assert client.post("/api/auth/register", json=ACCOUNT).status_code == 201
        login = client.post("/api/auth/login", json=dict(
            email="test@example.org", password=PASSWORD))
        assert login.status_code == 200
        assert "Max-Age=43200" in login.headers["Set-Cookie"]
        assert login.json()["remembered"] is False
        assert client.get("/api/auth/me").json()["remembered"] is False
        session = app.state.db.sessions.find_one()
        assert session["idleWindow"] == 1800
        app.state.db.sessions.update_one(
            {"_id": session["_id"]},
            {"$set": {"lastSeen": now() - timedelta(seconds=1801)}})
        assert client.get("/api/auth/me").status_code == 401

