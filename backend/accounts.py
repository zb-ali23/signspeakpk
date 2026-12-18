from datetime import datetime
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import Field, StringConstraints
from pymongo import ReturnDocument

from .core import now, state
from .identity import Payload, active_user

router = APIRouter()
Language = Literal["en", "ur"]
Service = Literal["sentence", "sentenceGroq", "speech", "browserStt"]


class Settings(Payload):
    uiLanguage: Language | None = None
    outputLanguage: Language | None = None
    speechEnabled: bool | None = None
    speechRate: Annotated[float, Field(ge=0.5, le=2)] | None = None
    speechVoice: Literal["default", "uzma", "asad"] | None = None
    saveHistory: bool | None = None
    fontScale: Annotated[float, Field(ge=0.8, le=1.5)] | None = None
    highContrast: bool | None = None
    reducedMotion: bool | None = None


class Consent(Payload):
    allowed: bool | None


class Feedback(Payload):
    category: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
    sessionId: Annotated[str, StringConstraints(max_length=64)] | None = None


DEFAULTS = Settings(uiLanguage="en", outputLanguage="ur", speechEnabled=False, speechRate=1,
                    speechVoice="default", saveHistory=False, fontScale=1, highContrast=False,
                    reducedMotion=False).model_dump()


def preferences(user):
    return {**DEFAULTS, **user.get("settings", {})}


def allowed(user, service):
    return user.get("consents", {}).get(service, {}).get("allowed") is True


@router.get("/users/me/settings")
def load_settings(request: Request, user=Depends(active_user)):
    return {"settings": preferences(user), "sentenceConsentService": request.app.state.sentence_consent_service,
            "speechProvider": request.app.state.speech_provider, "consents": {
        key: value["allowed"] for key, value in user.get("consents", {}).items()
    }}


@router.patch("/users/me/settings")
def update_settings(data: Settings, request: Request, user=Depends(active_user)):
    _, db = state(request)
    patch = {"settings." + key: value for key, value in data.model_dump(exclude_none=True).items()}
    if patch:
        user = db.users.find_one_and_update({"_id": user["_id"]}, {"$set": patch},
                                            return_document=ReturnDocument.AFTER)
    return load_settings(request, user)


@router.put("/users/me/consents/{service}")
def consent(service: Service, data: Consent, request: Request, user=Depends(active_user)):
    _, db = state(request)
    db.users.update_one({"_id": user["_id"]}, {"$set": {"consents." + service: {
        "allowed": data.allowed, "updatedAt": now(), "noticeVersion": 1
    }}})
    return {"allowed": data.allowed}


@router.get("/history")
def history(request: Request, user=Depends(active_user),
            kind: Literal["recognition", "textToSign", "voiceToSign"] | None = None,
            beforeTime: datetime | None = None, beforeId: Annotated[str, Query(max_length=100)] | None = None,
            limit: Annotated[int, Query(ge=1, le=100)] = 30):
    _, db = state(request)
    query = {"userId": user["_id"]}
    if kind:
        query["type"] = kind
    if beforeTime is not None and beforeId:
        query["$or"] = [{"createdAt": {"$lt": beforeTime}}, {"createdAt": beforeTime, "_id": {"$lt": beforeId}}]
    records = list(db.history.find(query).sort([("createdAt", -1), ("_id", -1)]).limit(limit + 1))
    cursor = None
    if len(records) > limit:
        last = records[limit - 1]
        cursor = {"beforeId": str(last["_id"]), "beforeTime": last["createdAt"]}
    items = []
    for row in records[:limit]:
        row["id"] = str(row.pop("_id"))
        row.pop("userId")
        items.append(row)
    return {"items": items, "cursor": cursor}


@router.delete("/history", status_code=204)
def clear_history(request: Request, user=Depends(active_user)):
    _, db = state(request)
    db.history.delete_many({"userId": user["_id"]})


@router.delete("/history/{record}", status_code=204)
def delete_history(record: str, request: Request, user=Depends(active_user)):
    _, db = state(request)
    if not db.history.delete_one({"userId": user["_id"], "_id": record}).deleted_count:
        raise HTTPException(404, "History item not found.")


@router.post("/feedback", status_code=201)
def feedback(data: Feedback, request: Request, user=Depends(active_user)):
    _, db = state(request)
    if data.sessionId and not db.workflows.find_one({"_id": data.sessionId, "userId": user["_id"],
                                                     "expiresAt": {"$gt": now()}}):
        raise HTTPException(404, "Session not found.")
    db.feedback.insert_one({"_id": uuid4().hex, "userId": user["_id"], "createdAt": now(), **data.model_dump()})
    return {"ok": True}

