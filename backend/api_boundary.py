import asyncio
import logging
from uuid import uuid4

from pymongo import timeout
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import Headers, MutableHeaders
from starlette.responses import JSONResponse

from . import security_audit

logger = logging.getLogger(__name__)
BODY_TIMEOUT = 10
QUERY_LIMIT = 16 * 1024  # Space for a percent-encoded Google callback and existing query parameters.
SECURITY_HEADERS = {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
}


class RequestRejected(Exception):
    def __init__(self, status, detail):
        self.status = status
        self.detail = detail


async def read_body(receive, limit):
    body = bytearray()
    try:
        async with asyncio.timeout(BODY_TIMEOUT):
            while True:
                message = await receive()
                if message["type"] == "http.disconnect":
                    return None
                chunk = message.get("body", b"")
                if len(body) + len(chunk) > limit:
                    raise RequestRejected(413, "Request body is too large.")
                body.extend(chunk)
                if not message.get("more_body"):
                    return bytes(body)
    except TimeoutError:
        raise RequestRejected(408, "Request body timed out.") from None


class ApiBoundary:
    def __init__(self, app, body_limit):
        self.app = app
        self.body_limit = body_limit

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        if not (scope["path"] == "/api" or scope["path"].startswith("/api/")):
            await self.dispatch(scope, receive, send)
            return
        identifier = uuid4().hex
        token = security_audit.request_id.set(identifier)
        try:
            await self.dispatch(scope, receive, send, identifier)
        finally:
            security_audit.request_id.reset(token)

    async def dispatch(self, scope, receive, send, identifier=None):
        started = False
        alert = None

        async def secure_send(message):
            nonlocal started, alert
            if message["type"] == "http.response.start":
                started = True
                headers = MutableHeaders(scope=message)
                if identifier is not None:
                    headers["X-Request-ID"] = identifier
                    status = message["status"]
                    if status >= 500:
                        security_audit.event("api_server_failure", status=status, level=logging.ERROR)
                        alert = ("server_failure", 1, 300) if status == 500 else ("server_degraded", 5, 300)
                    elif status in {408, 413, 414, 415, 429}:
                        security_audit.event("api_policy_rejection", status=status)
                        alert = ("abnormal_api_usage", 20, 300)
                    elif status in {401, 403} and scope["path"] != "/api/auth/me":
                        security_audit.event("api_access_denied", status=status)
                        if scope.get("state", {}).get("password_alert"):
                            alert = ("repeated_password_failures", 1, 900)
                    elif scope["path"] == "/api/auth/google/callback" and status == 303:
                        location = headers.get("Location", "")
                        if location in {"/login?google=failed", "/login?google=collision", "/app/profile?google=failed"}:
                            security_audit.event("google_authentication_rejected")
                        elif location == "/app/profile?google=linked":
                            security_audit.event("google_identity_linked")
                headers.update({key: value for key, value in SECURITY_HEADERS.items()
                                if key != "Cache-Control" or scope["path"].startswith("/api/") or message["status"] >= 400})
            await send(message)

        async def dispatch(request_receive):
            # Preserve the existing local MMS worker's 77-second wait before the final ownership check.
            db_budget = 90 if scope["path"] == "/api/speech/tts" else 15
            with timeout(db_budget):
                await self.app(scope, request_receive, secure_send)

        try:
            if len(scope["query_string"]) > QUERY_LIMIT:
                raise RequestRejected(414, "Request URL is too long.")
            headers = Headers(scope=scope)
            lengths = headers.getlist("content-length")
            if lengths:
                length = lengths[0]
                if len(lengths) != 1 or not length.isascii() or not length.isdecimal() or len(length) > 20:
                    raise RequestRejected(400, "Invalid request body length.")
                if int(length) > self.body_limit:
                    raise RequestRejected(413, "Request body is too large.")

            body = await read_body(receive, self.body_limit)
            if body is None:
                return
            if body:
                content_type = headers.get("content-type", "").split(";", 1)[0].strip().lower()
                encoding = headers.get("content-encoding", "identity").strip().lower()
                json_type = content_type == "application/json" or (
                    content_type.startswith("application/") and content_type.endswith("+json"))
                if (content_type and not json_type) or encoding != "identity":
                    raise RequestRejected(415, "Only uncompressed JSON request bodies are supported.")

            async def replay():
                nonlocal body
                if body is not None:
                    message = {"type": "http.request", "body": body, "more_body": False}
                    body = None
                    return message
                return await receive()

            await dispatch(replay)
        except RequestRejected as error:
            await JSONResponse({"detail": error.detail}, status_code=error.status)(scope, receive, secure_send)
        except Exception:
            # Exception text can contain request fields, credentials, or provider responses.
            security_audit.event("api_unhandled_error", level=logging.ERROR)
            if identifier is not None:
                alert = ("server_failure", 1, 300)
            if not started:
                await JSONResponse({"detail": "An unexpected error occurred."}, status_code=500)(scope, receive, secure_send)
            else:
                raise RuntimeError("A response failed after headers were sent.") from None
        finally:
            app = scope.get("app")
            config = getattr(app.state, "config", None) if app is not None else None
            if alert and config is not None:
                name, threshold, window = alert
                await run_in_threadpool(security_audit.signal_alert, config, getattr(app.state, "db", None),
                                        name, threshold=threshold, window=window)
