from argparse import ArgumentParser
from base64 import b64encode
from datetime import timedelta
from hmac import compare_digest
import re
from secrets import token_hex, token_urlsafe
from typing import Annotated

from cryptography.fernet import Fernet, InvalidToken, MultiFernet
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from pydantic import StringConstraints
from pymongo import ReadPreference, ReturnDocument
import pyotp
import qrcode
from qrcode.image.svg import SvgPathFillImage

from . import account_mail, security_audit
from .core import ENABLED_ACCOUNT, Config, claim_account_write, db_client, digest, now, state, verify_password
from .identity import (Credentials, LinkToken, MFA_WINDOW, Password, Payload, active_user, login_activity,
                       persist_session, read_session, send_session, session_user, throttle)

router = APIRouter(prefix="/auth/mfa")
Code = Annotated[str, StringConstraints(min_length=1, max_length=64)]


class Proof(Payload):
    code: Code


class Reauthentication(Payload):
    password: Password | None = None
    code: Code | None = None


class Enrollment(Reauthentication):
    grant: LinkToken | None = None


class Confirmation(Proof):
    enrollmentId: LinkToken


def cipher(config):
    try:
        keys = [Fernet(key.strip()) for key in config.mfa_encryption_keys.split(",") if key.strip()]
        return MultiFernet(keys)
    except (ValueError, TypeError):
        raise HTTPException(503, "Two-factor authentication is temporarily unavailable.") from None


def secret_from(encrypted, config, user_id):
    try:
        owner, secret = cipher(config).decrypt(encrypted.encode()).decode().split(":", 1)
        if owner != user_id:
            raise InvalidToken
        return secret
    except (InvalidToken, ValueError):
        raise HTTPException(503, "Two-factor authentication is temporarily unavailable.") from None


def matching_step(secret, code, timestamp):
    if not re.fullmatch(r"[0-9]{6}", code):
        return None
    totp = pyotp.TOTP(secret)
    current = int(timestamp.timestamp()) // totp.interval
    for step in (current, current - 1, current + 1):
        if compare_digest(totp.generate_otp(step), code):
            return step
    return None


def account_scope(user):
    return {"_id": user["_id"], "authVersion": user["authVersion"], **ENABLED_ACCOUNT}


def invalid_code():
    return HTTPException(401, "The authenticator or recovery code is invalid, expired or already used.")


def finish_login(request, method, timestamp, scope, change):
    change.setdefault("$set", {})["lastLoginAt"] = timestamp
    change["$push"] = login_activity(request, method, timestamp)
    if method == "temporary":
        scope.update({"recovery.used": False, "recovery.expiresAt": {"$gt": timestamp}})
        change["$set"]["recovery.used"] = True


def consume_factor(config, db, user, code, login=None, transaction=None):
    factor = user["mfa"]
    timestamp = now()
    scope = {**account_scope(user), "mfa.secret": factor["secret"]}
    if re.fullmatch(r"[0-9]{6}", code):
        step = matching_step(secret_from(factor["secret"], config, user["_id"]), code, timestamp)
        if step is None:
            raise invalid_code()
        scope["mfa.lastStep"] = {"$lt": step}
        change = {"$set": {"mfa.lastStep": step}}
        recovered = False
    else:
        normalized = code.upper().replace("-", "").replace(" ", "")
        if not re.fullmatch(r"[0-9A-F]{32}", normalized):
            raise invalid_code()
        fingerprint = digest(normalized)
        scope["mfa.recoveryHashes"] = fingerprint
        change = {"$pull": {"mfa.recoveryHashes": fingerprint}}
        recovered = True
    if login:
        request, method = login
        finish_login(request, method, timestamp, scope, change)
    updated = db.users.find_one_and_update(scope, change, return_document=ReturnDocument.AFTER, session=transaction)
    if not updated:
        raise invalid_code()
    return updated, recovered


def guard_attempt(request, user, purpose):
    throttle(request, request.client.host, 40, MFA_WINDOW, f"mfa-{purpose}-ip")
    throttle(request, user["_id"], 5, MFA_WINDOW, f"mfa-{purpose}-account")


def pending_scope(session):
    return {"_id": session["_id"], "expiresAt": {"$gt": now()}, "mfaPending": True}


@router.post("/verify")
def verify(data: Proof, request: Request, response: Response, tasks: BackgroundTasks, auth=Depends(read_session)):
    config, db = state(request)
    user, _, session = auth
    if not session.get("mfaPending") or not user.get("mfa"):
        raise HTTPException(403, "Start a new sign-in before verifying two-factor authentication.")
    guard_attempt(request, user, "verify")
    cipher(config)
    remember = session.get("remembered", False)

    def complete(transaction):
        if not db.sessions.find_one_and_delete(pending_scope(session), session=transaction):
            raise invalid_code()
        updated, recovered = consume_factor(config, db, user, data.code, login=(request, session["mfaMethod"]),
                                            transaction=transaction)
        token = persist_session(request, updated, verified=True, remember=remember, recovery=session["recovery"],
                                primary_at=session["primaryAt"], recovered_at=now() if recovered else None,
                                transaction=transaction)
        return updated, recovered, token

    try:
        with db.client.start_session() as transaction:
            updated, recovered, token = transaction.with_transaction(complete, read_preference=ReadPreference.PRIMARY)
    except HTTPException:
        security_audit.event("mfa_verification_failed")
        raise
    security_audit.event("authentication_succeeded")
    if recovered:
        tasks.add_task(account_mail.notify, config, user["email"], "A SignSpeakPK recovery code was used to sign in.")
    return send_session(request, response, updated, token, remember=remember, verified=True)


def require_reauthentication(config, db, user, session, proof, transaction=None):
    timestamp = now()
    password_hash = user.get("passwordHash")
    if password_hash:
        if not verify_password(password_hash, proof.password or ""):
            raise HTTPException(401, "Invalid current password.")
    elif not session.get("primaryAt") or session["primaryAt"] <= timestamp - timedelta(seconds=MFA_WINDOW):
        raise HTTPException(403, "Sign out and sign in with Google again before changing two-factor authentication.")
    if user.get("mfa"):
        recovered_at = session.get("mfaRecoveredAt")
        if proof.code:
            consume_factor(config, db, user, proof.code, transaction=transaction)
        elif not recovered_at or recovered_at <= timestamp - timedelta(seconds=MFA_WINDOW):
            raise invalid_code()


def grant_scope(user, fingerprint):
    return {**account_scope(user), "role": "admin", "mfaGrant.hash": fingerprint,
            "mfaGrant.expiresAt": {"$gt": now()}}


@router.post("/enroll")
def enroll(data: Enrollment, request: Request, auth=Depends(read_session)):
    config, db = state(request)
    user, _, session = auth
    guard_attempt(request, user, "enroll")
    encryptor = cipher(config)
    grant = None
    if user["role"] == "admin" and not session.get("mfaVerified"):
        if not session.get("mfaPending") or not data.grant:
            raise HTTPException(403, "A fresh sign-in and administrator enrollment grant are required.")
        grant = digest(data.grant)
    else:
        if session.get("mfaPending"):
            raise HTTPException(403, "Complete two-factor authentication first.")
        active_user(auth)
    secret = pyotp.random_base32()
    encrypted = encryptor.encrypt(f"{user['_id']}:{secret}".encode()).decode()
    enrollment_id = token_urlsafe(32)
    expires_at = now() + timedelta(seconds=MFA_WINDOW)
    setup_uri = pyotp.TOTP(secret).provisioning_uri(name=user["email"], issuer_name="SignSpeakPK")
    qr = qrcode.make(setup_uri, image_factory=SvgPathFillImage).to_string()
    def stage(transaction):
        claim_account_write(db, user, transaction)
        if grant:
            if not db.users.find_one(grant_scope(user, grant), {"_id": 1}, session=transaction):
                raise HTTPException(403, "The administrator enrollment grant is invalid or expired.")
        else:
            require_reauthentication(config, db, user, session, data, transaction)
        db.mfa_enrollments.replace_one({"_id": session["_id"]}, {
            "_id": session["_id"], "id": enrollment_id, "userId": user["_id"], "authVersion": user["authVersion"],
            "secret": encrypted, "grant": grant, "expiresAt": expires_at,
        }, upsert=True, session=transaction)

    with db.client.start_session() as transaction:
        transaction.with_transaction(stage, read_preference=ReadPreference.PRIMARY)
    return {"enrollmentId": enrollment_id, "setupKey": secret, "qrSvg": b64encode(qr).decode(), "expiresAt": expires_at}


def rotate(request, response, tasks, auth, scope, change, event, *, enabled, enrollment=None, proof=None, audit_event=None):
    config, db = state(request)
    user, _, session = auth

    def replace(transaction):
        if enrollment and not db.mfa_enrollments.find_one_and_delete(
            {**enrollment, "expiresAt": {"$gt": now()}}, session=transaction
        ):
            raise HTTPException(400, "Two-factor setup expired. Start again.")
        if not db.sessions.find_one_and_delete({"_id": session["_id"], "expiresAt": {"$gt": now()}}, session=transaction):
            raise HTTPException(401, "Session expired. Sign in again.")
        if proof is not None:
            require_reauthentication(config, db, user, session, proof, transaction)
        updated = db.users.find_one_and_update(scope, change, return_document=ReturnDocument.AFTER, session=transaction)
        if not updated:
            raise HTTPException(409, "Account changed. Sign in again.")
        if audit_event:
            security_audit.audit(config, db, user["_id"], user["_id"], audit_event, transaction)
        db.sessions.delete_many({"userId": user["_id"], "authVersion": {"$lte": user["authVersion"]}}, session=transaction)
        token = persist_session(request, updated, verified=enabled, recovery=session["recovery"],
                                primary_at=session.get("primaryAt"), transaction=transaction)
        return updated, token

    with db.client.start_session() as transaction:
        updated, token = transaction.with_transaction(replace, read_preference=ReadPreference.PRIMARY)
    tasks.add_task(account_mail.notify, config, user["email"], event)
    return send_session(request, response, updated, token, verified=enabled)


@router.post("/confirm")
def confirm(data: Confirmation, request: Request, response: Response, tasks: BackgroundTasks, auth=Depends(read_session)):
    config, db = state(request)
    user, _, session = auth
    guard_attempt(request, user, "confirm")
    lookup = {"_id": session["_id"], "id": data.enrollmentId, "userId": user["_id"],
              "authVersion": user["authVersion"], "expiresAt": {"$gt": now()}}
    pending = db.mfa_enrollments.find_one(lookup)
    if not pending:
        raise HTTPException(400, "Two-factor setup expired. Start again.")
    step = matching_step(secret_from(pending["secret"], config, user["_id"]), data.code, now())
    if step is None:
        raise invalid_code()
    codes = [token_hex(16).upper() for _ in range(8)]
    scope = grant_scope(user, pending["grant"]) if pending["grant"] else account_scope(user)
    change = {"$inc": {"authVersion": 1}, "$unset": {"mfaGrant": "", "passwordReset": ""},
              "$set": {"mfa": {"secret": pending["secret"], "lastStep": step,
                               "recoveryHashes": [digest(code) for code in codes]}}}
    if session.get("mfaPending"):
        finish_login(request, session["mfaMethod"], now(), scope, change)
    result = rotate(request, response, tasks, auth, scope, change,
                    "SignSpeakPK two-factor authentication was set up or replaced.", enabled=True, enrollment=lookup,
                    audit_event="administrator enrollment grant redeemed" if pending["grant"] else None)
    return {**result, "recoveryCodes": codes}


@router.post("/disable")
def disable(data: Reauthentication, request: Request, response: Response, tasks: BackgroundTasks, auth=Depends(session_user)):
    config, db = state(request)
    user = active_user(auth)
    if user["role"] == "admin":
        raise HTTPException(403, "Administrators must use two-factor authentication.")
    if not user.get("mfa"):
        raise HTTPException(409, "Two-factor authentication is not enabled.")
    guard_attempt(request, user, "disable")
    cipher(config)
    change = {"$inc": {"authVersion": 1}, "$unset": {"mfa": "", "passwordReset": ""}}
    return rotate(request, response, tasks, auth, account_scope(user), change,
                  "SignSpeakPK two-factor authentication was turned off.", enabled=False, proof=data)


def issue_admin_grant(db, email, config=None):
    config = config or Config()
    token = token_urlsafe(32)

    def issue(session):
        updated = db.users.find_one_and_update({"email": email, "role": "admin", **ENABLED_ACCOUNT},
                                              {"$set": {"mfaGrant": {"hash": digest(token),
                                                                     "expiresAt": now() + timedelta(minutes=30)}}},
                                              projection={"_id": 1}, session=session)
        if not updated:
            raise ValueError("No active administrator matches that email.")
        security_audit.audit(config, db, "trusted operator", updated["_id"], "administrator enrollment grant issued", session)

    with db.client.start_session() as session:
        session.with_transaction(issue, read_preference=ReadPreference.PRIMARY)
    return token


def admin_readiness(config, db):
    cipher(config)
    security_audit.signing_keys(config)
    counts = {"enrolled": 0, "enrollment_required": 0, "unreadable": 0}
    for user in db.users.find({"role": "admin", **ENABLED_ACCOUNT}, {"mfa.secret": 1}).batch_size(100):
        factor = user.get("mfa")
        if not factor:
            counts["enrollment_required"] += 1
            continue
        try:
            secret = secret_from(factor["secret"], config, user["_id"])
            if not pyotp.TOTP(secret).byte_secret():
                raise ValueError("Empty authenticator secret.")
        except (HTTPException, KeyError, ValueError, TypeError, AttributeError):
            counts["unreadable"] += 1
        else:
            counts["enrolled"] += 1
    return counts


def main():
    parser = ArgumentParser(description="Check administrator MFA readiness or issue a one-time enrollment grant.")
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("email", nargs="?")
    action.add_argument("--check-readiness", action="store_true", help="Run a read-only check that reports counts.")
    args = parser.parse_args()
    config = Config()
    try:
        cipher(config)
        security_audit.signing_keys(config)
    except HTTPException:
        parser.exit(1, "Administrator key configuration is invalid.\n")
    with db_client(config) as client:
        db = client[config.mongo_database]
        if args.check_readiness:
            counts = admin_readiness(config, db)
            print("Administrator readiness", " | ".join(f"{kind}={count}" for kind, count in counts.items()))
            if not counts["enrolled"] or counts["enrollment_required"] or counts["unreadable"]:
                raise SystemExit(1)
            return
        print(issue_admin_grant(db, Credentials.normalize(args.email), config))


if __name__ == "__main__":
    main()
