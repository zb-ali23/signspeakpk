from datetime import UTC, timedelta
from hmac import compare_digest
from math import ceil
import re
from secrets import token_urlsafe
from typing import Annotated, Literal
from uuid import uuid4

from email_validator import EmailNotValidError
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, StringConstraints, field_validator, model_validator
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError, PyMongoError

from . import account_mail, password_policy, security_audit
from .core import (ENABLED_ACCOUNT, check_origin, digest, dummy_hash, hasher, normalize_email, now, set_cookie, state,
                   verify_password)

router = APIRouter()
Profile = Literal["deaf", "hearing"]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=100)]
Password = Annotated[str, StringConstraints(min_length=1, max_length=128)]
NewPassword = Annotated[str, StringConstraints(min_length=15, max_length=128)]
LinkToken = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{43}$")]
SessionDeviceId = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{32}$")]
RecordId = Annotated[str, StringConstraints(min_length=1, max_length=100)]
LOGIN_HISTORY_LIMIT = 20
DEVICE_LIMIT = 50
MFA_WINDOW = 300


class Payload(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


class Credentials(Payload):
    email: Annotated[str, StringConstraints(max_length=254)]
    password: Password
    remember: bool = False

    @field_validator("email")
    @classmethod
    def normalize(cls, value):
        try:
            return normalize_email(value)
        except EmailNotValidError as error:
            raise ValueError("Enter a valid email address.") from error


class Registration(Credentials):
    name: Name
    password: NewPassword
    confirmation: NewPassword
    communicationProfile: Profile

    @model_validator(mode="after")
    def check_confirmation(self):
        if self.password != self.confirmation:
            raise ValueError("Passwords do not match.")
        return self


class ChangePassword(Payload):
    currentPassword: Password
    newPassword: NewPassword


class VerifyEmail(Payload):
    token: LinkToken
    password: Password


class ProfilePatch(Payload):
    name: Name | None = None
    profile: Profile | None = None


def public_user(user):
    info = {key: user.get(key) for key in ("name", "email", "role", "profile", "createdAt")}
    return {**info, "id": user["_id"], "mustChangePassword": bool(user.get("recovery")),
            "googleLinked": bool(user.get("googleSubject")), "hasPassword": bool(user.get("passwordHash")),
            "mfaEnabled": bool(user.get("mfa"))}


def mfa_required(user):
    return user["role"] == "admin" or bool(user.get("mfa"))


def auth_response(user, token, remembered, verified=False):
    account = {**public_user(user), "mfaRequired": mfa_required(user) and not verified}
    return {"user": account, "csrfToken": digest("csrf:" + token), "remembered": remembered}


def session_window(config, remember, user):
    if user["role"] == "admin":
        return min(config.admin_absolute_seconds, config.absolute_seconds)
    return config.remember_seconds if remember else config.absolute_seconds


def session_idle(config, window, user):
    return min(window, config.admin_idle_seconds, config.idle_seconds) if user["role"] == "admin" else window


def session_is_live(config, row, user, timestamp):
    if user["role"] == "admin":
        created = row.get("createdAt")
        if not created or as_utc(created) + timedelta(seconds=session_window(config, False, user)) <= timestamp:
            return False
    idle = session_idle(config, row.get("idleWindow", config.idle_seconds), user)
    return as_utc(row["lastSeen"]) > timestamp - timedelta(seconds=idle)


def as_utc(value):
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def browser_family(request):
    agent = request.headers.get("user-agent", "").lower()
    for marker, family in (("edg/", "Edge"), ("edga/", "Edge"), ("edgios/", "Edge"), ("opr/", "Opera"),
                           ("fxios/", "Firefox"), ("firefox/", "Firefox"), ("crios/", "Chrome"),
                           ("chrome/", "Chrome"), ("safari/", "Safari")):
        if marker in agent:
            return family
    return None


def login_activity(request, method, timestamp):
    entry = {"signedInAt": timestamp, "method": method, "browser": browser_family(request)}
    return {"loginHistory": {"$each": [entry], "$position": 0, "$slice": LOGIN_HISTORY_LIMIT}}


def persist_session(request, user, recovery=False, transaction=None, remember=False, *,
                    verified=False, method=None, primary_at=None, recovered_at=None):
    config, db = state(request)
    previous = request.cookies.get(config.cookie)
    if previous:
        db.sessions.delete_one({"_id": digest(previous)}, session=transaction)
    token = token_urlsafe(32)
    timestamp = now()
    pending = mfa_required(user) and not verified
    remember = remember and user["role"] != "admin"
    window = MFA_WINDOW if pending else session_window(config, remember, user)
    idle = session_idle(config, config.remember_seconds if remember else config.idle_seconds, user)
    db.sessions.insert_one({"_id": digest(token), "userId": user["_id"],
                            "authVersion": user["authVersion"], "recovery": recovery, "remembered": remember,
                            "mfaVerified": verified, "mfaPending": pending, "mfaMethod": method,
                            "primaryAt": primary_at or (timestamp if method else None), "mfaRecoveredAt": recovered_at,
                            "deviceId": uuid4().hex, "browser": browser_family(request), "createdAt": timestamp,
                            "idleWindow": idle,
                            "expiresAt": timestamp + timedelta(seconds=window),
                            "lastSeen": timestamp}, session=transaction)
    if not db.users.find_one({"_id": user["_id"], "authVersion": user["authVersion"], **ENABLED_ACCOUNT},
                             {"_id": 1}, session=transaction):
        db.sessions.delete_one({"_id": digest(token)}, session=transaction)
        raise session_rejected(request, "Session expired. Sign in again.")
    return token


def send_session(request, response, user, token, remember=False, verified=False):
    config, _ = state(request)
    remember = remember and user["role"] != "admin"
    window = MFA_WINDOW if mfa_required(user) and not verified else session_window(config, remember, user)
    set_cookie(response, config, config.cookie, token, window)
    return auth_response(user, token, remember, verified)


def issue_session(request, response, user, remember=False, *, verified=False, method=None, recovery=False,
                  primary_at=None, recovered_at=None):
    token = persist_session(request, user, recovery=recovery, remember=remember, verified=verified,
                            method=method, primary_at=primary_at, recovered_at=recovered_at)
    return send_session(request, response, user, token, remember, verified)


def sign_in(request, response, user, remember=False, method="password"):
    _, db = state(request)
    timestamp = now()
    scope = {"_id": user["_id"], "authVersion": user["authVersion"], **ENABLED_ACCOUNT}
    if mfa_required(user):
        current = db.users.find_one(scope)
    else:
        current = db.users.find_one_and_update(
            scope, {"$set": {"lastLoginAt": timestamp}, "$push": login_activity(request, method, timestamp)},
            return_document=ReturnDocument.AFTER)
    if not current:
        raise HTTPException(401, "Invalid credentials.")
    result = issue_session(request, response, current, remember=remember, method=method)
    security_audit.event("authentication_mfa_required" if mfa_required(current) else "authentication_succeeded")
    return result


def read_session(request: Request):
    config, db = state(request)
    token = request.cookies.get(config.cookie)
    if not token or not re.fullmatch(r"[A-Za-z0-9_-]{43}", token):
        raise session_rejected(request, "Sign in to continue.")
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        check_origin(request)
    if request.url.path not in {"/api/auth/me", "/api/auth/google/callback"}:
        csrf = request.headers.get("X-CSRF-Token", "").encode()
        if not compare_digest(csrf, digest("csrf:" + token).encode()):
            security_audit.event("csrf_rejected", status=403)
            raise HTTPException(403, "Session changed. Refresh the account.",
                                headers={"X-Session-Changed": "true"})
    timestamp = now()
    base = {"_id": digest(token), "expiresAt": {"$gt": timestamp}}
    known = db.sessions.find_one(base)
    if known:
        user = db.users.find_one({"_id": known["userId"], "authVersion": known["authVersion"], **ENABLED_ACCOUNT})
        if user and session_is_live(config, known, user, timestamp):
            session = db.sessions.find_one_and_update(base, {"$max": {"lastSeen": timestamp}})
            if session:
                return user, token, session
    raise session_rejected(request, "Session expired. Sign in again.")


def session_user(request: Request):
    auth = read_session(request)
    if mfa_required(auth[0]) and not auth[2].get("mfaVerified"):
        raise HTTPException(403, "Complete two-factor authentication first.", headers={"X-Session-Changed": "true"})
    return auth


def session_rejected(request, message):
    # /me hydrates the client. Never ask it to trigger another hydration.
    headers = None
    if request.url.path not in {"/api/auth/me", "/api/auth/google/callback"} and request.headers.get("X-CSRF-Token"):
        headers = {"X-Session-Changed": "true"}
    return HTTPException(401, message, headers=headers)


def active_user(auth=Depends(session_user)):
    user, _, _ = auth
    if not user.get("profile") or user.get("recovery"):
        raise HTTPException(403, "Complete your account setup first.")
    return user


def administrator(request: Request, user=Depends(active_user)):
    if user["role"] != "admin":
        security_audit.event("administrator_access_denied", status=403)
        config, db = state(request)
        try:
            if throttle(request, user["_id"], 5, 900, "admin-access-denied") == 5:
                security_audit.suspicious_access(config, db, user["_id"], "repeated denied administrator access")
        except (HTTPException, PyMongoError):
            pass
        raise HTTPException(403, "Administrator access required.")
    return user


def new_user(name, email, profile, **fields):
    return {"_id": uuid4().hex, "name": name, "email": email, "profile": profile,
            "role": "user", "createdAt": now(), "authVersion": 0, **fields}


def throttle_key(key, seconds, scope):
    window = int(now().timestamp()) // seconds
    return f"{scope}:{digest(key)}:{window}"


def throttle(request, key, limit, seconds, scope):
    _, db = state(request)
    timestamp = now()
    identifier = throttle_key(key, seconds, scope)
    try:
        row = db.login_attempts.find_one_and_update(
            {"_id": identifier},
            {"$inc": {"count": 1}, "$setOnInsert": {"expiresAt": timestamp + timedelta(seconds=seconds)}},
            upsert=True, return_document=ReturnDocument.AFTER)
    except DuplicateKeyError:
        row = db.login_attempts.find_one_and_update(
            {"_id": identifier}, {"$inc": {"count": 1}}, return_document=ReturnDocument.AFTER)
    if row["count"] > limit:
        raise HTTPException(429, "Too many attempts. Try again later.",
                            headers={"Retry-After": str(seconds - int(timestamp.timestamp()) % seconds)})
    return row["count"]


def send_registration(config, db, record):
    token = token_urlsafe(32)
    key = digest(token)
    email = record["email"]
    try:
        if db.users.find_one({"email": email}, {"_id": 1}):
            return
        db.pending_registrations.insert_one({"_id": key, "account": record,
                                            "expiresAt": now() + timedelta(minutes=30)})
        try:
            account_mail.send(config, email, "Verify your SignSpeakPK email",
                              f"Verify your email within 30 minutes:\n\n{config.origin}/verify-email#{token}"
                              "\n\nEnter the password you chose at registration. Ignore unexpected requests.")
        except (OSError, ValueError):
            db.pending_registrations.delete_one({"_id": key})
            account_mail.logger.warning("Registration verification email delivery failed.")
    except PyMongoError:
        account_mail.logger.warning("Registration verification could not be issued.")


@router.post("/auth/register", status_code=201, dependencies=[Depends(check_origin)])
def register(data: Registration, request: Request, tasks: BackgroundTasks):
    config, db = state(request)
    throttle(request, request.client.host, config.login_limit * 4, config.login_window_seconds, "register-ip")
    throttle(request, data.email, 3, config.login_window_seconds, "register-email")
    if not config.reset_mail_configured:
        raise HTTPException(503, "Registration email is temporarily unavailable.")
    password_policy.check_compromised(data.password)
    record = new_user(data.name, data.email, data.communicationProfile, passwordHash=hasher.hash(data.password))
    tasks.add_task(send_registration, config, db, record)
    return {"ok": True}


@router.post("/auth/verify-email", dependencies=[Depends(check_origin)])
def verify_email(data: VerifyEmail, request: Request):
    config, db = state(request)
    key = digest(data.token)
    throttle(request, request.client.host, config.login_limit * 4, config.login_window_seconds, "verify-ip")
    throttle(request, key, config.login_limit, 1800, "verify-link")
    pending = db.pending_registrations.find_one({"_id": key, "expiresAt": {"$gt": now()}})
    invalid = HTTPException(400, "The verification link or password is invalid or expired.")
    if not pending or not verify_password(pending["account"]["passwordHash"], data.password):
        raise invalid
    if not db.pending_registrations.find_one({"_id": key, "expiresAt": {"$gt": now()}}, {"_id": 1}):
        raise invalid
    account = pending["account"]
    account["emailVerifiedAt"] = now()
    try:
        # The existing unique email index is the atomic claim. A replay cannot create another account.
        db.users.insert_one(account)
    except DuplicateKeyError:
        raise invalid from None
    try:
        db.pending_registrations.delete_one({"_id": key})
    except PyMongoError:
        account_mail.logger.warning("Consumed registration cleanup failed. TTL cleanup remains active.")
    return {"ok": True}


def login_failure(db, key, config, timestamp):
    attempts = db.login_attempts
    # A stale record can remain briefly before MongoDB's TTL sweeper runs.
    attempts.delete_one({"_id": key, "expiresAt": {"$lte": timestamp}})
    update = {"$inc": {"count": 1}, "$max": {"expiresAt": timestamp + timedelta(seconds=config.login_window_seconds)}}
    try:
        failure = attempts.find_one_and_update({"_id": key}, update, upsert=True, return_document=ReturnDocument.AFTER)
    except DuplicateKeyError:
        failure = attempts.find_one_and_update({"_id": key}, update, return_document=ReturnDocument.AFTER)
    if failure and failure["count"] >= config.login_limit:
        seconds = min(config.login_window_seconds, 5 * 2 ** min(failure["count"] - config.login_limit, 8))
        attempts.update_one({"_id": key}, {"$max": {"blockedUntil": timestamp + timedelta(seconds=seconds)}})
    return failure["count"] if failure else 0


@router.post("/auth/login", dependencies=[Depends(check_origin)])
def login(data: Credentials, request: Request, response: Response):
    config, db = state(request)
    throttle(request, request.client.host, config.login_limit * 10, config.login_window_seconds, "login-ip")
    attempt_id = "login-backoff:" + digest(data.email)
    timestamp = now()
    failures = db.login_attempts.find_one({"_id": attempt_id, "expiresAt": {"$gt": timestamp},
                                           "blockedUntil": {"$gt": timestamp}})
    if failures:
        retry_after = ceil((failures["blockedUntil"] - timestamp).total_seconds())
        raise HTTPException(429, "Too many failed attempts. Try again later.",
                            headers={"Retry-After": str(retry_after)})
    user = db.users.find_one({"email": data.email}) or {}
    recovery = user.get("recovery")
    encoded = recovery["hash"] if recovery else user.get("passwordHash")
    valid = verify_password(encoded or dummy_hash, data.password)
    if not (encoded and valid) or "suspendedAt" in user or "deactivatedAt" in user:
        security_audit.event("password_authentication_failed", status=401)
        count = login_failure(db, attempt_id, config, now())
        if count == config.login_limit:
            request.state.password_alert = True
        raise HTTPException(401, "Invalid email or password.")
    if recovery:
        def redeem(transaction):
            timestamp = now()
            scope = {"_id": user["_id"], "authVersion": user["authVersion"], "recovery.used": False,
                     "recovery.expiresAt": {"$gt": timestamp}, **ENABLED_ACCOUNT}
            if mfa_required(user):
                # The temporary credential is consumed only after successful second-factor proof.
                redeemed = db.users.find_one(scope, session=transaction)
            else:
                redeemed = db.users.find_one_and_update(
                    scope, {"$set": {"recovery.used": True, "lastLoginAt": timestamp},
                            "$push": login_activity(request, "temporary", timestamp)},
                    return_document=ReturnDocument.AFTER, session=transaction)
            if not redeemed:
                raise HTTPException(401, "Invalid email or password.")
            token = persist_session(request, redeemed, recovery=True, transaction=transaction,
                                    remember=data.remember, method="temporary")
            db.login_attempts.delete_one({"_id": attempt_id}, session=transaction)
            return redeemed, token

        with db.client.start_session() as transaction:
            redeemed, token = transaction.with_transaction(redeem)
        security_audit.event("authentication_mfa_required" if mfa_required(redeemed) else "authentication_succeeded")
        return send_session(request, response, redeemed, token, remember=data.remember)
    if hasher.check_needs_rehash(encoded):
        db.users.update_one({"_id": user["_id"], "authVersion": user["authVersion"], "passwordHash": encoded},
                            {"$set": {"passwordHash": hasher.hash(data.password)}})
    result = sign_in(request, response, user, remember=data.remember)
    db.login_attempts.delete_one({"_id": attempt_id})
    return result


@router.get("/auth/me")
def me(request: Request, auth=Depends(read_session)):
    user, token, session = auth
    config, _ = state(request)
    # Sessions created before the flag was stored can be identified by their idle window.
    remembered = session.get("remembered", session.get("idleWindow") == config.remember_seconds
                             and config.remember_seconds != config.idle_seconds)
    return auth_response(user, token, bool(remembered and user["role"] != "admin"), session.get("mfaVerified", False))


@router.post("/auth/logout", status_code=204)
def logout(request: Request, response: Response, auth=Depends(read_session)):
    config, db = state(request)
    db.sessions.delete_one({"_id": auth[2]["_id"]})
    forget_speech_session(request, auth[2]["_id"])
    security_audit.event("session_signed_out")
    response.delete_cookie(config.cookie, path="/", httponly=True, secure=config.secure, samesite="lax")


def forget_speech_session(request, session_id):
    forget = getattr(request.app.state.speech_service, "forget_session", None)
    if forget is not None:
        forget(session_id)


@router.post("/auth/logout-all", status_code=204)
def logout_all(request: Request, response: Response, tasks: BackgroundTasks, auth=Depends(session_user)):
    config, db = state(request)
    user, _, _ = auth
    throttle(request, user["_id"], 8, 60, "logout-all")
    updated = db.users.update_one({"_id": user["_id"], "authVersion": user["authVersion"]},
                                  {"$inc": {"authVersion": 1}})
    if not updated.modified_count:
        raise session_rejected(request, "Session expired. Sign in again.")
    # Generation invalidation takes effect before cleanup. Keep concurrent new sign-ins intact.
    try:
        db.sessions.delete_many({"userId": user["_id"], "authVersion": {"$lte": user["authVersion"]}})
    except PyMongoError:
        account_mail.logger.warning("Revoked sessions remain queued for TTL cleanup.")
    forget_speech_session(request, auth[2]["_id"])
    security_audit.event("all_sessions_revoked")
    tasks.add_task(account_mail.notify, config, user["email"], "Your SignSpeakPK account signed out from all devices.")
    response.delete_cookie(config.cookie, path="/", httponly=True, secure=config.secure, samesite="lax")


@router.get("/auth/sessions")
def list_sessions(request: Request, auth=Depends(session_user)):
    config, db = state(request)
    user = active_user(auth)
    throttle(request, user["_id"], 60, 60, "device-list")
    current = auth[2]["_id"]
    timestamp = now()
    scope = {"userId": user["_id"], "authVersion": user["authVersion"]}
    rows = db.sessions.find({**scope, "expiresAt": {"$gt": timestamp}}).sort("lastSeen", -1)
    devices = []
    has_more = False
    for row in rows:
        if row["_id"] != current and not session_is_live(config, row, user, timestamp):
            continue
        if len(devices) == DEVICE_LIMIT:
            has_more = True
            break
        if "deviceId" not in row:
            key = {**scope, "_id": row["_id"]}
            row = db.sessions.find_one_and_update(
                {**key, "deviceId": {"$exists": False}}, {"$set": {"deviceId": uuid4().hex}},
                return_document=ReturnDocument.AFTER) or db.sessions.find_one(key)
            if not row:
                continue
        devices.append({"id": row["deviceId"], "browser": row.get("browser"),
                        "createdAt": row.get("createdAt"), "lastSeen": row["lastSeen"],
                        "current": row["_id"] == current})
    history = [{field: entry.get(field) for field in ("signedInAt", "method", "browser")}
               for entry in user.get("loginHistory", [])]
    return {"devices": devices, "hasMore": has_more, "loginHistory": history}


@router.delete("/auth/sessions/{device_id}", status_code=204)
def revoke_device(device_id: SessionDeviceId, request: Request, tasks: BackgroundTasks, auth=Depends(session_user)):
    config, db = state(request)
    user = active_user(auth)
    throttle(request, user["_id"], 30, 60, "device-revoke")
    removed = db.sessions.find_one_and_delete({"deviceId": device_id, "userId": user["_id"],
                                               "authVersion": user["authVersion"], "_id": {"$ne": auth[2]["_id"]}},
                                              projection={"_id": 1})
    if not removed:
        raise HTTPException(404, "Session not found.")
    forget_speech_session(request, removed["_id"])
    security_audit.event("device_session_revoked")
    tasks.add_task(account_mail.notify, config, user["email"], "One of your SignSpeakPK devices was signed out remotely.")


@router.post("/auth/change-password")
def change_password(data: ChangePassword, request: Request, response: Response, tasks: BackgroundTasks,
                    auth=Depends(session_user)):
    config, db = state(request)
    user, _, session = auth
    throttle(request, user["_id"], config.login_limit, config.login_window_seconds, "change-password")
    if not user.get("profile"):
        raise HTTPException(403, "Complete your account setup first.")
    recovery = user.get("recovery")
    if recovery and (not session["recovery"] or not db.users.find_one(
        {"_id": user["_id"], "recovery.expiresAt": {"$gt": now()}}
    )):
        raise HTTPException(401, "Temporary password expired.")
    encoded = recovery["hash"] if recovery else user.get("passwordHash")
    if not encoded or not verify_password(encoded, data.currentPassword):
        raise HTTPException(401, "Invalid current password.")
    if verify_password(encoded, data.newPassword):
        raise HTTPException(422, "Choose a different password.")
    password_policy.check_compromised(data.newPassword)
    query = {"_id": user["_id"], "authVersion": user["authVersion"]}
    if recovery:
        query["recovery.expiresAt"] = {"$gt": now()}
    changed = db.users.find_one_and_update(
        query,
        {"$set": {"passwordHash": hasher.hash(data.newPassword)}, "$unset": {"recovery": "", "passwordReset": ""},
         "$inc": {"authVersion": 1}}, return_document=ReturnDocument.AFTER)
    if not changed:
        raise HTTPException(409, "Account changed. Sign in again.")
    db.sessions.delete_many({"userId": user["_id"], "authVersion": {"$lt": changed["authVersion"]}})
    tasks.add_task(account_mail.notify, config, changed["email"], "Your SignSpeakPK password was changed.")
    return issue_session(request, response, changed, verified=session.get("mfaVerified", False))


@router.patch("/users/me")
def update_profile(data: ProfilePatch, request: Request, user=Depends(active_user)):
    _, db = state(request)
    throttle(request, user["_id"], 30, 60, "profile-write")
    patch = data.model_dump(exclude_none=True)
    if patch:
        user = db.users.find_one_and_update({"_id": user["_id"], "authVersion": user["authVersion"]}, {"$set": patch},
                                            return_document=ReturnDocument.AFTER)
        if not user:
            raise session_rejected(request, "Session expired. Sign in again.")
    return {"user": public_user(user)}

