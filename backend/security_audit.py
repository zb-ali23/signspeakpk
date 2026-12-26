from base64 import b64decode
from binascii import Error
from contextvars import ContextVar
from datetime import UTC, timedelta
from hmac import compare_digest, digest
import json
import logging
from threading import Lock
from uuid import uuid4

from fastapi import HTTPException
from pymongo import ReturnDocument
from pymongo.errors import PyMongoError

from . import account_mail
from .core import now


logger = logging.getLogger(__name__)
SIGNED_PREFIX = "audit-v1-"
FIELDS = ("_id", "actor", "target", "action", "createdAt", "result")
request_id = ContextVar("security_request_id", default=None)
_alert_lock = Lock()
_fallback_windows = {}


def event(name, *, status=None, level=logging.INFO):
    fields = {"event": name, "request_id": request_id.get()}
    if status is not None:
        fields["http_status"] = status
    logger.log(level, "%s", json.dumps(fields, separators=(",", ":")))


def signal_alert(config, db, name, *, threshold=1, window=300):
    """Count only fixed event names, with one notification per threshold window."""
    timestamp = now()
    bucket = int(timestamp.timestamp()) // window
    key = f"security-monitor:{name}:{bucket}"
    try:
        row = db.login_attempts.find_one_and_update(
            {"_id": key}, {"$inc": {"count": 1}, "$setOnInsert": {"expiresAt": timestamp + timedelta(seconds=window)}},
            upsert=True, return_document=ReturnDocument.AFTER)
        reached = row["count"] == threshold
    except (PyMongoError, AttributeError):
        # Critical failures must remain alertable during a database outage.
        if name not in {"server_failure", "server_degraded"}:
            return
        with _alert_lock:
            reached = _fallback_windows.get(name) != bucket
            _fallback_windows[name] = bucket
    if reached:
        event(f"{name}_alert", level=logging.WARNING)
        if config.security_alert_email and config.reset_mail_configured:
            account_mail.notify(config, config.security_alert_email,
                                f"SignSpeakPK security alert: {name}. Request ID: {request_id.get() or 'unavailable'}.")


def signing_keys(config):
    # Use a dedicated key when configured. The existing MFA key can serve as a separated key source.
    source = config.audit_signing_keys or config.mfa_encryption_keys
    try:
        keys = [b64decode(item.strip(), altchars=b"-_", validate=True) for item in source.split(",") if item.strip()]
    except (ValueError, Error):
        keys = []
    if not keys or any(len(key) != 32 for key in keys):
        raise HTTPException(503, "Administrative audit is unavailable.")
    return [digest(key, b"SignSpeakPK audit integrity v1", "sha256") for key in keys]


def signature(record, key):
    content = {field: record[field] for field in FIELDS}
    timestamp = content["createdAt"]
    if timestamp.tzinfo is None:
        timestamp = timestamp.replace(tzinfo=UTC)
    content["createdAt"] = timestamp.astimezone(UTC).isoformat(timespec="milliseconds")
    encoded = json.dumps(content, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()
    return digest(key, encoded, "sha256").hex()


def audit(config, db, actor, target, action, session=None, result="ok"):
    record = {"_id": SIGNED_PREFIX + uuid4().hex, "actor": actor, "target": target, "action": action,
              "createdAt": now(), "result": result}
    record["seal"] = signature(record, signing_keys(config)[0])
    db.audit.insert_one(record, session=session)


def view_record(config, row):
    record_id = str(row["_id"])
    integrity = "legacy"
    if record_id.startswith(SIGNED_PREFIX) or "seal" in row:
        try:
            valid = any(compare_digest(row["seal"], signature(row, key)) for key in signing_keys(config))
        except (AttributeError, HTTPException, KeyError, TypeError, ValueError):
            valid = False
        if not valid:
            logger.warning("Administrative audit integrity check failed.")
            return {"id": record_id, "time": None, "actor": None, "target": None,
                    "action": "Audit integrity check failed", "result": "failed", "integrity": "invalid"}
        integrity = "verified"
    return {"id": record_id, "time": row["createdAt"], "integrity": integrity,
            **{field: row[field] for field in ("actor", "target", "action", "result")}}


def suspicious_access(config, db, actor, action):
    logger.warning("Suspicious administrative access: %s", action)
    try:
        audit(config, db, actor, "admin", action, result="alert")
    except (HTTPException, PyMongoError):
        logger.error("Administrative alert could not be recorded.")
    signal_alert(config, db, "suspicious_admin_access", window=900)
