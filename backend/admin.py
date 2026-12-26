from datetime import timedelta
from getpass import getpass
import re
from secrets import token_urlsafe
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from pydantic import StringConstraints, field_validator
from pymongo import ReadPreference, ReturnDocument

from . import account_mail, password_policy, security_audit
from .avatar import ROOT as AVATAR_ROOT, usable
from .core import ENABLED_ACCOUNT, Config, check_origin, create_indexes, db_client, digest, dummy_hash, hasher, now, state, verify_password
from .identity import (Credentials, LinkToken, NewPassword, Password, Payload, RecordId, administrator,
                       public_user, session_user, throttle, throttle_key)

router = APIRouter()
Search = Annotated[str, Query(max_length=100)]
Offset = Annotated[int, Query(ge=0, le=100000)]
Limit = Annotated[int, Query(ge=1, le=100)]
PRIVILEGED_ACCOUNT = {**ENABLED_ACCOUNT, "recovery": {"$exists": False}, "profile": {"$in": ["deaf", "hearing"]},
                      "passwordHash": {"$type": "string"}, "mfa.secret": {"$type": "string"}}
ACTIVE_ADMIN = {"role": "admin", **PRIVILEGED_ACCOUNT}


class Confirmation(Payload):
    adminPassword: Password
    confirm: Literal[True]

    @field_validator("confirm", mode="before")
    @classmethod
    def confirmed(cls, value):
        if value is not True:
            raise ValueError("Confirmation is required.")
        return value


class Role(Confirmation):
    role: Literal["user", "admin"]


class AccountStatus(Confirmation):
    suspended: bool


class Activation(Confirmation):
    deactivated: bool


class DeleteAccount(Confirmation):
    confirmEmail: Annotated[str, StringConstraints(min_length=1, max_length=254)]


class PasswordReset(Payload):
    token: LinkToken
    newPassword: NewPassword


def search_accounts(value):
    term = re.compile(re.escape(value.strip()), re.IGNORECASE)
    return {"$or": [{"name": term}, {"email": term}]}


@router.get("/admin/overview")
def overview(request: Request, actor=Depends(administrator)):
    config, db = state(request)
    throttle(request, actor["_id"], 120, 60, "admin-read")
    db.command("ping")
    total = db.users.count_documents({})
    suspended = db.users.count_documents({"suspendedAt": {"$exists": True}, "deactivatedAt": {"$exists": False}})
    deactivated = db.users.count_documents({"deactivatedAt": {"$exists": True}})
    sentence = request.app.state.sentence_service
    speech = request.app.state.speech_service
    local = request.app.state.speech_provider == "mms"
    return {
        "users": {"total": total, "active": total - suspended - deactivated, "suspended": suspended,
                  "deactivated": deactivated,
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
          status: Literal["active", "suspended", "deactivated"] | None = None, offset: Offset = 0, limit: Limit = 25,
          actor=Depends(administrator)):
    _, db = state(request)
    throttle(request, actor["_id"], 120, 60, "admin-read")
    query = search_accounts(q) if q.strip() else {}
    if role:
        query["role"] = role
    if status == "active":
        query.update(ENABLED_ACCOUNT)
    elif status == "suspended":
        query.update({"suspendedAt": {"$exists": True}, "deactivatedAt": {"$exists": False}})
    elif status == "deactivated":
        query["deactivatedAt"] = {"$exists": True}
    rows = db.users.find(query).sort([("createdAt", -1), ("_id", -1)]).skip(offset).limit(limit)
    return {"items": [{**public_user(row), "lastLoginAt": row.get("lastLoginAt"),
                       "suspended": "suspendedAt" in row, "deactivated": "deactivatedAt" in row} for row in rows],
            "total": db.users.count_documents(query)}


@router.get("/admin/audit")
def audit_log(request: Request, q: Search = "", offset: Offset = 0, limit: Limit = 25, actor=Depends(administrator)):
    config, db = state(request)
    throttle(request, actor["_id"], 120, 60, "admin-read")
    query = {}
    if q.strip():
        term = re.compile(re.escape(q.strip()), re.IGNORECASE)
        query["$or"] = [{"action": term}, {"actor": term}, {"target": term}]
        if "@" in q:
            user = db.users.find_one({"email": q.strip().casefold()}, {"_id": 1})
            if user:
                query["$or"].extend([{"actor": user["_id"]}, {"target": user["_id"]}])
    rows = db.audit.find(query, {"actor": 1, "target": 1, "action": 1, "createdAt": 1, "result": 1, "seal": 1})
    rows = rows.sort([("createdAt", -1), ("_id", -1)]).skip(offset).limit(limit)
    return {"items": [security_audit.view_record(config, row) for row in rows],
            "total": db.audit.count_documents(query)}


def lock_admin(db, session):
    db.locks.update_one({"_id": "admin"}, {"$inc": {"version": 1}}, upsert=True, session=session)


def retain_admin(db, user, session):
    if user["role"] == "admin" and not db.users.find_one(
        {**ACTIVE_ADMIN, "_id": {"$ne": user["_id"]}}, {"_id": 1}, session=session
    ):
        raise HTTPException(409, "The last active administrator is protected.")


def invalidate_sessions(db, user, session, *, fields=None, unset=None):
    change = {"$inc": {"authVersion": 1}, "$unset": {"passwordReset": "", "mfaGrant": "", **(unset or {})}}
    if fields:
        change["$set"] = fields
    db.users.update_one({"_id": user["_id"]}, change, session=session)
    db.sessions.delete_many({"userId": user["_id"], "authVersion": {"$lte": user["authVersion"]}}, session=session)
    db.mfa_enrollments.delete_many({"userId": user["_id"]}, session=session)


def admin_mutation(request, actor, target, proof, operation, tasks):
    config, db = state(request)
    throttle(request, actor["_id"], 30, 60, "admin-write")
    failures = db.login_attempts.find_one({
        "_id": throttle_key(actor["_id"], config.login_window_seconds, "admin-reauth"),
    })
    if failures and failures["count"] >= config.login_limit:
        raise HTTPException(429, "Too many failed reauthentication attempts. Try again later.")
    encoded = actor.get("passwordHash")
    if not verify_password(encoded or dummy_hash, proof.adminPassword) or not encoded:
        if throttle(request, actor["_id"], config.login_limit, config.login_window_seconds, "admin-reauth") == config.login_limit:
            security_audit.suspicious_access(config, db, actor["_id"], "repeated administrator reauthentication failures")
        raise HTTPException(401, "Invalid administrator password.")
    session_user(request)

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
        outcome = session.with_transaction(transaction, read_preference=ReadPreference.PRIMARY)
    if outcome is not None:
        security_audit.event("privileged_change_committed")
        tasks.add_task(security_audit.signal_alert, config, db, "privileged_change")
    return outcome


@router.put("/admin/users/{target}/role")
def change_role(target: RecordId, data: Role, request: Request, tasks: BackgroundTasks, actor=Depends(administrator)):
    config, db = state(request)

    def operation(session, user):
        if user["role"] == data.role:
            return None
        if data.role == "user":
            retain_admin(db, user, session)
        elif not db.users.find_one({"_id": target, **PRIVILEGED_ACCOUNT}, {"_id": 1}, session=session):
            raise HTTPException(409, "Promotion requires an active, completed account with a password and two-factor authentication.")
        invalidate_sessions(db, user, session, fields={"role": data.role})
        security_audit.audit(config, db, actor["_id"], target, "role changed to " + data.role, session)
        return user["email"]

    recipient = admin_mutation(request, actor, target, data, operation, tasks)
    if recipient:
        tasks.add_task(account_mail.notify, config, recipient, "Your SignSpeakPK account permissions were changed.")
    return {"ok": True}


@router.patch("/admin/users/{target}/status")
def account_status(target: RecordId, data: AccountStatus, request: Request, tasks: BackgroundTasks, actor=Depends(administrator)):
    config, db = state(request)

    def operation(session, user):
        if data.suspended == ("suspendedAt" in user):
            return None
        if data.suspended:
            retain_admin(db, user, session)
            invalidate_sessions(db, user, session, fields={"suspendedAt": now()})
        else:
            invalidate_sessions(db, user, session, unset={"suspendedAt": ""})
        security_audit.audit(config, db, actor["_id"], target, "account suspended" if data.suspended else "account reactivated", session)
        return user["email"]

    recipient = admin_mutation(request, actor, target, data, operation, tasks)
    if recipient:
        tasks.add_task(account_mail.notify, config, recipient, "Your SignSpeakPK account status was changed.")
    return {"ok": True}


@router.patch("/admin/users/{target}/activation")
def activation(target: RecordId, data: Activation, request: Request, tasks: BackgroundTasks, actor=Depends(administrator)):
    config, db = state(request)

    def operation(session, user):
        if data.deactivated == ("deactivatedAt" in user):
            return None
        if data.deactivated:
            retain_admin(db, user, session)
            invalidate_sessions(db, user, session, fields={"deactivatedAt": now()})
        else:
            invalidate_sessions(db, user, session, unset={"deactivatedAt": ""})
        security_audit.audit(config, db, actor["_id"], target,
                             "account deactivated" if data.deactivated else "account deactivation lifted", session)
        return user["email"]

    recipient = admin_mutation(request, actor, target, data, operation, tasks)
    if recipient:
        tasks.add_task(account_mail.notify, config, recipient, "Your SignSpeakPK account activation status was changed.")
    return {"ok": True}


@router.delete("/admin/users/{target}")
def delete_account(target: RecordId, data: DeleteAccount, request: Request, tasks: BackgroundTasks, actor=Depends(administrator)):
    config, db = state(request)

    def operation(session, user):
        retain_admin(db, user, session)
        if "deactivatedAt" not in user:
            raise HTTPException(409, "Deactivate the account before deleting it.")
        if data.confirmEmail.strip().casefold() != user["email"]:
            raise HTTPException(422, "Enter the exact account email to confirm deletion.")
        db.users.delete_one({"_id": target}, session=session)
        for collection in (db.sessions, db.workflows, db.history, db.feedback, db.mfa_enrollments):
            collection.delete_many({"userId": target}, session=session)
        db.history_receipts.delete_many({"_id": re.compile("^" + re.escape(target + ":"))}, session=session)
        db.oauth_states.delete_many({"link.userId": target}, session=session)
        db.pending_registrations.delete_many({"account.email": user["email"]}, session=session)
        security_audit.audit(config, db, actor["_id"], target, "account permanently deleted", session)
        return user["email"]

    recipient = admin_mutation(request, actor, target, data, operation, tasks)
    tasks.add_task(account_mail.notify, config, recipient, "Your SignSpeakPK account was permanently deleted.")
    return {"ok": True}


@router.post("/admin/users/{target}/revoke-sessions")
def revoke_sessions(target: RecordId, data: Confirmation, request: Request, tasks: BackgroundTasks, actor=Depends(administrator)):
    config, db = state(request)

    def operation(session, user):
        invalidate_sessions(db, user, session)
        security_audit.audit(config, db, actor["_id"], target, "sessions revoked", session)
        return user["email"]

    recipient = admin_mutation(request, actor, target, data, operation, tasks)
    tasks.add_task(account_mail.notify, config, recipient, "Your SignSpeakPK sessions were signed out by an administrator.")
    return {"ok": True}


def deliver_reset_link(config, recipient, url):
    account_mail.send(config, recipient, "SignSpeakPK password reset",
                      f"Open this single-use link within 30 minutes to set a new password:\n\n{url}\n")


@router.post("/admin/users/{target}/reset-link")
def reset_link(target: RecordId, data: Confirmation, request: Request, tasks: BackgroundTasks, actor=Depends(administrator)):
    config, db = state(request)
    throttle(request, target, 5, 1800, "reset-email")
    token = token_urlsafe(32)
    fingerprint = digest(token)

    def operation(session, user):
        if not user.get("profile") or not user.get("passwordHash") or "suspendedAt" in user or "deactivatedAt" in user:
            raise HTTPException(409, "Reset links require an active password account.")
        retain_admin(db, user, session)
        db.users.update_one({"_id": target}, {"$set": {"passwordReset": {
            "hash": fingerprint, "expiresAt": now() + timedelta(minutes=30),
            "authVersion": user["authVersion"], "issuer": actor["_id"],
        }}}, session=session)
        security_audit.audit(config, db, actor["_id"], target, "reset link issued", session)
        return user["email"]

    recipient = admin_mutation(request, actor, target, data, operation, tasks)
    try:
        deliver_reset_link(config, recipient, config.origin + "/reset-password#" + token)
    except (OSError, ValueError):
        db.users.update_one({"_id": target, "passwordReset.hash": fingerprint},
                            {"$unset": {"passwordReset": ""}})
        security_audit.audit(config, db, actor["_id"], target, "reset email delivery", result="failed")
        raise HTTPException(503, "Password reset email is unavailable.") from None
    return {"ok": True}


@router.post("/auth/reset-password", dependencies=[Depends(check_origin)])
def consume_reset(data: PasswordReset, request: Request, tasks: BackgroundTasks):
    config, db = state(request)
    throttle(request, request.client.host, config.login_limit * 4, config.login_window_seconds, "reset-ip")
    fingerprint = digest(data.token)
    throttle(request, fingerprint, config.login_limit, config.login_window_seconds, "reset-link")
    query = {"passwordReset.hash": fingerprint, "passwordReset.expiresAt": {"$gt": now()},
             **ENABLED_ACCOUNT}
    invalid = HTTPException(400, "The reset link is invalid or expired.")
    candidate = db.users.find_one(query)
    if not candidate or candidate["authVersion"] != candidate["passwordReset"]["authVersion"]:
        raise invalid
    if candidate.get("passwordHash") and verify_password(candidate["passwordHash"], data.newPassword):
        raise HTTPException(422, "Choose a different password.")
    password_policy.check_compromised(data.newPassword)
    encoded = hasher.hash(data.newPassword)

    def transaction(session):
        lock_admin(db, session)
        user = db.users.find_one({**query, "_id": candidate["_id"], "authVersion": candidate["authVersion"],
                                  "passwordReset.expiresAt": {"$gt": now()}}, session=session)
        if not user:
            raise invalid
        retain_admin(db, user, session)
        invalidate_sessions(db, user, session, fields={"passwordHash": encoded}, unset={"recovery": ""})
        security_audit.audit(config, db, user["passwordReset"]["issuer"], user["_id"], "reset link redeemed", session)
        return user["email"]

    with db.client.start_session() as session:
        recipient = session.with_transaction(transaction, read_preference=ReadPreference.PRIMARY)
    tasks.add_task(account_mail.notify, config, recipient, "Your SignSpeakPK password was reset.")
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
            user = db.users.find_one({"email": email, "recovery": {"$exists": False},
                                      "profile": {"$in": ["deaf", "hearing"]}, **ENABLED_ACCOUNT}, session=session)
            if not user or not user.get("passwordHash") or not verify_password(user["passwordHash"], password):
                raise SystemExit("Invalid registered password account.")
            invalidate_sessions(db, user, session, fields={"role": "admin"})
            security_audit.audit(config, db, "bootstrap", user["_id"], "first administrator provisioned", session)

        with client.start_session() as session:
            session.with_transaction(transaction)
    print("Administrator provisioned. Sign in again.")


if __name__ == "__main__":
    bootstrap()

