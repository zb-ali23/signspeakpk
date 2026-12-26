from datetime import datetime
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field, StringConstraints
from pymongo import ReturnDocument

from .core import claim_account_write, now, state
from .identity import Payload, RecordId, active_user, session_rejected, throttle

router = APIRouter()
Language = Literal["en", "ur"]
Service = Literal["sentence", "sentenceGroq", "speech", "browserStt"]
HistoryKind = Literal["recognition", "textToSign", "voiceToSign"]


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


class SettingsView(BaseModel):
    settings: Settings
    sentenceConsentService: Service
    speechProvider: Literal["azure", "mms"]
    consents: dict[Service, bool | None]


class HistoryItem(BaseModel):
    id: str
    type: HistoryKind
    createdAt: datetime
    workflowId: str | None = None
    revision: int | None = None
    language: Language | None = None
    source: str | None = None
    input: str | None = None
    sequence: list[str] | None = None
    sentence: str | None = None


class HistoryCursor(BaseModel):
    beforeId: str
    beforeTime: datetime


class HistoryPage(BaseModel):
    items: list[HistoryItem]
    cursor: HistoryCursor | None


DEFAULTS = Settings(uiLanguage="en", outputLanguage="ur", speechEnabled=False, speechRate=1,
                    speechVoice="default", saveHistory=False, fontScale=1, highContrast=False,
                    reducedMotion=False).model_dump()


def preferences(user):
    stored = user.get("settings", {})
    return {key: stored.get(key, default) for key, default in DEFAULTS.items()}


def allowed(user, service):
    return user.get("consents", {}).get(service, {}).get("allowed") is True


@router.get("/users/me/settings", response_model=SettingsView)
def load_settings(request: Request, user=Depends(active_user)):
    return settings_view(request, user)


def settings_view(request, user):
    consents = user.get("consents", {})
    return {"settings": preferences(user), "sentenceConsentService": request.app.state.sentence_consent_service,
            "speechProvider": request.app.state.speech_provider, "consents": {
        key: consents[key]["allowed"] for key in ("sentence", "sentenceGroq", "speech", "browserStt") if key in consents
    }}


@router.patch("/users/me/settings", response_model=SettingsView)
def update_settings(data: Settings, request: Request, user=Depends(active_user)):
    _, db = state(request)
    throttle(request, user["_id"], 90, 60, "settings-write")
    patch = {"settings." + key: value for key, value in data.model_dump(exclude_none=True).items()}
    if patch:
        user = db.users.find_one_and_update({"_id": user["_id"], "authVersion": user["authVersion"]}, {"$set": patch},
                                            return_document=ReturnDocument.AFTER)
        if not user:
            raise session_rejected(request, "Session expired. Sign in again.")
    return settings_view(request, user)


@router.put("/users/me/consents/{service}")
def consent(service: Service, data: Consent, request: Request, user=Depends(active_user)):
    _, db = state(request)
    throttle(request, user["_id"], 30, 60, "consent-write")
    updated = db.users.update_one({"_id": user["_id"], "authVersion": user["authVersion"]}, {"$set": {"consents." + service: {
        "allowed": data.allowed, "updatedAt": now(), "noticeVersion": 1
    }}})
    if not updated.matched_count:
        raise session_rejected(request, "Session expired. Sign in again.")
    return {"allowed": data.allowed}


@router.get("/history", response_model=HistoryPage, response_model_exclude_unset=True)
def history(request: Request, user=Depends(active_user),
            kind: HistoryKind | None = None,
            beforeTime: datetime | None = None, beforeId: Annotated[str, Query(max_length=100)] | None = None,
            limit: Annotated[int, Query(ge=1, le=100)] = 30):
    _, db = state(request)
    throttle(request, user["_id"], 120, 60, "history-read")
    query = {"userId": user["_id"]}
    if kind:
        query["type"] = kind
    if beforeTime is not None and beforeId:
        query["$or"] = [{"createdAt": {"$lt": beforeTime}}, {"createdAt": beforeTime, "_id": {"$lt": beforeId}}]
    fields = {field: 1 for field in HistoryItem.model_fields if field != "id"}
    records = list(db.history.find(query, fields).sort([("createdAt", -1), ("_id", -1)]).limit(limit + 1))
    cursor = None
    if len(records) > limit:
        last = records[limit - 1]
        cursor = {"beforeId": str(last["_id"]), "beforeTime": last["createdAt"]}
    items = []
    for row in records[:limit]:
        row["id"] = str(row.pop("_id"))
        items.append(row)
    return {"items": items, "cursor": cursor}


@router.delete("/history", status_code=204)
def clear_history(request: Request, user=Depends(active_user)):
    _, db = state(request)
    throttle(request, user["_id"], 6, 60, "history-clear")
    db.history.delete_many({"userId": user["_id"]})


@router.delete("/history/{record}", status_code=204)
def delete_history(record: RecordId, request: Request, user=Depends(active_user)):
    _, db = state(request)
    throttle(request, user["_id"], 90, 60, "history-delete")
    if not db.history.delete_one({"userId": user["_id"], "_id": record}).deleted_count:
        raise HTTPException(404, "History item not found.")


@router.post("/feedback", status_code=201)
def feedback(data: Feedback, request: Request, user=Depends(active_user)):
    _, db = state(request)
    throttle(request, user["_id"], 10, 60, "feedback-write")
    record = {"_id": uuid4().hex, "userId": user["_id"], "createdAt": now(), **data.model_dump()}

    def save(session):
        claim_account_write(db, user, session)
        if data.sessionId and not db.workflows.find_one({"_id": data.sessionId, "userId": user["_id"],
                                                         "expiresAt": {"$gt": now()}}, session=session):
            raise HTTPException(404, "Session not found.")
        db.feedback.insert_one(record, session=session)

    with db.client.start_session() as session:
        session.with_transaction(save)
    return {"ok": True}

