"""Grounded meaning and controlled text for the synthetic DEV gloss vocabulary."""

from typing import Literal

from .identity import Payload

Intent = Literal["greet", "thank", "want", "go", "ask_location", "ask_destination"]
Actor = Literal["none", "I", "YOU"]
Entity = Literal["none", "WATER", "SCHOOL"]
Time = Literal["none", "TODAY", "TOMORROW", "PAST"]


class Meaning(Payload):
    intent: Intent
    actor: Actor
    entity: Entity
    time: Time
    negated: bool


class MeaningProposal(Payload):
    meaning: Meaning | None


def _meaning(intent, actor="none", entity="none", time="none", negated=False):
    return Meaning(intent=intent, actor=actor, entity=entity, time=time, negated=negated)


def ground_glosses(glosses: list[str]) -> Meaning | None:
    """Withhold any sequence outside the documented synthetic phrase grammar."""
    match glosses:
        case ["HELLO"]:
            return _meaning("greet")
        case ["THANK-YOU"]:
            return _meaning("thank")
        case ["WHERE", ("WATER" | "SCHOOL") as entity]:
            return _meaning("ask_location", entity=entity)
        case [("I" | "YOU") as actor, "WANT", "WATER"]:
            return _meaning("want", actor, "WATER")
        case [("I" | "YOU") as actor, "NOT", "WANT", "WATER"]:
            return _meaning("want", actor, "WATER", negated=True)
        case [("I" | "YOU") as actor, "GO", "WHERE"]:
            return _meaning("ask_destination", actor)
        case [("TODAY" | "TOMORROW") as time, ("I" | "YOU") as actor, "GO", "WHERE"]:
            return _meaning("ask_destination", actor, time=time)
        case [("I" | "YOU") as actor, "GO", "SCHOOL", ("TODAY" | "TOMORROW" | "PAST") as time]:
            return _meaning("go", actor, "SCHOOL", time)
        case [("I" | "YOU") as actor, "NOT", "GO", "SCHOOL", ("TODAY" | "TOMORROW" | "PAST") as time]:
            return _meaning("go", actor, "SCHOOL", time, negated=True)
        case _:
            return None


def render_pair(meaning: Meaning) -> tuple[str, str]:
    """Render English and Urdu from the same checked fields."""
    if meaning.intent == "greet":
        return "Hello.", "سلام۔"
    if meaning.intent == "thank":
        return "Thank you.", "شکریہ۔"

    first_person = meaning.actor == "I"
    subject = "I" if first_person else "You"
    ur_subject = "میں" if first_person else "آپ"
    en_entity, ur_entity = {"WATER": ("water", "پانی"), "SCHOOL": ("school", "اسکول"),
                            "none": ("", "")}[meaning.entity]
    ur_negative = " نہیں" if meaning.negated else ""
    if meaning.intent == "want":
        verb = "do not want" if meaning.negated else "want"
        ur_actor = "مجھے" if first_person else "آپ کو"
        return f"{subject} {verb} {en_entity}.", f"{ur_actor} {ur_entity}{ur_negative} چاہیے۔"
    if meaning.intent == "ask_location":
        return f"Where is the {en_entity}?", f"{ur_entity} کہاں ہے؟"

    ur_time = {"none": "", "TODAY": " آج", "TOMORROW": " کل", "PAST": ""}[meaning.time]
    if meaning.time == "TOMORROW":
        ur_verb = "جاؤں گا/گی" if first_person else "جائیں گے/گی"
    elif meaning.time == "PAST":
        ur_verb = "گیا تھا/گئی تھی" if first_person else "گئے تھے/گئی تھیں"
    else:
        ur_verb = "جا رہا/رہی ہوں" if first_person else "جا رہے/رہی ہیں"

    if meaning.intent == "ask_destination":
        en_subject = subject if first_person else subject.lower()
        if meaning.time == "TOMORROW":
            english = f"Where will {en_subject} go tomorrow?"
        else:
            auxiliary = "am" if first_person else "are"
            en_time = " today" if meaning.time == "TODAY" else ""
            english = f"Where {auxiliary} {en_subject} going{en_time}?"
        return english, f"{ur_subject}{ur_time} کہاں {ur_verb}؟"

    if meaning.time == "TOMORROW":
        verb = "will not go" if meaning.negated else "will go"
        en_time = " tomorrow"
    elif meaning.time == "PAST":
        verb = "did not go" if meaning.negated else "went"
        en_time = ""
        if meaning.negated:
            ur_verb = "گیا/گئی" if first_person else "گئے/گئیں"
    else:
        auxiliary = "am" if first_person else "are"
        verb = f"{auxiliary}{' not' if meaning.negated else ''} going"
        en_time = " today"
    return f"{subject} {verb} to {en_entity}{en_time}.", f"{ur_subject}{ur_time} {ur_entity}{ur_negative} {ur_verb}۔"

