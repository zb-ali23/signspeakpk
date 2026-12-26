import os
from dataclasses import dataclass, field
from datetime import datetime, timezone
from hashlib import sha256
from ipaddress import ip_address
import re
from secrets import token_urlsafe
from urllib.parse import urlsplit

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from email_validator import validate_email
from fastapi import HTTPException, Request, Response
from pymongo import MongoClient
from pymongo.errors import DuplicateKeyError, PyMongoError
from pymongo.uri_parser import split_options

ENABLED_ACCOUNT = {"suspendedAt": {"$exists": False}, "deactivatedAt": {"$exists": False}}
EXPIRING_COLLECTIONS = ("sessions", "login_attempts", "oauth_states", "pending_registrations",
                        "mfa_enrollments", "workflows", "history_receipts")


@dataclass(frozen=True)
class Config:
    environment: str = field(default_factory=lambda: os.getenv("SSP_ENV", "production"))
    origin: str = field(default_factory=lambda: os.getenv("SSP_ORIGIN", "https://localhost"))
    mongo_uri: str = field(default_factory=lambda: os.getenv("SSP_MONGO_URI", "mongodb://127.0.0.1:27017"), repr=False)
    mongo_database: str = field(default_factory=lambda: os.getenv("SSP_MONGO_DATABASE", "signspeakpk"))
    mongo_manage_indexes: bool = field(default_factory=lambda: os.getenv("SSP_MONGO_MANAGE_INDEXES", "true").lower() == "true")
    idle_seconds: int = field(default_factory=lambda: int(os.getenv("SSP_SESSION_IDLE_SECONDS", "1800")))
    absolute_seconds: int = field(default_factory=lambda: int(os.getenv("SSP_SESSION_ABSOLUTE_SECONDS", "43200")))
    remember_seconds: int = field(default_factory=lambda: int(os.getenv("SSP_SESSION_REMEMBER_SECONDS", "2592000")))
    admin_idle_seconds: int = field(default_factory=lambda: int(os.getenv("SSP_ADMIN_IDLE_SECONDS", "600")))
    admin_absolute_seconds: int = field(default_factory=lambda: int(os.getenv("SSP_ADMIN_ABSOLUTE_SECONDS", "7200")))
    login_limit: int = field(default_factory=lambda: int(os.getenv("SSP_LOGIN_LIMIT", "5")))
    login_window_seconds: int = field(default_factory=lambda: int(os.getenv("SSP_LOGIN_WINDOW_SECONDS", "900")))
    dev_simulation: bool = field(default_factory=lambda: os.getenv("SSP_DEV_SIMULATION") == "true")
    google_client_id: str = field(default_factory=lambda: os.getenv("SSP_GOOGLE_CLIENT_ID", ""))
    google_client_secret: str = field(default_factory=lambda: os.getenv("SSP_GOOGLE_CLIENT_SECRET", ""), repr=False)
    smtp_host: str = field(default_factory=lambda: os.getenv("SSP_SMTP_HOST", ""))
    smtp_port: int = field(default_factory=lambda: int(os.getenv("SSP_SMTP_PORT", "465")))
    smtp_from: str = field(default_factory=lambda: os.getenv("SSP_SMTP_FROM", ""))
    smtp_username: str = field(default_factory=lambda: os.getenv("SSP_SMTP_USERNAME", ""))
    smtp_password: str = field(default_factory=lambda: os.getenv("SSP_SMTP_PASSWORD", ""), repr=False)
    mfa_encryption_keys: str = field(default_factory=lambda: os.getenv("SSP_MFA_ENCRYPTION_KEYS", ""), repr=False)
    audit_signing_keys: str = field(default_factory=lambda: os.getenv("SSP_AUDIT_SIGNING_KEYS", ""), repr=False)
    security_alert_email: str = field(default_factory=lambda: os.getenv("SSP_SECURITY_ALERT_EMAIL", "").strip())
    frontend_dist: str = field(default_factory=lambda: os.getenv("SSP_FRONTEND_DIST", "").strip())
    csp_connect_origins: tuple[str, ...] = field(default_factory=lambda: tuple(
        origin.strip() for origin in os.getenv("SSP_CSP_CONNECT_ORIGINS", "").split(",") if origin.strip()))
    api_body_limit: int = field(default_factory=lambda: int(os.getenv("SSP_API_BODY_LIMIT_BYTES", "65536")))
    trusted_hosts: tuple[str, ...] = field(default_factory=lambda: tuple(
        host.strip().lower() for host in os.getenv("SSP_TRUSTED_HOSTS", "").split(",") if host.strip()))
    trusted_proxy_ips: tuple[str, ...] = field(default_factory=lambda: tuple(
        address.strip() for address in os.getenv("SSP_TRUSTED_PROXY_IPS", "").split(",") if address.strip()))

    def __post_init__(self):
        if self.environment not in {"development", "production"}:
            raise ValueError("Set SSP_ENV to development or production.")
        origin = urlsplit(self.origin)
        if (origin.scheme not in {"http", "https"} or not origin.hostname or origin.username is not None
                or origin.path or origin.query or origin.fragment or origin.geturl() != self.origin
                or any(char.isspace() or char == "\\" for char in self.origin) or origin.port == 0):
            raise ValueError("SSP_ORIGIN must be an HTTP or HTTPS origin without a path.")
        if self.secure and origin.scheme != "https":
            raise ValueError("Production requires an HTTPS SSP_ORIGIN.")
        if min(self.idle_seconds, self.absolute_seconds, self.remember_seconds, self.admin_idle_seconds,
               self.admin_absolute_seconds,
               self.login_limit, self.login_window_seconds) < 1:
            raise ValueError("Invalid session limits.")
        if not 1024 <= self.api_body_limit <= 1024 * 1024:
            raise ValueError("Invalid API request body limit.")
        for host in self.trusted_hosts:
            if not re.fullmatch(r"[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?", host):
                # IPv6 addresses are configured without brackets or ports.
                ip_address(host)
        for address in self.trusted_proxy_ips:
            ip_address(address)
        for value in self.csp_connect_origins:
            parsed = urlsplit(value)
            if (parsed.scheme not in {"https", "wss"} or not parsed.hostname or parsed.username is not None
                    or parsed.path or parsed.query or parsed.fragment or parsed.geturl() != value or parsed.port == 0
                    or not re.fullmatch(r"[A-Za-z0-9.\-:\[\]]+", parsed.netloc)):
                raise ValueError("SSP_CSP_CONNECT_ORIGINS must contain exact HTTPS or WSS origins.")

    @property
    def allowed_hosts(self):
        local = ("localhost", "127.0.0.1", "::1") if not self.secure else ()
        return tuple(dict.fromkeys((urlsplit(self.origin).hostname, *local, *self.trusted_hosts)))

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


def normalize_email(value):
    return validate_email(value.strip(), check_deliverability=False).normalized.casefold()


def db_client(config):
    options = {"tz_aware": True, "serverSelectionTimeoutMS": 4000, "timeoutMS": 10000}
    client = None
    try:
        if config.secure:
            parsed = urlsplit(config.mongo_uri)
            if parsed.scheme not in {"mongodb", "mongodb+srv"} or not parsed.netloc:
                raise ValueError("A MongoDB connection URI is required.")
            uri_options = split_options(parsed.query)
            insecure_options = ("tlsInsecure", "tlsAllowInvalidCertificates", "tlsAllowInvalidHostnames",
                                "tlsDisableCertificateRevocationCheck", "tlsDisableOCSPEndpointCheck")
            if uri_options.get("tls") is False or any(uri_options.get(option) for option in insecure_options):
                raise ValueError("Insecure MongoDB TLS configuration.")
            options["tls"] = True
        client = MongoClient(config.mongo_uri, **options)
        if config.secure:
            status = client[config.mongo_database].command("connectionStatus")
            if not status.get("authInfo", {}).get("authenticatedUsers"):
                raise ValueError("MongoDB authentication is required.")
        return client
    except (ValueError, PyMongoError):
        if client is not None:
            client.close()
        raise RuntimeError("MongoDB connection configuration or authentication failed.") from None


def email_preflight(db):
    seen = set()
    duplicate = set()
    invalid = noncanonical = 0
    for row in db.users.find({}, {"email": 1, "_id": 0}).batch_size(500):
        email = row.get("email")
        if not isinstance(email, str) or len(email) > 254:
            invalid += 1
            continue
        try:
            normalized = normalize_email(email)
        except ValueError:
            invalid += 1
            continue
        noncanonical += normalized != email
        if normalized in seen:
            duplicate.add(normalized)
        seen.add(normalized)
    return {"invalid": invalid, "noncanonical": noncanonical, "duplicate_groups": len(duplicate)}


def has_unique_email_index(db):
    return any(index["key"] == [("email", 1)] and index.get("unique") and
               not any(key in index for key in ("sparse", "partialFilterExpression", "collation"))
               for index in db.users.index_information().values())


def verify_privacy_indexes(db):
    if not has_unique_email_index(db):
        raise RuntimeError("Provision the MongoDB unique email index before startup.")
    for name in EXPIRING_COLLECTIONS:
        if not any(index["key"] == [("expiresAt", 1)] and index.get("expireAfterSeconds") == 0 and
                   "partialFilterExpression" not in index for index in db[name].index_information().values()):
            raise RuntimeError("Provision the MongoDB expiry indexes before startup.")


def create_indexes(db):
    if not has_unique_email_index(db):
        if any(email_preflight(db).values()):
            raise RuntimeError("Resolve the MongoDB email preflight findings before creating the unique index.")
        try:
            db.users.create_index("email", unique=True)
        except DuplicateKeyError:
            raise RuntimeError("The MongoDB email uniqueness check failed. Repeat the email preflight.") from None
    db.users.create_index("googleSubject", unique=True, sparse=True)
    db.users.create_index("passwordReset.hash", unique=True, sparse=True)
    db.sessions.create_index([("userId", 1), ("authVersion", 1), ("lastSeen", -1)])
    db.sessions.create_index("deviceId", unique=True, sparse=True)
    for name in EXPIRING_COLLECTIONS:
        db[name].create_index("expiresAt", expireAfterSeconds=0)
    db.history.create_index([("userId", 1), ("createdAt", -1), ("_id", -1)])
    db.history.create_index([("userId", 1), ("type", 1), ("createdAt", -1), ("_id", -1)])
    db.history.create_index([("userId", 1), ("workflowId", 1), ("revision", 1)], unique=True, sparse=True)
    if "createdAt_1" not in db.audit.index_information():
        db.audit.create_index("createdAt")
    db.feedback.create_index("userId")
    db.workflows.create_index("userId")
    db.mfa_enrollments.create_index("userId")
    db.pending_registrations.create_index("account.email")
    db.oauth_states.create_index("link.userId")


hasher = PasswordHasher()
dummy_hash = hasher.hash(token_urlsafe())


def verify_password(encoded, password):
    try:
        return hasher.verify(encoded, password)
    except (InvalidHashError, VerificationError):
        return False


def state(request: Request):
    return request.app.state.config, request.app.state.db


def claim_account_write(db, user, session):
    # Serialize creation of owned records with account deactivation and deletion.
    scope = {"_id": user["_id"], "authVersion": user["authVersion"], **ENABLED_ACCOUNT}
    if not db.users.update_one(scope, {"$inc": {"activitySerial": 1}}, session=session).matched_count:
        raise HTTPException(401, "Session expired. Sign in again.")


def check_origin(request: Request):
    if request.headers.getlist("origin") != [request.app.state.config.origin]:
        raise HTTPException(403, "Request origin could not be verified.")


def set_cookie(response: Response, config: Config, key, token, seconds):
    response.set_cookie(key, token, max_age=seconds, path="/", httponly=True,
                        secure=config.secure, samesite="lax")

