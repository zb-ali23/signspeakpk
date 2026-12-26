from urllib.parse import quote, urlsplit

from starlette.datastructures import Headers, MutableHeaders
from starlette.exceptions import HTTPException
from starlette.responses import JSONResponse, RedirectResponse
from starlette.staticfiles import StaticFiles


def content_policy(connect_origins):
    return "; ".join((
        "default-src 'none'", "script-src 'self'", "style-src 'self'", "style-src-attr 'none'",
        "img-src 'self' data: blob:", "font-src 'self'", "media-src 'self' blob:",
        "connect-src 'self' blob:" + "".join(f" {origin}" for origin in connect_origins),
        "worker-src 'self'", "manifest-src 'self'", "object-src 'none'", "frame-src 'none'",
        "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'",
    ))


class BrowserPolicy:
    def __init__(self, app, origin, connect_origins):
        self.app = app
        self.origin = origin
        self.policy = content_policy(tuple(dict.fromkeys(("wss://" + urlsplit(origin).netloc, *connect_origins))))

    async def __call__(self, scope, receive, send):
        if scope["type"] == "websocket":
            origins = Headers(scope=scope).getlist("origin")
            if scope["scheme"] != "wss" or origins != [self.origin]:
                await send({"type": "websocket.close", "code": 1008})
                return
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = scope["path"]
        api_request = path == "/api" or path.startswith("/api/")

        async def secure_send(message):
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers.update({
                    "Content-Security-Policy": self.policy,
                    "Referrer-Policy": "no-referrer",
                    "X-Content-Type-Options": "nosniff",
                    "Permissions-Policy": "camera=(self), microphone=(self), fullscreen=(self), geolocation=(), payment=(), usb=()",
                })
                if scope["scheme"] == "https":
                    headers["Strict-Transport-Security"] = "max-age=31536000"
                if (api_request or "set-cookie" in headers or scope["scheme"] != "https"
                        or headers.get("content-type", "").startswith("text/html")):
                    headers["Cache-Control"] = "no-store"
            await send(message)

        if scope["scheme"] == "https":
            await self.app(scope, receive, secure_send)
            return

        if scope["method"] in {"GET", "HEAD"} and not api_request:
            query = scope["query_string"].decode("latin-1")
            # The authority is a deployment value, even when the request path starts with two slashes.
            location = self.origin + quote(path, safe="/") + ("?" + query if query else "")
            response = RedirectResponse(location, status_code=308)
        else:
            response = JSONResponse({"detail": "HTTPS is required."}, status_code=403)
        await response(scope, receive, secure_send)


class FrontendFiles(StaticFiles):
    async def get_response(self, path, scope):
        if path == "api" or path.startswith(("api/", "api\\")):
            raise HTTPException(404)
        try:
            response = await super().get_response(path, scope)
        except HTTPException as error:
            accepts_html = "text/html" in Headers(scope=scope).get("accept", "")
            if error.status_code != 404 or not accepts_html or "." in scope["path"].rsplit("/", 1)[-1]:
                raise
            path = "index.html"
            response = await super().get_response(path, scope)
        if path in {".", "index.html"}:
            response.headers["Cache-Control"] = "no-store"
        return response
