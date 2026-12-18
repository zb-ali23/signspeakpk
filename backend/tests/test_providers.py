from uuid import uuid4

from json import dumps, loads

import httpx
import pytest

from backend.providers import (AzureSpeech, GroqSentence, OpenAISentence, ProviderRateLimited,
                               ProviderUnavailable, create_sentence_service)


def test_openai_minimum_payload_and_schema(monkeypatch):
    monkeypatch.setenv("SSP_OPENAI_API_KEY", "mock-only")
    monkeypatch.setenv("SSP_OPENAI_MODEL", "mock-only")
    rid = uuid4().hex

    def post(url, *, json, **kwargs):
        assert json["store"] is False
        assert json["text"]["format"]["strict"] is True
        assert rid not in repr(json)
        assert loads(json["input"]) == {"glosses": ["I", "NOT", "WANT", "WATER"]}
        return httpx.Response(200, json={"status": "completed", "output": [
            {"type": "message", "content": [
                {"type": "output_text", "text": '{"meaning":null}'}
            ]}
        ]}, request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx, "post", post)
    assert OpenAISentence().generate(["I", "NOT", "WANT", "WATER"], "ur").status == "uncertain"


def test_azure_escapes_text_and_applies_configured_voice(monkeypatch):
    monkeypatch.setenv("SSP_AZURE_SPEECH_KEY", "mock-only")
    monkeypatch.setenv("SSP_AZURE_SPEECH_REGION", "test-region")
    with pytest.raises(ProviderUnavailable):
        AzureSpeech().synthesize("fixture", "ur", "asad", 1)
    monkeypatch.setenv("SSP_AZURE_SPEECH_REGION", "eastus")

    def post(url, *, headers, content, **kwargs):
        assert url.startswith("https://eastus.tts.speech.microsoft.com/")
        ssml = content.decode()
        assert 'ur-PK-AsadNeural' in ssml
        assert "A &amp; B &lt; C" in ssml
        assert 'rate="+20%"' in ssml
        assert headers["Content-Type"] == "application/ssml+xml"
        return httpx.Response(200, content=b"only-test-audio", headers={"Content-Type": "audio/mpeg"},
                              request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx, "post", post)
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
        assert kwargs["headers"] == {"Authorization": "Bearer mock-only"}
        assert kwargs["timeout"] == 8
        assert json["model"] == "openai/gpt-oss-120b"
        assert json["response_format"]["json_schema"]["strict"] is True
        assert loads(json["messages"][-1]["content"]) == {
            "glosses": ["I", "WANT", "WATER"],
        }
        return httpx.Response(200, json={"choices": [{"finish_reason": "stop", "message": {
            "content": dumps({"meaning": {"intent": "want", "actor": "I", "entity": "WATER", "time": "none", "negated": False}}),
        }}]}, request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx, "post", post)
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

    monkeypatch.setattr(httpx, "post", post)
    with pytest.raises(error) as raised:
        GroqSentence().generate(["WHERE", "WATER"], "en")
    if status == 429:
        assert raised.value.retry_seconds == 17
    assert len(calls) == 1


def test_groq_timeout_and_openai_selection(monkeypatch):
    monkeypatch.setenv("SSP_GROQ_API_KEY", "mock-only")

    def post(url, **kwargs):
        raise httpx.ReadTimeout("mock timeout")

    monkeypatch.setattr(httpx, "post", post)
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

    monkeypatch.setattr(httpx, "post", post)
    service = GroqSentence()
    for language in ("en", "ur"):
        result = service.generate(["YOU", "NOT", "GO", "SCHOOL", "TOMORROW"], language)
        assert result.status == "uncertain" and not result.sentence
