from backend.avatar import Manifest, Sign, match, normalized, RIG


def entry(name, forms, kind="dynamic", status="reviewed"):
    return Sign(id=name, label=name, en=forms, ur=forms, glosses=[name], type=kind, category="Fixture",
                clip=name + ".json", duration=1, rigVersion=RIG, source="Synthetic test data",
                availability="available", reviewStatus=status)


def test_matching_longest_first_complete_fingerspelling_and_fallback(tmp_path):
    entries = [
        entry("go", ["go"]), entry("go-home", ["go home", "گھر جاؤ"]),
        entry("a", ["a"], "letter"), entry("b", ["b"], "letter"),
        entry("pending", ["walk"], status="pending"), entry("missing", ["stop"]),
    ]
    clips = tmp_path / "clips"
    clips.mkdir()
    for sign in entries[:-1]:
        (clips / sign.clip).write_text("{}")
    manifest = Manifest(version="test", rigVersion=RIG, signs=entries)
    result = match("Go home, AB! ax walk stop", "en", manifest, tmp_path)
    assert [item["text"] for item in result["items"]] == ["Go home", "AB", "ax", "walk", "stop"]
    assert result["summary"] == {"sign": 1, "fingerspell": 1, "unsupported": 3}
    assert result["items"][0]["signId"] == "go-home"
    assert match("گھر جاؤ۔", "ur", manifest, tmp_path)["summary"]["sign"] == 1
    assert normalized("كِيا،", "ur") == "کیا"


def test_private_review_mapping_and_public_release_boundary(database):
    from fastapi.testclient import TestClient
    from backend.app import create_app
    from backend.core import Config
    from test_workflows import ORIGIN, login, register

    path = "/api/avatar/m6-review/translate"
    text = ("HELLO! How are you? I am fine, thank you. I am a student. "
            "I am learning sign language. Nice to meet you. Goodbye. Unsupportedword.")
    payload = {"text": text, "language": "en"}
    expected = ["hello", "how-are-you", "i-am-fine-thank-you", "i-am-a-student",
                "i-am-learning-sign-language", "nice-to-meet-you", "goodbye"]
    with TestClient(create_app(Config(environment="development", origin=ORIGIN), database),
                    headers={"Origin": ORIGIN}) as client:
        assert client.post(path, json=payload).status_code == 401
        assert register(client, "m6-private@example.org").status_code == 201
        assert login(client, "m6-private@example.org").is_success
        response = client.post(path, json=payload)
        assert response.is_success
        items = response.json()["items"]
        assert [entry["signId"] for entry in items[:-1]] == expected
        assert items[-1] == {"kind": "unsupported", "text": "Unsupportedword"}
        assert all("clipUrl" not in entry and "reviewStatus" not in entry for entry in items)
        urdu = {"text": "\u0633\u064e\u0644\u0627\u0645\u06d4 \u0622\u067e \u06a9\u06cc\u0633\u06d2 \u06c1\u06cc\u06ba\u061f \u062e\u062f\u0627 \u062d\u0627\u0641\u0638\u06d4", "language": "ur"}
        assert [entry["signId"] for entry in client.post(path, json=urdu).json()["items"]] == [
            "hello", "how-are-you", "goodbye",
        ]
        assert client.post("/api/translate/text-to-sign", json=payload).json()["summary"]["sign"] == 0

    origin = "https://testserver"
    with TestClient(create_app(Config(environment="production", origin=origin), database),
                    base_url=origin, headers={"Origin": origin}) as client:
        assert login(client, "m6-private@example.org").is_success
        assert client.post(path, json=payload).status_code == 404
