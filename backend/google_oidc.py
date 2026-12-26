from base64 import urlsafe_b64encode
from datetime import timedelta
from hashlib import sha256
import re
from secrets import token_urlsafe
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from google.auth.exceptions import GoogleAuthError
from google.auth.transport.requests import Request as GoogleRequest
from google.oauth2.id_token import verify_oauth2_token
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from . import account_mail
from .core import ENABLED_ACCOUNT, check_origin, digest, now, set_cookie, state, verify_password
from .identity import (Credentials, Password, Payload, Profile, issue_session,
                       new_user, session_user, sign_in, throttle)

router = APIRouter()
CALLBACK = "/api/auth/google/callback"


class GoogleTransport(GoogleRequest):
    def __call__(self, url, method="GET", body=None, headers=None, timeout=5, **kwargs):
        return super().__call__(url, method, body, headers, min(timeout, 5), **kwargs)


class Link(Payload):
    password: Password


class Onboarding(Payload):
    profile: Profile


def cookie_key(config):
    return "__Host-ssp-oidc" if config.secure else "ssp-oidc"


@router.get("/auth/google/status")
def status(request: Request):
    config, _ = state(request)
    return {"available": bool(config.google_client_id and config.google_client_secret), "origin": config.origin}


def begin(request, response, link=None):
    config, db = state(request)
    if not status(request)["available"]:
        raise HTTPException(503, "Google sign-in is unavailable.")
    throttle(request, request.client.host, 20, 300, "oauth-ip")
    verifier = token_urlsafe(48)
    login_state = token_urlsafe(32)
    nonce = token_urlsafe(32)
    challenge = urlsafe_b64encode(sha256(verifier.encode()).digest()).decode().rstrip("=")
    db.oauth_states.insert_one({"_id": digest(login_state), "verifierHash": digest(verifier),
                                "expiresAt": now() + timedelta(minutes=5), "nonce": nonce, "link": link})
    set_cookie(response, config, cookie_key(config), verifier, 300)
    parameters = {"client_id": config.google_client_id, "redirect_uri": config.origin + CALLBACK,
                  "response_type": "code", "scope": "openid email profile", "state": login_state,
                  "nonce": nonce, "code_challenge": challenge, "code_challenge_method": "S256",
                  "prompt": "select_account"}
    return {"url": "https://accounts.google.com/o/oauth2/v2/auth?" + urlencode(parameters)}


@router.post("/auth/google/start", dependencies=[Depends(check_origin)])
def start(request: Request, response: Response):
    return begin(request, response)


@router.post("/auth/google/link")
def link(data: Link, request: Request, response: Response, auth=Depends(session_user)):
    config, _ = state(request)
    user, token, _ = auth
    if not user.get("profile") or user.get("recovery") or user.get("googleSubject"):
        raise HTTPException(403, "This account cannot link a Google identity.")
    throttle(request, user["_id"], config.login_limit, config.login_window_seconds, "oauth-link")
    if not user.get("passwordHash") or not verify_password(user["passwordHash"], data.password):
        raise HTTPException(401, "Invalid current password.")
    return begin(request, response, {"userId": user["_id"], "authVersion": user["authVersion"],
                                     "sessionId": digest(token)})


def google_claims(config, code, verifier):
    response = httpx.post("https://oauth2.googleapis.com/token", timeout=6, data={
        "client_id": config.google_client_id, "client_secret": config.google_client_secret,
        "redirect_uri": config.origin + CALLBACK, "code": code, "code_verifier": verifier,
        "grant_type": "authorization_code"})
    response.raise_for_status()
    claims = verify_oauth2_token(response.json()["id_token"], GoogleTransport(), config.google_client_id)
    if claims.get("aud") != config.google_client_id or claims.get("azp", config.google_client_id) != config.google_client_id:
        raise ValueError("Unexpected Google audience.")
    return claims


@router.get("/auth/google/callback")
def callback(request: Request, tasks: BackgroundTasks, code: str = "", state: str = "", error: str = ""):
    config, db = request.app.state.config, request.app.state.db
    verifier = request.cookies.get(cookie_key(config))
    result = RedirectResponse("/login?google=failed", status_code=303)
    result.delete_cookie(cookie_key(config), secure=config.secure, httponly=True, path="/")
    if (not verifier or not re.fullmatch(r"[A-Za-z0-9_-]{64}", verifier)
            or not re.fullmatch(r"[A-Za-z0-9_-]{43}", state) or not status(request)["available"]):
        return result
    attempt = db.oauth_states.find_one_and_delete({"_id": digest(state), "verifierHash": digest(verifier),
                                                    "expiresAt": {"$gt": now()}})
    if not attempt or error or not code or len(code) > 4096:
        return result
    try:
        claims = google_claims(config, code, verifier)
        if claims.get("nonce") != attempt["nonce"] or claims.get("email_verified") is not True:
            return result
        email = Credentials(email=claims["email"], password="x").email
        subject = claims["sub"]
        if not isinstance(subject, str) or not 0 < len(subject) <= 255:
            return result
    except (ValueError, KeyError, TypeError, GoogleAuthError, httpx.HTTPError):
        return result
    existing = db.users.find_one({"googleSubject": subject})
    linking = attempt["link"]
    if linking:
        token = request.cookies.get(config.cookie)
        result.headers["Location"] = "/app/profile?google=failed"
        if not token or digest(token) != linking["sessionId"] or existing:
            return result
        try:
            signed_in, _, session = session_user(request)
            if signed_in["_id"] != linking["userId"]:
                return result
            changed = db.users.find_one_and_update(
                {"_id": linking["userId"], "authVersion": linking["authVersion"],
                 "email": email, "recovery": {"$exists": False}, "googleSubject": {"$exists": False}, **ENABLED_ACCOUNT},
                {"$set": {"googleSubject": subject, "emailVerifiedAt": now()}, "$inc": {"authVersion": 1}},
                return_document=ReturnDocument.AFTER)
        except (HTTPException, DuplicateKeyError):
            return result
        if changed:
            issue_session(request, result, changed, verified=session.get("mfaVerified", False),
                          primary_at=session.get("primaryAt"))
            tasks.add_task(account_mail.notify, config, changed["email"], "A Google sign-in was linked to your SignSpeakPK account.")
            result.headers["Location"] = "/app/profile?google=linked"
        return result
    if not existing:
        name = str(claims.get("name") or "Google user").strip()[:100] or "Google user"
        existing = new_user(name, email, None, googleSubject=subject, emailVerifiedAt=now())
        try:
            db.users.insert_one(existing)
        except DuplicateKeyError:
            result.headers["Location"] = "/login?google=collision"
            return result
    if existing.get("recovery") or "suspendedAt" in existing or "deactivatedAt" in existing:
        return result
    try:
        sign_in(request, result, existing, method="google")
    except HTTPException as error:
        if error.status_code != 401:
            raise
        return result
    result.headers["Location"] = "/app" if existing["profile"] else "/app/onboarding"
    return result


@router.post("/auth/onboarding")
def onboard(data: Onboarding, request: Request, response: Response, auth=Depends(session_user)):
    _, db = state(request)
    user, _, _ = auth
    updated = db.users.find_one_and_update(
        {"_id": user["_id"], "authVersion": user["authVersion"], "profile": None,
         "googleSubject": {"$exists": True}, "recovery": {"$exists": False}, **ENABLED_ACCOUNT},
        {"$set": {"profile": data.profile}, "$inc": {"authVersion": 1}},
        return_document=ReturnDocument.AFTER)
    if not updated:
        raise HTTPException(409, "Onboarding is already complete or unavailable.")
    return issue_session(request, response, updated, verified=auth[2].get("mfaVerified", False),
                         primary_at=auth[2].get("primaryAt"))

