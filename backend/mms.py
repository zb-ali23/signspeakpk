"""Bounded, session-scoped access to the persistent local MMS process."""

import base64
import json
import os
import subprocess
import sys
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor, TimeoutError
from hashlib import sha256
from pathlib import Path
from queue import Empty, Full, Queue
from threading import RLock, Thread
from time import monotonic

from .providers import AzureSpeech, MAX_SPEECH_BYTES, ProviderUnavailable


MAX_RESPONSE_CHARS = 4 * ((MAX_SPEECH_BYTES + 2) // 3) + 1024


class SpeechBusy(Exception):
    pass


class UnsupportedSpeech(Exception):
    pass


class MmsSpeech:
    provider = "mms"
    media_type = "audio/wav"
    ttl = 120
    cache_bytes = 8 * 1024 * 1024
    job_timeout = 75

    def __init__(self):
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="mms")
        self._lock = RLock()
        self._cache = OrderedDict()
        self._pending = None
        self._cache_pending = False
        self._waiters = 0
        self._process = None
        self._closed = False
        self._prewarm = tuple(dict.fromkeys(language.strip() for language in os.getenv("SSP_MMS_PREWARM", "").split(",")
                                            if language.strip() in {"en", "ur"}))

    def start(self):
        if self._prewarm:
            self._executor.submit(self._warm, self._prewarm)

    def _warm(self, languages):
        try:
            self._infer(None, languages[0], 1)
        except ProviderUnavailable:
            pass
        with self._lock:
            if len(languages) > 1 and not self._closed:
                self._executor.submit(self._warm, languages[1:])

    def expire(self):
        with self._lock:
            current = monotonic()
            for key in [key for key, (expiry, _) in self._cache.items() if expiry <= current]:
                del self._cache[key]

    def forget_session(self, session):
        with self._lock:
            for key in [key for key in self._cache if key[0] == session]:
                del self._cache[key]
            if self._pending and self._pending[0][0] == session:
                self._cache_pending = False

    def synthesize(self, text, language, rate, session):
        if len(text) > 240:
            raise UnsupportedSpeech
        key = (session, language, rate, sha256(text.encode()).digest())
        with self._lock:
            if self._closed:
                raise ProviderUnavailable
            self.expire()
            if key in self._cache:
                self._cache.move_to_end(key)
                return self._cache[key][1]
            if self._waiters >= 8 or (self._pending and self._pending[0] != key):
                raise SpeechBusy
            if not self._pending:
                self._cache_pending = True
                job = self._executor.submit(self._generate, key, text)
                self._pending = (key, job)
            _, job = self._pending
            self._waiters += 1
        try:
            return job.result(timeout=self.job_timeout + 2)
        except TimeoutError:
            raise ProviderUnavailable from None
        finally:
            with self._lock:
                self._waiters -= 1

    def _generate(self, key, text):
        _, language, rate, _ = key
        try:
            audio = self._infer(text, language, rate)
            with self._lock:
                if not self._closed and self._cache_pending and len(audio) <= self.cache_bytes:
                    self._cache[key] = (monotonic() + self.ttl, audio)
                    while len(self._cache) > 32 or sum(len(data) for _, data in self._cache.values()) > self.cache_bytes:
                        self._cache.popitem(last=False)
            return audio
        finally:
            with self._lock:
                self._pending = None

    def _connect(self):
        if self._closed:
            raise ProviderUnavailable
        if self._process and self._process.poll() is None:
            return self._process, self._responses
        self._stop_process()
        # The model process needs OS paths and model settings, without app credentials.
        os_keys = {"PATH", "SYSTEMROOT", "WINDIR", "SYSTEMDRIVE", "TEMP", "TMP", "HOME", "USERPROFILE",
                   "LOCALAPPDATA", "APPDATA", "HF_HOME", "HF_HUB_CACHE", "XDG_CACHE_HOME"}
        env = {key: value for key, value in os.environ.items()
               if key.upper() in os_keys or key.startswith("SSP_MMS_")}
        env.update(PYTHONUTF8="1", HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1")
        self._process = subprocess.Popen(
            [os.getenv("SSP_MMS_PYTHON") or sys.executable, "-u", "-m", "backend.mms_worker"],
            cwd=Path(__file__).resolve().parents[1], env=env, stdin=subprocess.PIPE,
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8",
            creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
        )
        self._responses = Queue(maxsize=2)

        def read_responses(stream, queue):
            try:
                while line := stream.readline(MAX_RESPONSE_CHARS + 1):
                    if len(line) > MAX_RESPONSE_CHARS or not line.endswith("\n"):
                        break
                    queue.put_nowait(line)
            except (OSError, UnicodeError, Full):
                pass
            finally:
                try:
                    queue.put_nowait(None)
                except Full:
                    pass

        Thread(target=read_responses, args=(self._process.stdout, self._responses), daemon=True).start()
        return self._process, self._responses

    def _infer(self, text, language, rate):
        try:
            with self._lock:
                process, responses = self._connect()
            process.stdin.write(json.dumps({"text": text, "language": language, "rate": rate}) + "\n")
            process.stdin.flush()
            response = json.loads(responses.get(timeout=self.job_timeout) or "{}")
            if not isinstance(response, dict):
                raise ValueError("Invalid local worker response.")
            if response.get("status") == "unsupported":
                raise UnsupportedSpeech
            if response.get("status") == "unavailable":
                raise ProviderUnavailable
            if response.get("status") != "ok":
                raise ValueError("Local worker failed.")
            if text is None:
                return b""
            audio = base64.b64decode(response["audio"], validate=True)
            if not audio or len(audio) > MAX_SPEECH_BYTES:
                raise ValueError("Invalid local worker audio size.")
            return audio
        except (OSError, ValueError, TypeError, KeyError, Empty):
            with self._lock:
                self._stop_process()
            raise ProviderUnavailable from None

    def _stop_process(self):
        if self._process:
            if self._process.poll() is None:
                if os.name == "nt":
                    # Windows' venv launcher can have a separate interpreter holding the pipes.
                    taskkill = Path(os.environ["SystemRoot"]) / "System32" / "taskkill.exe"
                    try:
                        subprocess.run([taskkill, "/pid", str(self._process.pid), "/t", "/f"],
                                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                       timeout=5, creationflags=subprocess.CREATE_NO_WINDOW)
                    except (OSError, subprocess.TimeoutExpired):
                        pass
                if self._process.poll() is None:
                    self._process.kill()
            self._process.wait()
            self._process.stdin.close()
            self._process.stdout.close()
            self._process = None

    def close(self):
        with self._lock:
            self._closed = True
            self._cache.clear()
            self._stop_process()
        self._executor.shutdown(wait=True, cancel_futures=True)


def create_speech_service():
    provider = os.getenv("SSP_TTS_PROVIDER", "azure").strip().lower()
    if provider == "mms":
        return MmsSpeech()
    if provider == "azure":
        return AzureSpeech()
    raise ValueError("Set SSP_TTS_PROVIDER to azure or mms.")
