from datetime import datetime, timedelta
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field, StringConstraints
from pymongo import ReturnDocument

from .accounts import Language, allowed, preferences
from .core import claim_account_write, now, state
from .identity import Payload, RecordId, active_user, forget_speech_session, session_user, throttle
from .meaning import ground_glosses, render_pair
from .mms import SpeechBusy, UnsupportedSpeech
from .providers import ProviderRateLimited, ProviderUnavailable

router = APIRouter()
VERSION = "dev-glosses-1"
# Synthetic vocabulary for exercising the workflow only. This carries no recognition or PSL coverage.
DEV_GLOSSES = {
    "HELLO": ("Hello", "سلام"), "I": ("I", "میں"), "YOU": ("You", "آپ"),
    "WANT": ("Want", "چاہنا"), "WATER": ("Water", "پانی"), "NOT": ("Not", "نہیں"),
    "TODAY": ("Today", "آج"), "TOMORROW": ("Tomorrow", "کل"),
    "GO": ("Go", "جانا"), "WHERE": ("Where", "کہاں"), "SCHOOL": ("School", "اسکول"),
    "THANK-YOU": ("Thank you", "شکریہ"), "PAST": ("Past", "ماضی"),
}


class Revision(Payload):
    revision: Annotated[int, Field(ge=0, le=2**53 - 1)]


class ManualEvent(Revision):
    segmentId: Annotated[UUID, Field(strict=False)]
    label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]


class Finalize(Revision):
    workflowId: RecordId
    language: Language


class Speak(Revision):
    workflowId: RecordId
    language: Language
    output: Literal["sequence", "sentence"]


class WorkflowResult(BaseModel):
    status: Literal["pending", "generated", "uncertain", "consent_required", "rate_limited", "unavailable"]
    text: str
    language: Language
    revision: int
    retryAt: datetime | None = None


class WorkflowEvent(BaseModel):
    workflowId: str
    segmentId: str
    label: str
    source: str
    status: str
    vocabularyVersion: str
    textEn: str
    textUr: str
    mapped: bool


class WorkflowSnapshot(BaseModel):
    id: str
    revision: int
    events: list[WorkflowEvent]
    result: WorkflowResult | None


def enabled(request):
    config, _ = state(request)
    return config.environment == "development" and config.dev_simulation


@router.get("/recognition/dev")
def capability(request: Request, _user=Depends(active_user)):
    return {"enabled": enabled(request)}


def require_dev(request: Request):
    if not enabled(request):
        raise HTTPException(404, "Simulation unavailable.")


def owned(workflow_id, user):
    return {"_id": workflow_id, "userId": user["_id"], "expiresAt": {"$gt": now()}}


def snapshot(row):
    return {"id": row["_id"], "revision": row["revision"], "events": row["events"],
            "result": row.get("result")}


@router.post("/recognition/sessions", status_code=201, dependencies=[Depends(require_dev)],
             response_model=WorkflowSnapshot, response_model_exclude_unset=True)
def start(request: Request, user=Depends(active_user)):
    _, db = state(request)
    throttle(request, user["_id"], 60, 3600, "workflows")
    row = {"_id": uuid4().hex, "userId": user["_id"], "revision": 0, "events": [], "seen": [],
           "expiresAt": now() + timedelta(hours=1), "source": "dev"}
    def save(session):
        claim_account_write(db, user, session)
        db.workflows.insert_one(row, session=session)

    with db.client.start_session() as session:
        session.with_transaction(save)
    return snapshot(row)


def mutate(db, key, revision, update):
    row = db.workflows.find_one_and_update({**key, "revision": revision},
                                          update, return_document=ReturnDocument.AFTER)
    if not row:
        raise HTTPException(409, "The sequence has changed or expired.")
    return snapshot(row)


@router.post("/recognition/sessions/{workflow_id}/events", dependencies=[Depends(require_dev)],
             response_model=WorkflowSnapshot, response_model_exclude_unset=True)
def add(workflow_id: RecordId, data: ManualEvent, request: Request, user=Depends(active_user)):
    _, db = state(request)
    throttle(request, user["_id"], 240, 60, "workflow-edit")
    label = data.label.upper()
    segment = str(data.segmentId)
    en, ur = DEV_GLOSSES.get(label, ("", ""))
    event = {"workflowId": workflow_id, "segmentId": segment, "label": label, "source": "dev",
             "status": "accepted", "vocabularyVersion": VERSION, "textEn": en, "textUr": ur,
             "mapped": label in DEV_GLOSSES}
    key = {**owned(workflow_id, user), "seen": {"$ne": segment},
           "events.59": {"$exists": False}, "seen.999": {"$exists": False}}
    return mutate(db, key, data.revision, {"$push": {"events": event, "seen": segment},
                                          "$inc": {"revision": 1}, "$unset": {"result": "", "generationClaim": "", "leaseUntil": "", "generationAttempts": "",
                                                       "historyDecided": "", "historyId": ""}})


@router.post("/recognition/sessions/{workflow_id}/{action}", dependencies=[Depends(require_dev)],
             response_model=WorkflowSnapshot, response_model_exclude_unset=True)
def edit(workflow_id: RecordId, action: Literal["undo", "clear"], data: Revision, request: Request,
         user=Depends(active_user)):
    _, db = state(request)
    throttle(request, user["_id"], 240, 60, "workflow-edit")
    update = {"$inc": {"revision": 1}, "$unset": {"result": "", "generationClaim": "", "leaseUntil": "", "generationAttempts": "",
                                                       "historyDecided": "", "historyId": ""}}
    update.update({"$pop": {"events": 1}} if action == "undo" else {"$set": {"events": []}})
    return mutate(db, owned(workflow_id, user), data.revision, update)


def render_events(events, language):
    field = "textUr" if language == "ur" else "textEn"
    return " ".join(item.get(field) or item["label"] for item in events)


def provider_quota(request, scope, minute, day):
    try:
        throttle(request, "global", minute, 60, f"{scope}-global-minute")
        throttle(request, "global", day, 86400, f"{scope}-global-day")
    except HTTPException as error:
        if error.status_code != 429:
            raise
        raise ProviderRateLimited((error.headers or {}).get("Retry-After")) from None


@router.post("/language/sentence", response_model=WorkflowResult, response_model_exclude_unset=True)
def finalize(data: Finalize, request: Request, user=Depends(active_user)):
    _, db = state(request)
    key = {**owned(data.workflowId, user), "revision": data.revision, "events.0": {"$exists": True}}
    row = db.workflows.find_one(key)
    if not row:
        raise HTTPException(409, "The sequence has changed, expired or is empty.")
    if row["source"] == "dev":
        require_dev(request)
    consent_service = request.app.state.sentence_consent_service
    previous = row.get("result")
    if previous and previous["language"] != data.language:
        raise HTTPException(409, "This revision was finalized in another language.")
    if previous:
        if previous["status"] == "rate_limited" and previous["retryAt"] > now():
            return previous
        retry_status = previous["status"] in {"consent_required", "unavailable", "rate_limited"} and allowed(user, consent_service)
        lease_expired = previous["status"] == "pending" and row.get("leaseUntil", now()) <= now()
        exhausted = row.get("generationAttempts", 0) >= 2
        if lease_expired and exhausted:
            return {**previous, "status": "unavailable"}
        if not (retry_status or lease_expired) or exhausted:
            return previous
    throttle(request, user["_id"], 12, 60, "sentence")
    pending = {"status": "pending", "text": "", "language": data.language, "revision": data.revision}
    claim = uuid4().hex
    lease = now() + timedelta(seconds=30)
    if not db.workflows.update_one(
        {**key, "$or": [{"result": {"$exists": False}},
                        {"result.status": "pending", "leaseUntil": {"$lte": now()}},
                        {"result.status": {"$in": ["consent_required", "unavailable"]}},
                        {"result.status": "rate_limited", "result.retryAt": {"$lte": now()}}],
         "generationAttempts": {"$not": {"$gte": 2}}},
        {"$set": {"result": pending, "leaseUntil": lease, "generationClaim": claim},
         "$inc": {"generationAttempts": 1}}
    ).modified_count:
        raise HTTPException(409, "Phrase finalization is already in progress.")
    events = row["events"]
    result = {**pending, "status": "uncertain"}
    current = db.users.find_one({"_id": user["_id"], "authVersion": user["authVersion"]}) or {}
    if not allowed(current, consent_service):
        result["status"] = "consent_required"
    elif all(e["mapped"] for e in events):
        try:
            provider_quota(request, "sentence", 240, 3000)
            generated = request.app.state.sentence_service.generate([e["label"] for e in events], data.language)
            result.update(status=generated.status, text=generated.sentence)
        except ProviderRateLimited as error:
            result.update(status="rate_limited", retryAt=now() + timedelta(seconds=error.retry_seconds))
        except ProviderUnavailable:
            result["status"] = "unavailable"
    ownership = {**key, "generationClaim": claim}

    def persist(session):
        # A write on the account document serializes this commit with settings and consent changes.
        owner_query = {"_id": user["_id"], "authVersion": user["authVersion"]}
        owner = db.users.find_one_and_update(owner_query, {"$inc": {"historySerial": 1}}, session=session)
        if not owner:
            raise HTTPException(401, "Session expired. Sign in again.")
        if result["status"] == "generated" and not allowed(owner, consent_service):
            result.update(status="consent_required", text="")
        first_commit = not row.get("historyDecided")
        save = first_commit and preferences(owner)["saveHistory"]
        record_id = row.get("historyId") or uuid4().hex
        values = {**result}
        update = {"$set": {"result": values, "historyDecided": True},
                  "$unset": {"generationClaim": "", "leaseUntil": ""}}
        if save:
            update["$set"]["historyId"] = record_id
        if values["status"] in {"consent_required", "rate_limited"}:
            update["$inc"] = {"generationAttempts": -1}
        if not db.workflows.update_one(ownership, update, session=session).modified_count:
            raise HTTPException(409, "The sequence changed while finalizing.")
        if save:
            db.history.insert_one({"_id": record_id, "userId": user["_id"], "workflowId": row["_id"],
                                   "revision": data.revision, "language": data.language, "type": "recognition",
                                   "source": row["source"], "createdAt": now(),
                                   "sequence": [e["label"] for e in events], "sentence": values["text"]},
                                  session=session)
        elif row.get("historyId") and preferences(owner)["saveHistory"] and values["text"]:
            db.history.update_one({"_id": record_id, "userId": user["_id"]},
                                  {"$set": {"sentence": values["text"]}}, session=session)

    with db.client.start_session() as session:
        session.with_transaction(persist)
    return result


def text_for_mms(text, language, source, glosses):
    if language != "ur" or source != "sentence" or "/" not in text:
        return text
    meaning = ground_glosses(glosses)
    if not meaning or meaning.intent not in {"go", "ask_destination"} or render_pair(meaning)[1] != text:
        raise UnsupportedSpeech
    actor = "میری" if meaning.actor == "I" else "آپ کی"
    prefix = {"TODAY": "آج ", "TOMORROW": "کل ", "PAST": "", "none": ""}[meaning.time]
    verb = {"TODAY": "ہو رہی ہے", "TOMORROW": "ہوگی", "PAST": "ہوئی", "none": "ہو رہی ہے"}[meaning.time]
    if meaning.intent == "ask_destination":
        return f"{prefix}{actor} روانگی کس جگہ کے لیے {verb}؟"
    negation = " نہیں" if meaning.negated else ""
    return f"{prefix}{actor} روانگی اسکول کے لیے{negation} {verb}۔"


@router.post("/speech/tts")
def speak(data: Speak, request: Request, user=Depends(active_user), auth=Depends(session_user)):
    _, db = state(request)
    user = db.users.find_one({"_id": user["_id"], "authVersion": user["authVersion"]}) or {}
    settings = preferences(user)
    local = request.app.state.speech_provider == "mms"
    if not settings["speechEnabled"] or (not local and not allowed(user, "speech")):
        raise HTTPException(403, "Enable speech and allow speech processing in Settings.")
    row = db.workflows.find_one({**owned(data.workflowId, user), "revision": data.revision})
    if not row:
        raise HTTPException(404, "Sequence is unavailable.")
    if row["source"] == "dev":
        require_dev(request)
    result = row.get("result") or {}
    text = render_events(row["events"], data.language) if data.output == "sequence" else (
        result.get("text") if result.get("language") == data.language else "")
    if not text:
        raise HTTPException(422, "No text is available to speak.")
    throttle(request, user["_id"], 15, 60, "speech")
    service = request.app.state.speech_service
    try:
        if local:
            text = text_for_mms(text, data.language, data.output, [event["label"] for event in row["events"]])
            audio = service.synthesize(text, data.language, settings["speechRate"], auth[2]["_id"])
        else:
            provider_quota(request, "cloud-speech", 300, 5000)
            audio = service.synthesize(text, data.language, settings["speechVoice"], settings["speechRate"])
    except UnsupportedSpeech:
        raise HTTPException(422, "This text cannot be read by the local speech voice.")
    except SpeechBusy:
        raise HTTPException(503, "Speech is busy. Try again shortly.", headers={"Retry-After": "2"})
    except ProviderRateLimited as error:
        raise HTTPException(429, "Speech is busy. Try again shortly.", headers={"Retry-After": str(error.retry_seconds)})
    except ProviderUnavailable:
        raise HTTPException(503, "Speech provider is unavailable.")
    try:
        current, _, _ = session_user(request)
    except HTTPException:
        if local:
            forget_speech_session(request, auth[2]["_id"])
        raise
    if not preferences(current)["speechEnabled"] or (not local and not allowed(current, "speech")):
        if local:
            forget_speech_session(request, auth[2]["_id"])
        raise HTTPException(403, "Enable speech and allow speech processing in Settings.")
    if not db.workflows.find_one({**owned(data.workflowId, current), "revision": data.revision}, {"_id": 1}):
        raise HTTPException(404, "Sequence is unavailable.")
    return Response(content=audio, media_type=service.media_type if local else "audio/mpeg")

