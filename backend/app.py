import asyncio
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pymongo.errors import PyMongoError
from starlette.middleware.cors import CORSMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from . import accounts, admin, avatar, google_oidc, identity, mfa, sequence
from .api_boundary import ApiBoundary
from .browser_policy import BrowserPolicy, FrontendFiles
from .mms import MmsSpeech, create_speech_service
from .providers import create_sentence_service
from .core import Config, create_indexes, db_client, verify_privacy_indexes


def create_app(config=None, database=None, sentence_service=None, speech_service=None):
    config = config or Config()
    speech_service = speech_service or create_speech_service()
    local_speech = isinstance(speech_service, MmsSpeech)

    async def expire_audio():
        while True:
            await asyncio.sleep(5)
            speech_service.expire()

    @asynccontextmanager
    async def lifespan(app):
        client = None
        cleanup = None
        try:
            if database is None:
                client = db_client(config)
                app.state.db = client[config.mongo_database]
            else:
                app.state.db = database
            try:
                if config.mongo_manage_indexes:
                    create_indexes(app.state.db)
                else:
                    verify_privacy_indexes(app.state.db)
            except PyMongoError:
                raise RuntimeError("MongoDB index initialization failed. Check privileges and index definitions.") from None
            if local_speech:
                speech_service.start()
                cleanup = asyncio.create_task(expire_audio())
            yield
        finally:
            if cleanup:
                cleanup.cancel()
                await asyncio.gather(cleanup, return_exceptions=True)
            if local_speech:
                await asyncio.to_thread(speech_service.close)
            if client:
                client.close()

    app = FastAPI(lifespan=lifespan, debug=False, docs_url="/api/docs" if not config.secure else None,
                  redoc_url=None, openapi_url="/api/openapi.json" if not config.secure else None)
    app.state.config = config
    app.state.avatar_manifest = avatar.load_manifest()
    app.state.sentence_service = sentence_service or create_sentence_service()
    app.state.sentence_consent_service = getattr(app.state.sentence_service, "consent_service", "sentence")
    app.state.speech_service = speech_service
    app.state.speech_provider = "mms" if local_speech else "azure"
    for router in (identity.router, google_oidc.router, mfa.router, admin.router, accounts.router, sequence.router, avatar.router):
        app.include_router(router, prefix="/api")

    app.add_middleware(ApiBoundary, body_limit=config.api_body_limit)
    app.add_middleware(CORSMiddleware, allow_origins=[config.origin], allow_credentials=True,
                       allow_methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
                       allow_headers=["Content-Type", "X-CSRF-Token"],
                       expose_headers=["X-Session-Changed", "Retry-After", "X-Request-ID"])
    if config.secure:
        app.add_middleware(BrowserPolicy, origin=config.origin, connect_origins=config.csp_connect_origins)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=config.allowed_hosts, www_redirect=False)
    if config.trusted_proxy_ips:
        app.add_middleware(ProxyHeadersMiddleware, trusted_hosts=list(config.trusted_proxy_ips))

    @app.exception_handler(RequestValidationError)
    async def invalid_input(_request, _error):
        return JSONResponse({"detail": "Check the submitted fields."}, status_code=422)

    @app.exception_handler(PyMongoError)
    async def unavailable(_request, _error):
        return JSONResponse({"detail": "Database operation unavailable."}, status_code=503)

    @app.get("/api/health")
    def health():
        app.state.db.command("ping")
        return {"status": "ok", "models": {"static": False, "dynamic": False}}

    if config.secure and config.frontend_dist:
        frontend = Path(config.frontend_dist).resolve()
        if not (frontend / "index.html").is_file():
            raise ValueError("SSP_FRONTEND_DIST must point to a built frontend directory.")
        app.mount("/", FrontendFiles(directory=frontend, html=True), name="frontend")

    return app


