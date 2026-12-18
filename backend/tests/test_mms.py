from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace
from threading import Event
import sys

import pytest
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.core import Config
from backend.meaning import ground_glosses, render_pair
from backend.mms import MmsSpeech, SpeechBusy
from backend.mms_english_decoder import accelerate_english_decoder
from backend.mms_worker import speech_chunks
from backend.sequence import text_for_mms
from backend.providers import ProviderUnavailable
from test_workflows import ORIGIN, ROOT, add, create, login, register


def test_mms_cache_is_session_scoped_and_expires(monkeypatch):
    seconds = [100]
    calls = []
    service = MmsSpeech()
    monkeypatch.setattr("backend.mms.monotonic", lambda: seconds[0])
    monkeypatch.setattr(service, "_infer", lambda *args: calls.append(args) or b"audio")
    try:
        assert service.synthesize("Hello.", "en", 1, "session-a") == b"audio"
        assert service.synthesize("Hello.", "en", 1, "session-a") == b"audio"
        service.synthesize("Hello.", "en", 1, "session-b")
        assert len(calls) == 2
        seconds[0] += 121
        service.expire()
        service.synthesize("Hello.", "en", 1, "session-a")
        assert len(calls) == 3
    finally:
        service.close()


def test_mms_coalesces_duplicates_and_limits_queue(monkeypatch):
    service = MmsSpeech()
    running, release = Event(), Event()
    calls = []

    def infer(*args):
        calls.append(args)
        running.set()
        assert release.wait(3)
        return b"audio"

    monkeypatch.setattr(service, "_infer", infer)
    with ThreadPoolExecutor(max_workers=2) as callers:
        try:
            first = callers.submit(service.synthesize, "Hello.", "en", 1, "session-a")
            assert running.wait(2)
            second = callers.submit(service.synthesize, "Hello.", "en", 1, "session-a")
            with pytest.raises(SpeechBusy):
                service.synthesize("Other text.", "en", 1, "session-a")
        finally:
            release.set()
        assert first.result() == second.result() == b"audio"
    service.close()
    assert len(calls) == 1


def test_urdu_boundary_pauses_preserve_words():
    assert speech_chunks("سلام۔ پانی کہاں ہے؟ خدا حافظ۔") == [
        ("سلام", 0.26), ("پانی کہاں ہے", 0.30), ("خدا حافظ", 0.0),
    ]
    assert speech_chunks("I do not want water.") == [("I do not want water", 0.0)]


def test_urdu_spoken_form_preserves_person_time_destination_and_negation():
    labels = ["YOU", "NOT", "GO", "SCHOOL", "TOMORROW"]
    displayed = render_pair(ground_glosses(labels))[1]
    assert "/" in displayed
    assert text_for_mms(displayed, "ur", "sentence", labels) == "کل آپ کی روانگی اسکول کے لیے نہیں ہوگی۔"
    assert text_for_mms("مجھے پانی نہیں چاہیے۔", "ur", "sentence", []) == "مجھے پانی نہیں چاہیے۔"


def test_missing_decoder_graph_leaves_original_decoder(monkeypatch):
    def compile_model(*_):
        raise RuntimeError("missing graph")

    monkeypatch.setitem(sys.modules, "openvino", SimpleNamespace(Core=lambda: SimpleNamespace(
        compile_model=compile_model)))
    original = object()
    assert accelerate_english_decoder(None, original, "missing.onnx", 4) is original


def test_decoder_execution_failure_uses_torch_and_disables_acceleration(monkeypatch):
    class BrokenModel:
        def output(self, _):
            return 0

        def __call__(self, _):
            raise RuntimeError("compile succeeded, execution failed")

    class Module:
        def eval(self):
            return self

    compiled = BrokenModel()
    monkeypatch.setitem(sys.modules, "openvino", SimpleNamespace(Core=lambda: SimpleNamespace(
        compile_model=lambda *_: compiled)))

    def original(spectrogram, **_):
        return spectrogram

    original.config = SimpleNamespace(upsample_rates=[8, 8, 2, 2])
    torch = SimpleNamespace(nn=SimpleNamespace(Module=Module))
    spectrogram = SimpleNamespace(contiguous=lambda: SimpleNamespace(numpy=lambda: [0]))
    selected = accelerate_english_decoder(torch, original, "model.onnx", 4)
    assert selected.forward(spectrogram) is spectrogram
    assert selected.compiled is None


def test_mms_route_offline_consent_private_cache_and_provider_recovery(database, monkeypatch):
    service = MmsSpeech()
    attempts = []

    def infer(text, language, rate):
        attempts.append((text, language, rate))
        if len(attempts) == 1:
            raise ProviderUnavailable
        return b"sample-audio"

    monkeypatch.setattr(service, "_infer", infer)
    config = Config(environment="development", origin=ORIGIN, dev_simulation=True)
    with TestClient(create_app(config, database, speech_service=service), headers={"Origin": ORIGIN}) as client:
        assert register(client, "audio@example.org").status_code == 201
        assert login(client, "audio@example.org").status_code == 200
        assert client.get(ROOT + "/users/me/settings").json()["speechProvider"] == "mms"
        workflow = add(client, create(client), "HELLO").json()
        request = {"workflowId": workflow["id"], "revision": workflow["revision"], "language": "en",
                   "output": "sequence"}
        assert client.post(ROOT + "/speech/tts", json=request).status_code == 403
        assert client.patch(ROOT + "/users/me/settings", json={"speechEnabled": True}).is_success
        assert client.put(ROOT + "/users/me/consents/speech", json={"allowed": False}).is_success
        assert client.post(ROOT + "/speech/tts", json=request).status_code == 503
        response = client.post(ROOT + "/speech/tts", json=request)
        assert response.status_code == 200 and response.content == b"sample-audio"
        assert response.headers["Content-Type"] == "audio/wav"
        assert response.headers["Cache-Control"] == "no-store"
        assert client.post(ROOT + "/speech/tts", json=request).status_code == 200
        assert len(attempts) == 2
        assert client.post(ROOT + "/auth/logout").status_code == 204
        assert client.post(ROOT + "/speech/tts", json=request).status_code == 401
        assert login(client, "audio@example.org").status_code == 200
        assert client.post(ROOT + "/speech/tts", json=request).status_code == 200
        assert attempts == [("Hello", "en", 1)] * 3
