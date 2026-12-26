from contextlib import contextmanager
from uuid import uuid4

from json import dumps, loads

import httpx
import pytest

from backend.providers import (AzureSpeech, GroqSentence, OpenAISentence, ProviderRateLimited,
                               MAX_JSON_BYTES, ProviderUnavailable, create_sentence_service, provider_post, provider_slots)


def mock_post(monkeypatch, handler):
    @contextmanager
    def stream(method, url, **kwargs):
        assert method == "POST"
        assert kwargs.pop("follow_redirects") is False
        original = handler(url, **kwargs)
        response = httpx.Response(original.status_code, headers=original.headers, request=original.request,
                                  stream=httpx.ByteStream(original.content))
        try:
            yield response
        finally:
            response.close()

    monkeypatch.setattr(httpx, "stream", stream)


def test_openai_minimum_payload_and_schema(monkeypatch):
    monkeypatch.setenv("SSP_OPENAI_API_KEY", "mock-only")
    monkeypatch.setenv("SSP_OPENAI_MODEL", "mock-only")
    rid = uuid4().hex

    def post(url, *, json, **kwargs):
        assert url == "https://api.openai.com/v1/responses"
        assert json["store"] is False
        assert json["text"]["format"]["strict"] is True
        assert rid not in repr(json)
        assert loads(json["input"]) == {"glosses": ["I", "NOT", "WANT", "WATER"]}
        return httpx.Response(200, json={"status": "completed", "output": [
            {"type": "message", "content": [
                {"type": "output_text", "text": '{"meaning":null}'}
            ]}
        ]}, request=httpx.Request("POST", url))

    mock_post(monkeypatch, post)
    assert OpenAISentence().generate(["I", "NOT", "WANT", "WATER"], "ur").status == "uncertain"


def test_azure_escapes_text_and_applies_configured_voice(monkeypatch):
    monkeypatch.setenv("SSP_AZURE_SPEECH_KEY", "mock-only")
    monkeypatch.setenv("SSP_AZURE_SPEECH_REGION", "test-region")
    with pytest.raises(ProviderUnavailable):
        AzureSpeech().synthesize("fixture", "ur", "asad", 1)
    monkeypatch.setenv("SSP_AZURE_SPEECH_REGION", "eastus")

    def post(url, *, headers, content, **kwargs):
        assert url == "https://eastus.tts.speech.microsoft.com/cognitiveservices/v1"
        ssml = content.decode()
        assert 'ur-PK-AsadNeural' in ssml
        assert "A &amp; B &lt; C" in ssml
        assert 'rate="+20%"' in ssml
        assert headers["Content-Type"] == "application/ssml+xml"
        return httpx.Response(200, content=b"only-test-audio", headers={"Content-Type": "audio/mpeg"},
                              request=httpx.Request("POST", url))

    mock_post(monkeypatch, post)
    assert AzureSpeech().synthesize("A & B < C", "ur", "asad", 1.2) == b"only-test-audio"



@pytest.mark.parametrize(("language", "sentence"), [
    ("en", "I want water."),
    ("ur", "مجھے پانی چاہیے۔"),
])
def test_groq_requests_and_validates_bilingual_sentences(monkeypatch, language, sentence):
    monkeypatch.setenv("SSP_LLM_PROVIDER", "groq")
    monkeypatch.setenv("SSP_GROQ_API_KEY", "mock-only")

    def post(url, *, json, **kwargs):
        assert url == "https://api.groq.com/openai/v1/chat/completions"
        assert kwargs["headers"] == {"Authorization": "Bearer mock-only", "Accept-Encoding": "identity"}
        assert kwargs["timeout"] == 8
        assert json["model"] == "openai/gpt-oss-120b"
        assert json["response_format"]["json_schema"]["strict"] is True
        assert loads(json["messages"][-1]["content"]) == {
            "glosses": ["I", "WANT", "WATER"],
        }
        return httpx.Response(200, json={"choices": [{"finish_reason": "stop", "message": {
            "content": dumps({"meaning": {"intent": "want", "actor": "I", "entity": "WATER", "time": "none", "negated": False}}),
        }}]}, request=httpx.Request("POST", url))

    mock_post(monkeypatch, post)
    service = create_sentence_service()
    assert isinstance(service, GroqSentence)
    assert service.generate(["I", "WANT", "WATER"], language).sentence == sentence


@pytest.mark.parametrize(("status", "error"), [(429, ProviderRateLimited), (503, ProviderUnavailable)])
def test_groq_rejects_http_errors_without_retry(monkeypatch, status, error):
    monkeypatch.setenv("SSP_GROQ_API_KEY", "mock-only")
    calls = []

    def post(url, **kwargs):
        calls.append(url)
        return httpx.Response(status, headers={"Retry-After": "17"}, request=httpx.Request("POST", url))

    mock_post(monkeypatch, post)
    with pytest.raises(error) as raised:
        GroqSentence().generate(["WHERE", "WATER"], "en")
    if status == 429:
        assert raised.value.retry_seconds == 17
    assert len(calls) == 1


def test_groq_timeout_and_openai_selection(monkeypatch):
    monkeypatch.setenv("SSP_GROQ_API_KEY", "mock-only")

    def post(url, **kwargs):
        raise httpx.ReadTimeout("mock timeout")

    mock_post(monkeypatch, post)
    with pytest.raises(ProviderUnavailable):
        GroqSentence().generate(["WHERE", "WATER"], "en")
    monkeypatch.setenv("SSP_LLM_PROVIDER", "openai")
    assert isinstance(create_sentence_service(), OpenAISentence)

@pytest.mark.parametrize("changed", [
    {"negated": False}, {"time": "TODAY"}, {"actor": "I"},
    {"entity": "WATER"}, {"intent": "ask_destination"},
])
def test_groq_withholds_a_provider_meaning_change(monkeypatch, changed):
    monkeypatch.setenv("SSP_GROQ_API_KEY", "mock-only")

    def post(url, **kwargs):
        proposed = {"intent": "go", "actor": "YOU", "entity": "SCHOOL", "time": "TOMORROW", "negated": True}
        proposed.update(changed)
        return httpx.Response(200, json={"choices": [{"finish_reason": "stop", "message": {
            "content": dumps({"meaning": proposed}),
        }}]}, request=httpx.Request("POST", url))

    mock_post(monkeypatch, post)
    service = GroqSentence()
    for language in ("en", "ur"):
        result = service.generate(["YOU", "NOT", "GO", "SCHOOL", "TOMORROW"], language)
        assert result.status == "uncertain" and not result.sentence


def test_groq_skips_unsupported_input_and_rejects_unstructured_output(monkeypatch):
    monkeypatch.setenv("SSP_GROQ_API_KEY", "mock-only")
    called = []

    def post(url, **kwargs):
        called.append(url)
        return httpx.Response(200, json={"choices": [{"finish_reason": "stop", "message": {
            "content": '{"meaning":{"intent":"greet","actor":"none","entity":"none","time":"none","negated":false,"text":"extra"}}',
        }}]}, request=httpx.Request("POST", url))

    mock_post(monkeypatch, post)
    service = GroqSentence()
    assert service.generate(["HELLO", "UNSUPPORTED"], "en").status == "uncertain"
    assert not called
    with pytest.raises(ProviderUnavailable):
        service.generate(["HELLO"], "ur")
    assert len(called) == 1


def test_bounded_stream_stops_reading_and_releases_slot(monkeypatch):
    reads = []

    class Chunks(httpx.SyncByteStream):
        def __iter__(self):
            for count in range(3):
                reads.append(count)
                yield b"a" * MAX_JSON_BYTES

    @contextmanager
    def stream(method, url, **kwargs):
        yield httpx.Response(200, stream=Chunks(), request=httpx.Request(method, url))

    monkeypatch.setattr(httpx, "stream", stream)
    with pytest.raises(ProviderUnavailable):
        provider_post("https://example.test", headers={}, timeout=8, maximum=MAX_JSON_BYTES)
    assert reads == [0, 1]
    for _ in range(4):
        assert provider_slots.acquire(blocking=False)
    try:
        with pytest.raises(ProviderRateLimited):
            provider_post("https://example.test", headers={}, timeout=8, maximum=MAX_JSON_BYTES)
    finally:
        for _ in range(4):
            provider_slots.release()
