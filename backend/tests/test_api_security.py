import asyncio
import os
from datetime import UTC, datetime
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest

from backend import api_boundary, identity
from backend.core import Config, now
from test_workflows import ORIGIN, ROOT, account, add, application, create, login, register  # noqa: F401


def test_strict_json_validation_and_safe_response_projections(account, database):
    _, client = account
    cases = (
        ("PATCH", "/users/me", {"name": "Sample", "role": "admin"}),
        ("PATCH", "/users/me/settings", {"saveHistory": "true"}),
        ("PATCH", "/users/me/settings", {"speechRate": "1.2"}),
        ("PUT", "/users/me/consents/speech", {"allowed": 1}),
        ("POST", "/language/sentence", {"workflowId": {"$eq": "sample"}, "revision": 0, "language": "ur"}),
        ("POST", "/language/sentence", {"workflowId": "sample", "revision": "0", "language": "ur"}),
        ("POST", "/language/sentence", {"workflowId": "sample", "revision": 10**25, "language": "ur"}),
        ("POST", "/speech/tts", {"workflowId": "x" * 101, "revision": 0, "language": "en", "output": "sentence"}),
        ("POST", "/translate/text-to-sign", {"text": "Sample", "language": "en", "sourceUrl": "https://invalid.example/test"}),
        ("POST", "/feedback", {"category": "fixture", "message": "x" * 2001}),
        ("POST", "/feedback", {"category": "fixture", "message": "sample", "userId": "other"}),
    )
    for method, path, data in cases:
        result = client.request(method, ROOT + path, json=data)
        assert result.status_code == 422, path
        assert result.json() == {"detail": "Check the submitted fields."}
    assert client.get(ROOT + "/history", params={"limit": 101}).status_code == 422
    assert client.delete(ROOT + "/history/" + "x" * 101).status_code == 422
    assert not database.feedback.find_one()
    member = database.users.find_one({"email": "member@example.org"})
    assert member["role"] == "user"
    database.users.update_one({"_id": member["_id"]}, {"$set": {
        "settings.privateFixture": "internal field", "consents.internalFixture.allowed": True,
    }})
    saved = client.patch(ROOT + "/users/me/settings", json={"speechRate": 1.2, "saveHistory": True}).json()
    assert saved["settings"]["speechRate"] == 1.2 and saved["settings"]["saveHistory"] is True
    assert "privateFixture" not in saved["settings"] and "internalFixture" not in saved["consents"]
    database.history.insert_one({"_id": "legacy:record", "userId": member["_id"], "type": "voiceToSign",
                                 "createdAt": now(), "input": "<b>اردو & English</b>", "internalFixture": "private"})
    item, = client.get(ROOT + "/history").json()["items"]
    assert item["id"] == "legacy:record" and item["input"] == "<b>اردو & English</b>"
    assert set(item) == {"id", "type", "createdAt", "input"}
    assert client.delete(ROOT + "/history/legacy:record").status_code == 204


@pytest.mark.skipif(not os.getenv("SSP_TEST_MONGO_URI"), reason="Requires MongoDB workflow transaction.")
def test_workflow_ownership_csrf_and_bilingual_payload(account, database):
    app, client = account
    item = add(client, create(client), "HELLO").json()
    workflow_url = ROOT + f"/recognition/sessions/{item['id']}"
    with TestClient(app, headers={"Origin": ORIGIN}) as other:
        assert other.get(ROOT + "/history").status_code == 401
        assert register(other, "other@example.org").is_success
        assert login(other, "other@example.org").is_success
        assert other.get(ROOT + "/admin/audit").status_code == 403
        assert other.patch(ROOT + "/users/me/settings", json={"speechEnabled": True}).is_success
        assert other.put(ROOT + "/users/me/consents/speech", json={"allowed": True}).is_success
        assert other.post(workflow_url + "/events", json={"revision": item["revision"],
                          "segmentId": str(uuid4()), "label": "WATER"}).status_code == 409
        assert other.post(workflow_url + "/clear", json={"revision": item["revision"]}).status_code == 409
        assert other.post(ROOT + "/speech/tts", json={"workflowId": item["id"], "revision": item["revision"],
                        "language": "ur", "output": "sequence"}).status_code == 404
    assert client.post(workflow_url + "/clear", headers={"X-CSRF-Token": ""},
                       json={"revision": item["revision"]}).status_code == 403
    assert database.workflows.find_one({"_id": item["id"]})["revision"] == item["revision"]
    assert client.post(ROOT + "/translate/text-to-sign", json={"text": "پانی & Hello", "language": "ur",
                       "requestId": str(uuid4())}).is_success


def test_cors_trusted_hosts_and_trusted_proxy_scope(database):
    app = application(database, trusted_proxy_ips=("192.0.2.10",), login_limit=2,
                      google_client_id="fixture", google_client_secret="fixture")
    path = ROOT + "/auth/register"
    approved_headers = {"Origin": ORIGIN, "Access-Control-Request-Method": "POST",
                        "Access-Control-Request-Headers": "Content-Type, X-CSRF-Token"}
    with TestClient(app, client=("192.0.2.20", 5000)) as direct:
        approved = direct.options(path, headers=approved_headers)
        assert approved.status_code == 200
        assert approved.headers["access-control-allow-origin"] == ORIGIN
        assert approved.headers["access-control-allow-credentials"] == "true"
        denied = direct.options(path, headers={**approved_headers, "Origin": "https://other.example"})
        assert denied.status_code == 400 and "access-control-allow-origin" not in denied.headers
        denied = direct.get(ROOT + "/health", headers={"Host": "other.example", "X-Forwarded-Host": "testserver"})
        assert denied.status_code == 400
        bad_origin = direct.post(path, headers=[("Origin", ORIGIN), ("Origin", "https://other.example")], json={})
        assert bad_origin.status_code == 403
        assert direct.post(path, headers={"Origin": ORIGIN, "X-Forwarded-For": "192.0.2.50"}, json={}).status_code == 422
        forwarded_headers = {"Origin": ORIGIN, "X-Forwarded-For": "192.0.2.50"}
        assert direct.post(ROOT + "/auth/google/start", headers=forwarded_headers).status_code == 200
        assert database.login_attempts.find_one({"_id": identity.throttle_key("192.0.2.20", 300, "oauth-ip")})
        assert not database.login_attempts.find_one({"_id": identity.throttle_key("192.0.2.50", 300, "oauth-ip")})
    with TestClient(app, client=("192.0.2.10", 5000)) as proxy:
        assert proxy.post(ROOT + "/auth/google/start", headers=forwarded_headers).status_code == 200
        assert database.login_attempts.find_one({"_id": identity.throttle_key("192.0.2.50", 300, "oauth-ip")})
    assert database.login_attempts.count_documents({"_id": {"$regex": "^oauth-ip:"}}) == 2
    with pytest.raises(ValueError):
        Config(trusted_proxy_ips=("*",))
    with pytest.raises(ValueError):
        Config(trusted_hosts=("*.example.org",))


@pytest.mark.skipif(not os.getenv("SSP_TEST_MONGO_URI"), reason="Requires MongoDB feedback transaction.")
def test_feedback_limit_shared_across_app_instances(database, monkeypatch):
    timestamp = datetime.fromtimestamp(int(now().timestamp()) // 60 * 60 + 15, UTC)
    monkeypatch.setattr(identity, "now", lambda: timestamp)
    with (TestClient(application(database), headers={"Origin": ORIGIN}) as first,
          TestClient(application(database), headers={"Origin": ORIGIN}) as second):
        assert register(first, "member@example.org").is_success
        assert login(first, "member@example.org").is_success
        assert login(second, "member@example.org").is_success
        payload = {"category": "general", "message": "Synthetic feedback"}
        for client in (first, second) * 5:
            assert client.post(ROOT + "/feedback", json=payload).status_code == 201
        denied = second.post(ROOT + "/feedback", json=payload)
        assert denied.status_code == 429 and int(denied.headers["Retry-After"]) > 0
    assert database.feedback.count_documents({}) == 10


def test_body_upload_url_and_unhandled_error_boundaries(database):
    app = application(database, api_body_limit=1024)

    @app.get("/api/failure")
    def failure():
        raise RuntimeError("synthetic internal details")

    with TestClient(app, headers={"Origin": ORIGIN}) as client:
        oversized = client.post(ROOT + "/auth/login", content=b" " * 1025, headers={"Content-Type": "application/json"})
        assert oversized.status_code == 413 and oversized.headers["Cache-Control"] == "no-store"
        assert oversized.headers["access-control-allow-origin"] == ORIGIN
        assert client.post(ROOT + "/feedback", files={"file": ("fixture.txt", b"text")}).status_code == 415
        assert client.post(ROOT + "/auth/login", content=b"{}", headers={"Content-Encoding": "gzip"}).status_code == 415
        assert client.get(ROOT + "/health", params={"q": "x" * (api_boundary.QUERY_LIMIT + 1)}).status_code == 414
        result = client.get(ROOT + "/failure")
        assert result.status_code == 500
        assert result.json() == {"detail": "An unexpected error occurred."}
        assert result.headers["Cache-Control"] == "no-store"


def test_chunked_body_limit_and_body_read_timeout(monkeypatch):
    async def endpoint(scope, receive, send):
        pytest.fail("Rejected requests should not reach the endpoint")

    app = api_boundary.ApiBoundary(endpoint, body_limit=1024)
    scope = {"type": "http", "method": "POST", "path": "/api/test", "query_string": b"", "headers": []}

    async def check(receive, expected):
        messages = []

        async def send(message):
            messages.append(message)

        await app(scope, receive, send)
        assert messages[0]["status"] == expected

    chunks = iter([{"type": "http.request", "body": b" " * 600, "more_body": True},
                   {"type": "http.request", "body": b" " * 600, "more_body": False}])

    async def chunked():
        return next(chunks)

    asyncio.run(check(chunked, 413))
    monkeypatch.setattr(api_boundary, "BODY_TIMEOUT", 0.01)

    async def stalled():
        await asyncio.Event().wait()

    asyncio.run(check(stalled, 408))
