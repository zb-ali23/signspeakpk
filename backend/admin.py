from datetime import timedelta
from email.message import EmailMessage
from getpass import getpass
import re
from secrets import token_urlsafe
import smtplib
import ssl
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import StringConstraints
from pymongo import ReadPreference, ReturnDocument

from .avatar import ROOT as AVATAR_ROOT, usable
from .core import Config, check_origin, create_indexes, db_client, digest, dummy_hash, hasher, now, state, verify_password
from .identity import Credentials, NewPassword, Password, Payload, administrator, public_user, throttle, throttle_key

router = APIRouter()
Search = Annotated[str, Query(max_length=100)]
Offset = Annotated[int, Query(ge=0, le=100000)]
Limit = Annotated[int, Query(ge=1, le=100)]
ACTIVE_ADMIN = {"role": "admin", "suspendedAt": {"$exists": False}, "recovery": {"$exists": False},
                "profile": {"$ne": None}, "passwordHash": {"$type": "string"}}


class Confirmation(Payload):
    adminPassword: Password
    confirm: Literal[True]


class Role(Confirmation):
    role: Literal["user", "admin"]


class AccountStatus(Confirmation):
    suspended: bool


class PasswordReset(Payload):
    token: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{43}$")]
    newPassword: NewPassword


def audit(db, actor, target, action, session, result="ok"):
    db.audit.insert_one({"actor": actor["_id"], "target": target, "action": action,
                         "createdAt": now(), "result": result}, session=session)


def search_accounts(value):
    term = re.compile(re.escape(value.strip()), re.IGNORECASE)
    return {"$or": [{"name": term}, {"email": term}]}


@router.get("/admin/overview")
def overview(request: Request, actor=Depends(administrator)):
    config, db = state(request)
    throttle(request, actor["_id"], 120, 60, "admin-read")
    db.command("ping")
    total = db.users.count_documents({})
    suspended = db.users.count_documents({"suspendedAt": {"$exists": True}})
    sentence = request.app.state.sentence_service
    speech = request.app.state.speech_service
    local = request.app.state.speech_provider == "mms"
    return {
        "users": {"total": total, "active": total - suspended, "suspended": suspended,
                  "admins": db.users.count_documents(ACTIVE_ADMIN)},
        "health": {"api": "ok", "database": "ok"},
        "modules": {
            "recognition": "simulation enabled" if config.environment == "development" and config.dev_simulation else "models unavailable",
            "sentences": "configured" if getattr(sentence, "key", "") and getattr(sentence, "model", "") else "unconfigured",
            "speech": "local provider selected" if local else (
                "configured" if getattr(speech, "key", "") and re.fullmatch(r"[a-z0-9]+", speech.region) else "unconfigured"),
            "avatar": sum(usable(entry, AVATAR_ROOT) for entry in request.app.state.avatar_manifest.signs),
            "google": "configured" if config.google_client_id and config.google_client_secret else "unconfigured",
            "recoveryEmail": "configured" if config.reset_mail_configured else "unconfigured",
        },
    }


@router.get("/admin/users")
def users(request: Request, q: Search = "", role: Literal["user", "admin"] | None = None,
          status: Literal["active", "suspended"] | None = None, offset: Offset = 0, limit: Limit = 25,
          actor=Depends(administrator)):
    _, db = state(request)
    throttle(request, actor["_id"], 120, 60, "admin-read")
    query = search_accounts(q) if q.strip() else {}
    if role:
        query["role"] = role
    if status:
        query["suspendedAt"] = {"$exists": status == "suspended"}
    rows = db.users.find(query).sort([("createdAt", -1), ("_id", -1)]).skip(offset).limit(limit)
    return {"items": [{**public_user(row), "lastLoginAt": row.get("lastLoginAt"),
                       "suspended": "suspendedAt" in row} for row in rows],
            "total": db.users.count_documents(query)}


@router.get("/admin/audit")
def audit_log(request: Request, q: Search = "", offset: Offset = 0, limit: Limit = 25, actor=Depends(administrator)):
    _, db = state(request)
    throttle(request, actor["_id"], 120, 60, "admin-read")
    query = {}
    if q.strip():
        term = re.compile(re.escape(q.strip()), re.IGNORECASE)
        query["$or"] = [{"action": term}, {"actor": term}, {"target": term}]
        if "@" in q:
            user = db.users.find_one({"email": q.strip().casefold()}, {"_id": 1})
            if user:
                query["$or"].extend([{"actor": user["_id"]}, {"target": user["_id"]}])
    rows = db.audit.find(query, {"actor": 1, "target": 1, "action": 1, "createdAt": 1, "result": 1})
    rows = rows.sort([("createdAt", -1), ("_id", -1)]).skip(offset).limit(limit)
    return {"items": [{"id": str(row["_id"]), "time": row["createdAt"],
                       **{key: row[key] for key in ("actor", "target", "action", "result")}} for row in rows],
            "total": db.audit.count_documents(query)}


def lock_admin(db, session):
    db.locks.update_one({"_id": "admin"}, {"$inc": {"version": 1}}, upsert=True, session=session)


def retain_admin(db, user, session):
    if user["role"] == "admin" and not db.users.find_one(
        {**ACTIVE_ADMIN, "_id": {"$ne": user["_id"]}}, {"_id": 1}, session=session
    ):
        raise HTTPException(409, "The last active administrator is protected.")


def invalidate_sessions(db, user, session, *, fields=None, unset=None):
    change = {"$inc": {"authVersion": 1}, "$unset": {"passwordReset": "", **(unset or {})}}
    if fields:
        change["$set"] = fields
    db.users.update_one({"_id": user["_id"]}, change, session=session)
    db.sessions.delete_many({"userId": user["_id"], "authVersion": {"$lte": user["authVersion"]}}, session=session)


def admin_mutation(request, actor, target, proof, operation):
    config, db = state(request)
    throttle(request, actor["_id"], 30, 60, "admin-write")
    failures = db.login_attempts.find_one({
        "_id": throttle_key(actor["_id"], config.login_window_seconds, "admin-reauth"),
    })
    if failures and failures["count"] >= config.login_limit:
        raise HTTPException(429, "Too many failed reauthentication attempts. Try again later.")
    encoded = actor.get("passwordHash")
    if not verify_password(encoded or dummy_hash, proof.adminPassword) or not encoded:
        throttle(request, actor["_id"], config.login_limit, config.login_window_seconds, "admin-reauth")
        raise HTTPException(401, "Invalid administrator password.")

    def transaction(session):
        lock_admin(db, session)
        if not db.users.find_one({**ACTIVE_ADMIN, "_id": actor["_id"], "authVersion": actor["authVersion"]},
                                 session=session):
            raise HTTPException(403, "Administrator access required.")
        user = db.users.find_one({"_id": target}, session=session)
        if not user:
            raise HTTPException(404, "Account not found.")
        return operation(session, user)

    with db.client.start_session() as session:
        return session.with_transaction(transaction, read_preference=ReadPreference.PRIMARY)


@router.put("/admin/users/{target}/role")
def change_role(target: str, data: Role, request: Request, actor=Depends(administrator)):
    _, db = state(request)

    def operation(session, user):
        if user["role"] == data.role:
            return {"ok": True}
        if data.role == "user":
            retain_admin(db, user, session)
        elif not user.get("profile") or not user.get("passwordHash") or user.get("recovery") or "suspendedAt" in user:
            raise HTTPException(409, "An administrator needs an active, completed account with a password.")
        invalidate_sessions(db, user, session, fields={"role": data.role})
        audit(db, actor, target, "role changed to " + data.role, session)
        return {"ok": True}

    return admin_mutation(request, actor, target, data, operation)


@router.patch("/admin/users/{target}/status")
def account_status(target: str, data: AccountStatus, request: Request, actor=Depends(administrator)):
    _, db = state(request)

    def operation(session, user):
        if data.suspended == ("suspendedAt" in user):
            return {"ok": True}
        if data.suspended:
            retain_admin(db, user, session)
            invalidate_sessions(db, user, session, fields={"suspendedAt": now()})
        else:
            invalidate_sessions(db, user, session, unset={"suspendedAt": ""})
        audit(db, actor, target, "account suspended" if data.suspended else "account reactivated", session)
        return {"ok": True}

    return admin_mutation(request, actor, target, data, operation)


@router.post("/admin/users/{target}/revoke-sessions")
def revoke_sessions(target: str, data: Confirmation, request: Request, actor=Depends(administrator)):
    _, db = state(request)

    def operation(session, user):
        invalidate_sessions(db, user, session)
        audit(db, actor, target, "sessions revoked", session)
        return {"ok": True}

    return admin_mutation(request, actor, target, data, operation)


def deliver_reset_link(config, recipient, url):
    if not config.reset_mail_configured:
        raise OSError("Reset email is unavailable.")
    message = EmailMessage()
    message["From"] = config.smtp_from
    message["To"] = recipient
    message["Subject"] = "SignSpeakPK password reset"
    message.set_content(f"Open this single-use link within 30 minutes to set a new password:\n\n{url}\n")
    with smtplib.SMTP_SSL(config.smtp_host, config.smtp_port, timeout=10,
                          context=ssl.create_default_context()) as mail:
        if config.smtp_username:
            mail.login(config.smtp_username, config.smtp_password)
        mail.send_message(message)


@router.post("/admin/users/{target}/reset-link")
def reset_link(target: str, data: Confirmation, request: Request, actor=Depends(administrator)):
    config, db = state(request)
    throttle(request, target, 5, 1800, "reset-email")
    token = token_urlsafe(32)
    fingerprint = digest(token)

    def operation(session, user):
        if not user.get("profile") or not user.get("passwordHash") or "suspendedAt" in user:
            raise HTTPException(409, "Reset links require an active password account.")
        retain_admin(db, user, session)
        db.users.update_one({"_id": target}, {"$set": {"passwordReset": {
            "hash": fingerprint, "expiresAt": now() + timedelta(minutes=30),
            "authVersion": user["authVersion"], "issuer": actor["_id"],
        }}}, session=session)
        audit(db, actor, target, "reset link issued", session)
        return user["email"]

    recipient = admin_mutation(request, actor, target, data, operation)
    try:
        deliver_reset_link(config, recipient, config.origin + "/reset-password#" + token)
    except (OSError, ValueError):
        db.users.update_one({"_id": target, "passwordReset.hash": fingerprint},
                            {"$unset": {"passwordReset": ""}})
        audit(db, actor, target, "reset email delivery", None, result="failed")
        raise HTTPException(503, "Password reset email is unavailable.") from None
    return {"ok": True}


@router.post("/auth/reset-password", dependencies=[Depends(check_origin)])
def consume_reset(data: PasswordReset, request: Request):
    config, db = state(request)
    throttle(request, request.client.host, config.login_limit * 4, config.login_window_seconds, "reset-ip")
    fingerprint = digest(data.token)
    throttle(request, fingerprint, config.login_limit, config.login_window_seconds, "reset-link")
    query = {"passwordReset.hash": fingerprint, "passwordReset.expiresAt": {"$gt": now()},
             "suspendedAt": {"$exists": False}}
    invalid = HTTPException(400, "The reset link is invalid or expired.")
    candidate = db.users.find_one(query)
    if not candidate or candidate["authVersion"] != candidate["passwordReset"]["authVersion"]:
        raise invalid
    encoded = hasher.hash(data.newPassword)

    def transaction(session):
        lock_admin(db, session)
        user = db.users.find_one({**query, "_id": candidate["_id"], "authVersion": candidate["authVersion"],
                                  "passwordReset.expiresAt": {"$gt": now()}}, session=session)
        if not user:
            raise invalid
        retain_admin(db, user, session)
        invalidate_sessions(db, user, session, fields={"passwordHash": encoded}, unset={"recovery": ""})
        audit(db, {"_id": user["passwordReset"]["issuer"]}, user["_id"], "reset link redeemed", session)

    with db.client.start_session() as session:
        session.with_transaction(transaction, read_preference=ReadPreference.PRIMARY)
    return {"ok": True}


def bootstrap():
    config = Config()
    email = Credentials(email=input("Registered administrator email: "), password="x").email
    password = getpass("Current account password: ")
    from .core import verify_password
    with db_client(config) as client:
        db = client[config.mongo_database]
        create_indexes(db)

        def transaction(session):
            db.locks.update_one({"_id": "admin"}, {"$inc": {"version": 1}}, upsert=True, session=session)
            if db.users.find_one({"role": "admin"}, session=session):
                raise SystemExit("An administrator already exists.")
            user = db.users.find_one({"email": email, "recovery": {"$exists": False}}, session=session)
            if not user or not user.get("passwordHash") or not verify_password(user["passwordHash"], password):
                raise SystemExit("Invalid registered password account.")
            db.users.update_one({"_id": user["_id"]}, {"$set": {"role": "admin"}, "$inc": {"authVersion": 1}},
                                session=session)
            audit(db, {"_id": "bootstrap"}, user["_id"], "first administrator provisioned", session)

        with client.start_session() as session:
            session.with_transaction(transaction)
    print("Administrator provisioned. Sign in again.")


if __name__ == "__main__":
    bootstrap()

