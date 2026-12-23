import os
from dataclasses import dataclass, field
from datetime import datetime, timezone
from hashlib import sha256
from secrets import token_urlsafe

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import HTTPException, Request, Response
from pymongo import MongoClient


@dataclass(frozen=True)
class Config:
    environment: str = field(default_factory=lambda: os.getenv("SSP_ENV", "production"))
    origin: str = field(default_factory=lambda: os.getenv("SSP_ORIGIN", "https://localhost"))
    mongo_uri: str = field(default_factory=lambda: os.getenv("SSP_MONGO_URI", "mongodb://127.0.0.1:27017"))
    mongo_database: str = field(default_factory=lambda: os.getenv("SSP_MONGO_DATABASE", "signspeakpk"))
    idle_seconds: int = field(default_factory=lambda: int(os.getenv("SSP_SESSION_IDLE_SECONDS", "1800")))
    absolute_seconds: int = field(default_factory=lambda: int(os.getenv("SSP_SESSION_ABSOLUTE_SECONDS", "43200")))
    remember_seconds: int = field(default_factory=lambda: int(os.getenv("SSP_SESSION_REMEMBER_SECONDS", "2592000")))
    login_limit: int = field(default_factory=lambda: int(os.getenv("SSP_LOGIN_LIMIT", "5")))
    login_window_seconds: int = field(default_factory=lambda: int(os.getenv("SSP_LOGIN_WINDOW_SECONDS", "900")))
    dev_simulation: bool = field(default_factory=lambda: os.getenv("SSP_DEV_SIMULATION") == "true")
    google_client_id: str = field(default_factory=lambda: os.getenv("SSP_GOOGLE_CLIENT_ID", ""))
    google_client_secret: str = field(default_factory=lambda: os.getenv("SSP_GOOGLE_CLIENT_SECRET", ""))
    smtp_host: str = field(default_factory=lambda: os.getenv("SSP_SMTP_HOST", ""))
    smtp_port: int = field(default_factory=lambda: int(os.getenv("SSP_SMTP_PORT", "465")))
    smtp_from: str = field(default_factory=lambda: os.getenv("SSP_SMTP_FROM", ""))
    smtp_username: str = field(default_factory=lambda: os.getenv("SSP_SMTP_USERNAME", ""))
    smtp_password: str = field(default_factory=lambda: os.getenv("SSP_SMTP_PASSWORD", ""))

    def __post_init__(self):
        if self.environment not in {"development", "production"}:
            raise ValueError("Set SSP_ENV to development or production.")
        if self.secure and not self.origin.startswith("https://"):
            raise ValueError("Production requires an HTTPS SSP_ORIGIN.")
        if self.origin.endswith("/") or min(self.idle_seconds, self.absolute_seconds,
                                             self.remember_seconds, self.login_limit,
                                             self.login_window_seconds) < 1:
            raise ValueError("Invalid origin or session limits.")

    @property
    def secure(self):
        return self.environment == "production"

    @property
    def cookie(self):
        return "__Host-ssp-session" if self.secure else "ssp-session"

    @property
    def reset_mail_configured(self):
        return bool(self.smtp_host and self.smtp_from and bool(self.smtp_username) == bool(self.smtp_password))


def now():
    return datetime.now(timezone.utc)


def digest(value):
    return sha256(value.encode()).hexdigest()


def db_client(config):
    return MongoClient(config.mongo_uri, tz_aware=True, serverSelectionTimeoutMS=4000)


def create_indexes(db):
    db.users.create_index("email", unique=True)
    db.users.create_index("googleSubject", unique=True, sparse=True)
    db.users.create_index("passwordReset.hash", unique=True, sparse=True)
    db.sessions.create_index("userId")
    for collection in (db.sessions, db.login_attempts, db.oauth_states, db.workflows, db.history_receipts):
        collection.create_index("expiresAt", expireAfterSeconds=0)
    db.history.create_index([("userId", 1), ("createdAt", -1), ("_id", -1)])
    db.history.create_index([("userId", 1), ("type", 1), ("createdAt", -1), ("_id", -1)])
    db.history.create_index([("userId", 1), ("workflowId", 1), ("revision", 1)], unique=True, sparse=True)
    db.audit.create_index("createdAt")
    db.feedback.create_index("userId")


hasher = PasswordHasher()
dummy_hash = hasher.hash(token_urlsafe())


def verify_password(encoded, password):
    try:
        return hasher.verify(encoded, password)
    except VerificationError:
        return False


def state(request: Request):
    return request.app.state.config, request.app.state.db


def check_origin(request: Request):
    if request.headers.get("origin") != request.app.state.config.origin:
        raise HTTPException(403, "Request origin could not be verified.")


def set_cookie(response: Response, config: Config, key, token, seconds):
    response.set_cookie(key, token, max_age=seconds, path="/", httponly=True,
                        secure=config.secure, samesite="lax")

