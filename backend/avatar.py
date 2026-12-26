from datetime import timedelta
import json
import re
import unicodedata
from collections import Counter
from pathlib import Path
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, StringConstraints

from .accounts import Language, preferences
from .core import now, state
from .identity import Payload, active_user, throttle

router = APIRouter()
ROOT = Path(__file__).resolve().parents[1] / "public" / "avatar"
PROTOTYPE_REGISTRY = ROOT.parents[1] / "avatar-authoring" / "registry.json"
RIG = "rocketbox-male-04-v1"
ASCII_PUNCT = re.compile(r"""[.,!?;:"'()\[\]{}<>/\\|@#$%^&*_+=~`]""")
URDU_PUNCT = re.compile("[۔،؟؛\u200c]")
URDU_MAP = str.maketrans({"ي": "ی", "ى": "ی", "ك": "ک", "ه": "ہ"})


class Translation(Payload):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]
    language: Language
    source: Literal["textToSign", "voiceToSign"] = "textToSign"
    requestId: Annotated[UUID, Field(strict=False)] | None = None


class Sign(Payload):
    id: str
    label: str
    glosses: list[str]
    en: list[str]
    ur: list[str]
    type: Literal["static", "dynamic", "letter"]
    category: str
    clip: str
    duration: Annotated[float, Field(ge=0.1, le=15)]
    rigVersion: str
    source: str
    availability: Literal["available", "unavailable"]
    reviewStatus: Literal["reviewed", "pending", "technical"]


class Manifest(Payload):
    version: str
    rigVersion: str
    signs: list[Sign]


class ClipReference(BaseModel):
    signId: str
    clipUrl: Annotated[str, StringConstraints(pattern=r"^/avatar/clips/[A-Za-z0-9_-]+\.json$")]
    duration: float
    rigVersion: str


class SignItem(ClipReference):
    kind: Literal["sign"]
    text: str


class LetterItem(ClipReference):
    letter: str


class FingerspellItem(BaseModel):
    kind: Literal["fingerspell"]
    text: str
    letters: list[LetterItem]


class UnsupportedItem(BaseModel):
    kind: Literal["unsupported"]
    text: str


class MatchSummary(BaseModel):
    sign: int
    fingerspell: int
    unsupported: int


class TranslationView(BaseModel):
    items: list[Annotated[SignItem | FingerspellItem | UnsupportedItem, Field(discriminator="kind")]]
    summary: MatchSummary
    release: str


class PrototypeSignItem(BaseModel):
    kind: Literal["sign"]
    text: str
    signId: str


class PrototypeView(BaseModel):
    items: list[Annotated[PrototypeSignItem | UnsupportedItem, Field(discriminator="kind")]]
    summary: MatchSummary
    release: str


def load_manifest():
    return Manifest.model_validate_json((ROOT / "manifest.json").read_text(encoding="utf-8"))


def words(text, language):
    text = unicodedata.normalize("NFC", text)
    if language == "ur":
        text = URDU_PUNCT.sub(" ", text)
    return ASCII_PUNCT.sub(" ", text).split()


def normalized(text, language):
    if language == "ur":
        text = re.sub("[\u064b-\u065f\u0670]", "", text.translate(URDU_MAP))
    else:
        text = text.lower()
    return " ".join(words(text, language))


def usable(entry, root):
    return (entry.reviewStatus == "reviewed" and entry.availability == "available"
            and entry.rigVersion == RIG and bool(re.fullmatch(r"[A-Za-z0-9_-]+\.json", entry.clip))
            and (root / "clips" / entry.clip).is_file())


def clip_info(entry):
    return {"signId": entry.id, "clipUrl": "/avatar/clips/" + entry.clip, "duration": entry.duration,
            "rigVersion": entry.rigVersion}


def match(text, language, manifest, root=ROOT):
    phrases, letters = {}, {}
    for entry in manifest.signs:
        if usable(entry, root):
            for form in getattr(entry, language):
                key = normalized(form, language)
                if key:
                    (letters if entry.type == "letter" else phrases)[key] = entry
    return match_vocabulary(text, language, phrases, letters, clip_info, manifest.version)


def match_vocabulary(text, language, phrases, letters, describe, version):
    raw = words(text, language)
    tokens = [normalized(token, language) for token in raw]
    longest = max((len(form.split()) for form in phrases), default=1)
    items = []
    i = 0
    while i < len(tokens):
        for size in range(min(longest, len(tokens) - i), 0, -1):
            entry = phrases.get(" ".join(tokens[i:i + size]))
            if entry:
                items.append({"kind": "sign", "text": " ".join(raw[i:i + size]), **describe(entry)})
                i += size
                break
        else:
            word = tokens[i]
            if word and all(char in letters for char in word):
                items.append({"kind": "fingerspell", "text": raw[i], "letters": [
                    {"letter": char, **describe(letters[char])} for char in word
                ]})
            else:
                items.append({"kind": "unsupported", "text": raw[i]})
            i += 1
    summary = Counter(item["kind"] for item in items)
    return {"items": items, "summary": {kind: summary[kind] for kind in ("sign", "fingerspell", "unsupported")},
            "release": version}


class PrototypeTranslation(Payload):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    language: Language


@router.post("/avatar/m6-review/translate", response_model=PrototypeView)
def translate_prototype(data: PrototypeTranslation, request: Request, user=Depends(active_user)):
    config, _ = state(request)
    if config.environment != "development":
        raise HTTPException(404, "Not found.")
    throttle(request, user["_id"], 60, 60, "m6-prototype")
    registry = json.loads(PROTOTYPE_REGISTRY.read_text(encoding="utf-8"))
    phrases = {
        normalized(alias, data.language): candidate["id"]
        for candidate in registry["candidates"]
        if (candidate.get("permission") or {}).get("derivationRecord")
        and (candidate.get("visualApproval") or {}).get("rating") == "Good"
        for alias in candidate["prototypeAliases"][data.language]
    }
    # The browser links matching IDs to user-selected files, which never leave the device.
    return match_vocabulary(data.text, data.language, phrases, {}, lambda sign_id: {"signId": sign_id},
                            "m6-private-prototype")


@router.get("/vocabulary")
def vocabulary(request: Request, user=Depends(active_user)):
    throttle(request, user["_id"], 120, 60, "vocabulary-read")
    manifest = request.app.state.avatar_manifest
    return {"release": manifest.version, "entries": [
        {"id": entry.id, "label": entry.label, "type": entry.type, "category": entry.category,
         "ur": " / ".join(entry.ur), "en": " / ".join(entry.en), "hasRecognition": False,
         "hasAnimation": usable(entry, ROOT)}
        for entry in manifest.signs if entry.reviewStatus == "reviewed"
    ]}


@router.post("/translate/text-to-sign", response_model=TranslationView)
def translate(data: Translation, request: Request, user=Depends(active_user)):
    _, db = state(request)
    throttle(request, user["_id"], 60, 60, "text-to-sign")
    result = match(data.text, data.language, request.app.state.avatar_manifest)
    if data.requestId and (result["summary"]["sign"] or result["summary"]["fingerspell"]):
        workflow = str(data.requestId)
        record_id = user["_id"] + ":" + workflow
        timestamp = now()

        def save(session):
            owner = db.users.find_one_and_update(
                {"_id": user["_id"], "authVersion": user["authVersion"]},
                {"$inc": {"historySerial": 1}}, session=session)
            if not owner or db.history_receipts.find_one({"_id": record_id}, session=session):
                return
            db.history_receipts.insert_one({"_id": record_id, "expiresAt": timestamp + timedelta(hours=24)},
                                           session=session)
            if preferences(owner)["saveHistory"]:
                db.history.insert_one({"_id": record_id, "userId": owner["_id"], "workflowId": workflow,
                                       "revision": 0, "type": data.source, "language": data.language,
                                       "input": data.text, "sequence": [item["text"] for item in result["items"]],
                                       "createdAt": timestamp}, session=session)

        with db.client.start_session() as session:
            session.with_transaction(save)
    return result

