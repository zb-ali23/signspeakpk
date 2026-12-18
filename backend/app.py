import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pymongo.errors import PyMongoError

from . import accounts, admin, avatar, google_oidc, identity, sequence
from .mms import MmsSpeech, create_speech_service
from .providers import create_sentence_service
from .core import Config, create_indexes, db_client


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
            create_indexes(app.state.db)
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

    app = FastAPI(lifespan=lifespan, docs_url="/api/docs" if not config.secure else None,
                  redoc_url=None, openapi_url="/api/openapi.json" if not config.secure else None)
    app.state.config = config
    app.state.avatar_manifest = avatar.load_manifest()
    app.state.sentence_service = sentence_service or create_sentence_service()
    app.state.sentence_consent_service = getattr(app.state.sentence_service, "consent_service", "sentence")
    app.state.speech_service = speech_service
    app.state.speech_provider = "mms" if local_speech else "azure"
    for router in (identity.router, google_oidc.router, admin.router, accounts.router, sequence.router, avatar.router):
        app.include_router(router, prefix="/api")

    @app.middleware("http")
    async def protect_response(request: Request, call_next):
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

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

    return app


