from fastapi.testclient import TestClient
from mongomock import MongoClient

from backend.app import create_app
from backend.core import Config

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

