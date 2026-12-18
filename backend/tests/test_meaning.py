from pathlib import Path

import pytest

from backend.meaning import ground_glosses, render_pair


@pytest.mark.parametrize(("glosses", "fields", "pair"), [
    ("I NOT WANT WATER", ("want", "I", "WATER", "none", True),
     ("I do not want water.", "مجھے پانی نہیں چاہیے۔")),
    ("YOU NOT GO SCHOOL TODAY", ("go", "YOU", "SCHOOL", "TODAY", True),
     ("You are not going to school today.", "آپ آج اسکول نہیں جا رہے/رہی ہیں۔")),
    ("I GO SCHOOL TOMORROW", ("go", "I", "SCHOOL", "TOMORROW", False),
     ("I will go to school tomorrow.", "میں کل اسکول جاؤں گا/گی۔")),
    ("I NOT GO SCHOOL PAST", ("go", "I", "SCHOOL", "PAST", True),
     ("I did not go to school.", "میں اسکول نہیں گیا/گئی۔")),
    ("WHERE WATER", ("ask_location", "none", "WATER", "none", False),
     ("Where is the water?", "پانی کہاں ہے؟")),
    ("TOMORROW YOU GO WHERE", ("ask_destination", "YOU", "none", "TOMORROW", False),
     ("Where will you go tomorrow?", "آپ کل کہاں جائیں گے/گی؟")),
])
def test_same_grounded_frame_preserves_bilingual_meaning(glosses, fields, pair):
    meaning = ground_glosses(glosses.split())
    assert (meaning.intent, meaning.actor, meaning.entity, meaning.time, meaning.negated) == fields
    assert render_pair(meaning) == pair


def test_synthetic_review_fixture_coverage():
    path = Path(__file__).resolve().parents[2] / "docs" / "PSL_REVIEW_FIXTURES.md"
    cases = []
    for line in path.read_text(encoding="utf-8").splitlines():
        row = line.split("|")
        if len(row) > 3 and row[1].strip().isdigit():
            cases.append((int(row[1]), row[2].split()))
    assert len(cases) == 24
    assert all((ground_glosses(glosses) is not None) == (number <= 20) for number, glosses in cases)


@pytest.mark.parametrize("glosses", ["GO SCHOOL", "I WANT WATER SCHOOL", "WHERE WATER TODAY", "I NOT NOT WANT WATER"])
def test_ambiguous_or_extra_tokens_are_withheld(glosses):
    assert ground_glosses(glosses.split()) is None

