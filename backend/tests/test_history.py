from datetime import timedelta
import os
from uuid import uuid4

import pytest

from backend import avatar
from backend.core import now
from test_workflows import ROOT, account  # noqa: F401


def test_history_pages_and_server_side_filter(account, database):
    _, client = account
    owner = database.users.find_one({"email": "member@example.org"})["_id"]
    for index, kind in enumerate(("recognition", "textToSign", "recognition", "recognition"), 1):
        database.history.insert_one({"_id": str(index), "userId": owner, "workflowId": str(index),
                                     "revision": 1, "type": kind, "createdAt": now() - timedelta(days=index)})
    first = client.get(ROOT + "/history", params={"limit": 2, "kind": "recognition"}).json()
    assert [item["id"] for item in first["items"]] == ["1", "3"]
    second = client.get(ROOT + "/history", params={"limit": 2, "kind": "recognition", **first["cursor"]}).json()
    assert [item["id"] for item in second["items"]] == ["4"]
    assert second["cursor"] is None


@pytest.mark.skipif(not os.getenv("SSP_TEST_MONGO_URI"), reason="Requires MongoDB receipt transaction.")
def test_eligible_text_retry_never_resaves_deleted_history(account, monkeypatch):
    _, client = account
    monkeypatch.setattr(avatar, "match", lambda *_: {
        "items": [{"kind": "sign", "text": "mock sign", "signId": "fixture", "duration": 1,
                   "rigVersion": "fixture", "clipUrl": "/avatar/clips/fixture.json"}],
        "summary": {"sign": 1, "fingerspell": 0, "unsupported": 0}, "release": "fixture",
    })
    payload = {"text": "Fixture", "language": "en", "requestId": str(uuid4())}
    client.patch(ROOT + "/users/me/settings", json={"saveHistory": True})
    assert client.post(ROOT + "/translate/text-to-sign", json=payload).is_success
    assert client.post(ROOT + "/translate/text-to-sign", json=payload).is_success
    record, = client.get(ROOT + "/history").json()["items"]
    assert client.delete(ROOT + "/history/" + record["id"]).status_code == 204
    assert client.post(ROOT + "/translate/text-to-sign", json=payload).is_success
    assert client.get(ROOT + "/history").json()["items"] == []

