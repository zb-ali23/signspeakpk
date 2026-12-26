import pytest
from fastapi import WebSocket
from fastapi.testclient import TestClient
from starlette.responses import Response
from starlette.websockets import WebSocketDisconnect

from backend.app import create_app
from backend.core import Config


ORIGIN = "https://testserver"


def test_production_websocket_requires_tls_and_one_matching_origin(database):
    app = create_app(Config(origin=ORIGIN, environment="production", trusted_proxy_ips=("127.0.0.1",)),
                     database=database)

    @app.websocket("/fixture-socket")
    async def socket(connection: WebSocket):
        await connection.accept()
        await connection.send_text("fixture")
        await connection.close()

    def rejected(client, scheme, headers):
        with pytest.raises(WebSocketDisconnect) as error, client.websocket_connect(
            f"{scheme}://testserver/fixture-socket", headers=headers
        ):
            pytest.fail("Unexpected WebSocket acceptance.")
        assert error.value.code == 1008

    with TestClient(app) as client:
        rejected(client, "ws", {"Origin": ORIGIN, "X-Forwarded-Proto": "https"})
        rejected(client, "wss", {})
        rejected(client, "wss", {"Origin": "https://other.example.org"})
        rejected(client, "wss", {"Origin": ORIGIN, "origin": ORIGIN})
        with client.websocket_connect("wss://testserver/fixture-socket", headers={"Origin": ORIGIN}) as connection:
            assert connection.receive_text() == "fixture"
    with TestClient(app, client=("127.0.0.1", 12345)) as client:
        with client.websocket_connect(
            "/fixture-socket", headers={"Origin": ORIGIN, "X-Forwarded-Proto": "https"}
        ) as connection:
            assert connection.receive_text() == "fixture"


def test_http_redirects_navigation_and_rejects_api_and_untrusted_forwarding(database):
    app = create_app(Config(origin=ORIGIN, environment="production", trusted_proxy_ips=("127.0.0.1",)), database=database)
    with TestClient(app, base_url="http://testserver", follow_redirects=False) as client:
        response = client.get("/app/settings?tab=privacy")
        assert response.status_code == 308
        assert response.headers["location"] == ORIGIN + "/app/settings?tab=privacy"
        assert response.headers["cache-control"] == "no-store"
        assert "strict-transport-security" not in response.headers
        assert client.get("/api/health", headers={"X-Forwarded-Proto": "https"}).status_code == 403
        assert client.post("/login", json={"synthetic": True}).status_code == 403
    with TestClient(app, client=("127.0.0.1", 12345)) as client:
        response = client.get("/api/health", headers={"X-Forwarded-Proto": "https"})
        assert response.status_code == 200
        assert response.headers["strict-transport-security"] == "max-age=31536000"
        assert response.headers["cache-control"] == "no-store"


def test_production_static_policy_and_history_fallback(database, tmp_path):
    (tmp_path / "index.html").write_text("<main>spa-fixture</main>", encoding="utf-8")
    (tmp_path / "asset.js").write_text("void 0", encoding="utf-8")
    app = create_app(Config(origin=ORIGIN, environment="production", frontend_dist=str(tmp_path),
                            csp_connect_origins=("wss://signal.example.org",)), database=database)
    with TestClient(app, base_url=ORIGIN) as client:
        for path in ("/", "/app/video-call", "/reset-password"):
            response = client.get(path, headers={"Accept": "text/html"})
            assert response.status_code == 200
            assert "spa-fixture" in response.text
            assert response.headers["cache-control"] == "no-store"
            assert response.headers["referrer-policy"] == "no-referrer"
            assert response.headers["x-content-type-options"] == "nosniff"
            assert "camera=(self), microphone=(self)" in response.headers["permissions-policy"]
            assert response.headers["strict-transport-security"] == "max-age=31536000"
            csp = response.headers["content-security-policy"]
            assert "frame-ancestors 'none'" in csp
            assert "script-src 'self';" in csp and "'unsafe-inline'" not in csp
            assert "connect-src 'self' blob: wss://testserver wss://signal.example.org" in csp
            cached = client.get(path, headers={"Accept": "text/html", "If-None-Match": response.headers["etag"]})
            assert cached.status_code == 304
            assert cached.headers["cache-control"] == "no-store"
        assert client.get("/api/unknown", headers={"Accept": "text/html"}).status_code == 404
        assert client.get("/missing.js", headers={"Accept": "text/html"}).status_code == 404
        assert client.get("/asset.js").headers.get("cache-control") != "no-store"


def test_production_policy_covers_preflight_and_cookie_responses(database):
    app = create_app(Config(origin=ORIGIN, environment="production"), database=database)

    @app.get("/fixture-cookie")
    def cookie():
        response = Response(status_code=204, headers={"Cache-Control": "public"})
        response.set_cookie("fixture", "synthetic", httponly=True, secure=True)
        return response

    with TestClient(app, base_url=ORIGIN) as client:
        preflight = client.options("/api/auth/logout", headers={
            "Origin": ORIGIN, "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "x-csrf-token",
        })
        assert preflight.status_code == 200
        assert preflight.headers["access-control-allow-origin"] == ORIGIN
        assert preflight.headers["cache-control"] == "no-store"
        response = client.get("/fixture-cookie")
        assert response.status_code == 204
        assert response.headers["cache-control"] == "no-store"
        assert "fixture=synthetic" in response.headers["set-cookie"]


@pytest.mark.parametrize("origin", ["http://signal.example.org", "wss://*.example.org",
                                    "https://example.org/path", "https://example.org;script-src"])
def test_csp_origins_must_be_exact_https_or_wss(origin):
    with pytest.raises(ValueError, match="SSP_CSP_CONNECT_ORIGINS"):
        Config(origin=ORIGIN, csp_connect_origins=(origin,))
