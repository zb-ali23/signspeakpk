from datetime import timedelta
from hmac import compare_digest
from secrets import token_urlsafe
from typing import Annotated, Literal
from uuid import uuid4

from email_validator import EmailNotValidError, validate_email
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import AfterValidator, BaseModel, ConfigDict, StringConstraints, field_validator, model_validator
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from .core import (check_origin, digest, dummy_hash, hasher, now, set_cookie, state,
                   verify_password)

router = APIRouter()
Profile = Literal["deaf", "hearing"]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=100)]
Password = Annotated[str, StringConstraints(min_length=1, max_length=128)]


def require_password_policy(password):
    if not any(char.isalpha() for char in password) or not any(char.isdigit() for char in password):
        raise ValueError("Use at least one letter and one number.")
    return password


NewPassword = Annotated[str, StringConstraints(min_length=8, max_length=128), AfterValidator(require_password_policy)]


class Payload(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Credentials(Payload):
    email: Annotated[str, StringConstraints(max_length=254)]
    password: Password
    remember: bool = False

    @field_validator("email")
    @classmethod
    def normalize(cls, value):
        try:
            return validate_email(value.strip(), check_deliverability=False).normalized.casefold()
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


class ProfilePatch(Payload):
    name: Name | None = None
    profile: Profile | None = None


def public_user(user):
    info = {key: user.get(key) for key in ("name", "email", "role", "profile", "createdAt")}
    return {**info, "id": user["_id"], "mustChangePassword": bool(user.get("recovery")),
            "googleLinked": bool(user.get("googleSubject")), "hasPassword": bool(user.get("passwordHash"))}


def auth_response(user, token, remembered):
    return {"user": public_user(user), "csrfToken": digest("csrf:" + token), "remembered": remembered}


def session_window(config, remember):
    return config.remember_seconds if remember else config.absolute_seconds


def persist_session(request, user, recovery=False, transaction=None, remember=False):
    config, db = state(request)
    previous = request.cookies.get(config.cookie)
    if previous:
        db.sessions.delete_one({"_id": digest(previous)}, session=transaction)
    token = token_urlsafe(32)
    timestamp = now()
    window = session_window(config, remember)
    db.sessions.insert_one({"_id": digest(token), "userId": user["_id"],
                            "authVersion": user["authVersion"], "recovery": recovery, "remembered": remember,
                            "idleWindow": config.remember_seconds if remember else config.idle_seconds,
                            "expiresAt": timestamp + timedelta(seconds=window),
                            "lastSeen": timestamp}, session=transaction)
    return token


def send_session(request, response, user, token, remember=False):
    config, _ = state(request)
    set_cookie(response, config, config.cookie, token, session_window(config, remember))
    return auth_response(user, token, remember)


def issue_session(request, response, user, remember=False):
    return send_session(request, response, user, persist_session(request, user, remember=remember),
                        remember=remember)


def sign_in(request, response, user, remember=False):
    _, db = state(request)
    current = db.users.find_one_and_update(
        {"_id": user["_id"], "authVersion": user["authVersion"], "suspendedAt": {"$exists": False}},
        {"$set": {"lastLoginAt": now()}}, return_document=ReturnDocument.AFTER)
    if not current:
        raise HTTPException(401, "Invalid credentials.")
    return issue_session(request, response, current, remember=remember)


def session_user(request: Request):
    config, db = state(request)
    token = request.cookies.get(config.cookie)
    if not token:
        raise HTTPException(401, "Sign in to continue.")
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        check_origin(request)
    if request.url.path not in {"/api/auth/me", "/api/auth/google/callback"}:
        csrf = request.headers.get("X-CSRF-Token", "").encode()
        if not compare_digest(csrf, digest("csrf:" + token).encode()):
            raise HTTPException(403, "Session changed. Refresh the account.",
                                headers={"X-Session-Changed": "true"})
    timestamp = now()
    base = {"_id": digest(token), "expiresAt": {"$gt": timestamp}}
    known = db.sessions.find_one(base)
    if known:
        idle = timedelta(seconds=known.get("idleWindow", config.idle_seconds))
        session = db.sessions.find_one_and_update(
            {**base, "lastSeen": {"$gt": timestamp - idle}}, {"$max": {"lastSeen": timestamp}})
        if session:
            user = db.users.find_one({"_id": session["userId"], "authVersion": session["authVersion"],
                                      "suspendedAt": {"$exists": False}})
            if user:
                return user, token, session
    raise HTTPException(401, "Session expired. Sign in again.")


def active_user(auth=Depends(session_user)):
    user, _, _ = auth
    if not user.get("profile") or user.get("recovery"):
        raise HTTPException(403, "Complete your account setup first.")
    return user


def administrator(user=Depends(active_user)):
    if user["role"] != "admin":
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


@router.post("/auth/register", status_code=201, dependencies=[Depends(check_origin)])
def register(data: Registration, request: Request):
    config, db = state(request)
    throttle(request, request.client.host, config.login_limit * 4, config.login_window_seconds, "register-ip")
    record = new_user(data.name, data.email, data.communicationProfile, passwordHash=hasher.hash(data.password))
    try:
        db.users.insert_one(record)
    except DuplicateKeyError:
        raise HTTPException(409, "This email is already registered.")
    return {"ok": True}


@router.post("/auth/login", dependencies=[Depends(check_origin)])
def login(data: Credentials, request: Request, response: Response):
    config, db = state(request)
    throttle(request, request.client.host, config.login_limit * 10, config.login_window_seconds, "login-ip")
    attempt_id = throttle_key(data.email, config.login_window_seconds, "login-email")
    failures = db.login_attempts.find_one({"_id": attempt_id})
    if failures and failures["count"] >= config.login_limit:
        raise HTTPException(429, "Too many failed attempts. Try again later.")
    user = db.users.find_one({"email": data.email}) or {}
    recovery = user.get("recovery")
    encoded = recovery["hash"] if recovery else user.get("passwordHash")
    valid = verify_password(encoded or dummy_hash, data.password)
    if not (encoded and valid) or "suspendedAt" in user:
        throttle(request, data.email, config.login_limit, config.login_window_seconds, "login-email")
        raise HTTPException(401, "Invalid email or password.")
    if recovery:
        def redeem(transaction):
            redeemed = db.users.find_one_and_update(
                {"_id": user["_id"], "authVersion": user["authVersion"], "recovery.used": False,
                 "recovery.expiresAt": {"$gt": now()}, "suspendedAt": {"$exists": False}},
                {"$set": {"recovery.used": True, "lastLoginAt": now()}},
                return_document=ReturnDocument.AFTER, session=transaction)
            if not redeemed:
                raise HTTPException(401, "Invalid email or password.")
            token = persist_session(request, redeemed, recovery=True, transaction=transaction,
                                    remember=data.remember)
            db.login_attempts.delete_one({"_id": attempt_id}, session=transaction)
            return redeemed, token

        with db.client.start_session() as transaction:
            redeemed, token = transaction.with_transaction(redeem)
        return send_session(request, response, redeemed, token, remember=data.remember)
    db.login_attempts.delete_one({"_id": attempt_id})
    return sign_in(request, response, user, remember=data.remember)


@router.get("/auth/me")
def me(request: Request, auth=Depends(session_user)):
    user, token, session = auth
    config, _ = state(request)
    # Sessions created before the flag was stored can be identified by their idle window.
    remembered = session.get("remembered", session.get("idleWindow") == config.remember_seconds
                             and config.remember_seconds != config.idle_seconds)
    return auth_response(user, token, remembered)


@router.post("/auth/logout", status_code=204)
def logout(request: Request, response: Response, auth=Depends(session_user)):
    config, db = state(request)
    db.sessions.delete_one({"_id": auth[2]["_id"]})
    response.delete_cookie(config.cookie, path="/", httponly=True, secure=config.secure, samesite="lax")


@router.post("/auth/change-password")
def change_password(data: ChangePassword, request: Request, response: Response, auth=Depends(session_user)):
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
    changed = db.users.find_one_and_update(
        {"_id": user["_id"], "authVersion": user["authVersion"]},
        {"$set": {"passwordHash": hasher.hash(data.newPassword)}, "$unset": {"recovery": ""},
         "$inc": {"authVersion": 1}}, return_document=ReturnDocument.AFTER)
    if not changed:
        raise HTTPException(409, "Account changed. Sign in again.")
    db.sessions.delete_many({"userId": user["_id"], "authVersion": {"$lt": changed["authVersion"]}})
    return issue_session(request, response, changed)


@router.patch("/users/me")
def update_profile(data: ProfilePatch, request: Request, user=Depends(active_user)):
    _, db = state(request)
    patch = data.model_dump(exclude_none=True)
    if patch:
        user = db.users.find_one_and_update({"_id": user["_id"]}, {"$set": patch},
                                            return_document=ReturnDocument.AFTER)
    return {"user": public_user(user)}

