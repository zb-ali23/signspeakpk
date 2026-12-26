"""Exercise the production SPA over loopback HTTPS with synthetic browser fixtures."""
import argparse
import asyncio
from datetime import datetime, timedelta, timezone
from ipaddress import ip_address
from pathlib import Path
import socket
from tempfile import TemporaryDirectory
from threading import Thread
from time import monotonic, sleep
from urllib.parse import urlencode, urlsplit
from uuid import UUID, uuid4

import mongomock
import uvicorn
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import Response, WebSocket
from playwright.sync_api import TimeoutError as BrowserTimeout, expect, sync_playwright
from starlette.websockets import WebSocketDisconnect

from backend.app import create_app
from backend.core import Config


def test_certificate(directory):
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "127.0.0.1")])
    current = datetime.now(timezone.utc)
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
            .serial_number(x509.random_serial_number()).not_valid_before(current - timedelta(minutes=1))
            .not_valid_after(current + timedelta(hours=1))
            .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ip_address("127.0.0.1"))]), critical=False)
            .sign(key, hashes.SHA256()))
    certificate_path, key_path = directory / "cert.pem", directory / "key.pem"
    certificate_path.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    key_path.write_bytes(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                          serialization.NoEncryption()))
    return certificate_path, key_path


def wait_for_browser(page, condition):
    deadline = monotonic() + 10
    while monotonic() < deadline:
        if page.evaluate(condition):
            return
        sleep(.1)
    raise AssertionError(f"Browser condition did not become true: {condition}")


CAPTION = "<b>Fixture caption</b>"
ACCOUNT_NAME = "<b>Fixture account</b>"


def verify_browser(origin, storage_fallback=False):
    signed_in = True
    user = {"id": "fixture", "name": "Browser Fixture", "email": "fixture@example.org", "role": "user", "profile": "hearing"}
    literal = "<b>synthetic text</b>"
    google_url = "https://accounts.google.com/o/oauth2/v2/auth?" + urlencode({
        "redirect_uri": origin + "/api/auth/google/callback", "state": "fixture",
    })

    def api(route, account=user):
        nonlocal signed_in
        path = urlsplit(route.request.url).path
        if path == "/api/auth/me":
            route.fulfill(json={"user": account if signed_in else None, "csrfToken": "fixture-csrf"})
        elif path == "/api/auth/logout":
            assert route.request.headers["x-csrf-token"] == "fixture-csrf"
            signed_in = False
            route.fulfill(status=204)
        elif path == "/api/users/me/settings":
            route.fulfill(json={"settings": {"uiLanguage": "en"}, "consents": {}})
        elif path == "/api/translate/text-to-sign":
            route.fulfill(json={"items": [
                {"kind": "technical", "text": "Fixture motion", "clipUrl": "/avatar/clips/rig-demo.json"},
                {"kind": "unsupported", "text": literal},
            ]})
        elif path == "/api/auth/google/status":
            route.fulfill(json={"available": True, "origin": origin})
        elif path == "/api/auth/google/start":
            route.fulfill(json={"url": google_url})
        elif path == "/api/admin/overview":
            route.fulfill(json={"users": {"total": 1, "active": 1, "suspended": 0, "admins": 1},
                                "health": {"api": "ok", "database": "ok"}, "modules": {}})
        elif path == "/api/admin/users":
            route.fulfill(json={"items": [dict(user, name=ACCOUNT_NAME)], "total": 1})
        elif path == "/api/admin/audit":
            route.fulfill(json={"items": [], "total": 0})
        else:
            route.fulfill(json={})

    expect.set_options(timeout=15000)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", args=[
            "--enable-webgl", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
        ])
        context = browser.new_context(ignore_https_errors=True, permissions=["camera", "microphone"],
                                      viewport={"width": 390, "height": 840})
        if storage_fallback:
            context.add_init_script("window.BroadcastChannel = undefined;")
        context.add_init_script("""window.policyViolations = [];
            addEventListener('securitypolicyviolation', event => policyViolations.push(event.effectiveDirective));""")
        context.route("**/api/**", lambda route: api(route))
        context.route("https://accounts.google.com/**", lambda route: route.fulfill(body="Google navigation fixture"))
        page = context.new_page()
        app_errors = []
        page.on("pageerror", lambda error: app_errors.append(str(error)))
        response = page.goto(origin + "/app/text-to-sign")
        assert response and "script-src 'self'" in response.headers["content-security-policy"]
        try:
            page.locator("#tts-input").fill("Fixture translation", timeout=15000)
        except BrowserTimeout as error:
            raise AssertionError(f"Translation page failed at {urlsplit(page.url).path}. Browser errors: {app_errors}") from error
        page.get_by_role("button", name="Translate to PSL", exact=True).click()
        expect(page.get_by_text(literal, exact=False).first).to_be_visible()
        expect(page.get_by_text("synthetic text", exact=True)).to_have_count(0)
        with page.expect_response(lambda result: result.ok and result.url.endswith("rocketbox-male-04.glb")):
            page.get_by_role("button", name="Load 3D avatar").click()
        expect(page.locator("canvas")).to_be_visible()
        wait_for_browser(page, """performance.getEntriesByType('resource')
            .some(entry => entry.name.endsWith('/avatar/clips/rig-demo.json') && entry.encodedBodySize > 0)""")
        assert page.evaluate("policyViolations") == []

        admin = context.new_page()
        admin.route("**/api/auth/me", lambda route: api(route, dict(user, role="admin")))
        admin.goto(origin + "/app/admin/accounts")
        accounts = admin.get_by_role("region", name="Users", exact=True)
        expect(accounts.get_by_text(ACCOUNT_NAME, exact=True)).to_be_visible()
        expect(accounts.get_by_text("Fixture account", exact=True)).to_have_count(0)
        admin.close()

        denied = context.new_page()
        denied.add_init_script("""navigator.mediaDevices.getUserMedia = () => {
            window.captureAttempts = (window.captureAttempts || 0) + 1;
            return Promise.reject(new DOMException('Fixture denial', 'NotAllowedError'));
        };""")
        denied.goto(origin + "/app/recognition")
        expect(denied.get_by_role("button", name="Start camera")).to_be_visible()
        assert denied.evaluate("!window.captureAttempts")
        denied.get_by_role("button", name="Start camera").click()
        expect(denied.get_by_role("alert").filter(has_text="Permission was denied")).to_be_visible()
        assert denied.evaluate("window.captureAttempts === 1 && !document.querySelector('video').srcObject")
        denied.close()

        streaming = context.new_page()
        streaming.route("**/api/health", lambda route: route.fulfill(json={"models": {"static": True}}))
        streaming.add_init_script("""const acquireCamera = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
            navigator.mediaDevices.getUserMedia = async (constraints) => {
                window.captureAttempts = (window.captureAttempts || 0) + 1;
                const stream = await acquireCamera(constraints);
                window.recognitionTracks = stream.getTracks();
                return stream;
            };""")
        streaming.goto(origin + "/app/recognition")
        start_recognition = streaming.get_by_role("button", name="Start recognition")
        start_recognition.click()
        assert streaming.evaluate("!window.captureAttempts")
        streaming.get_by_role("dialog").get_by_role("button", name="Decline").click()
        expect(start_recognition).to_be_enabled()
        assert streaming.evaluate("!window.captureAttempts")
        start_recognition.click()
        streaming.get_by_role("dialog").get_by_role("button", name="Continue").click()
        expect(streaming.get_by_text("Service unavailable", exact=True).first).to_be_visible()
        assert streaming.evaluate("window.captureAttempts === 1 && recognitionTracks.every(track => track.readyState === 'ended')")
        streaming.close()

        voice = context.new_page()
        voice.add_init_script("""window.SpeechRecognition = class {
            start() {
                window.speechStarts = (window.speechStarts || 0) + 1;
                this.onerror?.({error: 'not-allowed'});
            }
            abort() { window.speechAborts = (window.speechAborts || 0) + 1; }
        };""")
        voice.goto(origin + "/app/voice-to-sign")
        voice.get_by_role("button", name="Start listening").click()
        assert voice.evaluate("!window.speechStarts")
        voice.get_by_role("dialog").get_by_role("button", name="Continue").click()
        expect(voice.get_by_role("alert").filter(has_text="Microphone permission was denied")).to_be_visible()
        assert voice.evaluate("window.speechStarts === 1 && window.speechAborts === 1")
        voice.close()

        voice = context.new_page()
        voice.add_init_script("""window.SpeechRecognition = class {
            start() { window.fixtureRecognizer = this; }
            abort() {}
        };""")
        voice.route("**/api/users/me/settings", lambda route: route.fulfill(json={
            "settings": {"uiLanguage": "en", "outputLanguage": "en"}, "consents": {"browserStt": True},
        }))
        voice.goto(origin + "/app/voice-to-sign")
        spoken = voice.get_by_role("group", name="Spoken language")
        submitted = []
        voice.on("request", lambda request: submitted.append(request.post_data_json)
                 if urlsplit(request.url).path == "/api/translate/text-to-sign" else None)
        for language, button, locale, transcript in (
            ("en", "English", "en-US", "Synthetic speech"),
            ("ur", "اردو", "ur-PK", "نمونہ تقریر"),
        ):
            spoken.get_by_role("button", name=button, exact=True).click()
            voice.get_by_role("button", name="Start listening").click()
            wait_for_browser(voice, f"window.fixtureRecognizer?.lang === '{locale}'")
            count = len(submitted)
            voice.evaluate("""text => {
                const phrase = [{transcript: text}];
                phrase.isFinal = true;
                fixtureRecognizer.onresult({resultIndex: 0, results: [phrase]});
                fixtureRecognizer.onend();
            }""", transcript)
            expect(voice.locator("#vts-transcript")).to_have_value(transcript)
            assert len(submitted) == count
            with voice.expect_request("**/api/translate/text-to-sign") as request:
                voice.get_by_role("button", name="Translate to PSL", exact=True).click()
            assert {key: request.value.post_data_json[key] for key in ("text", "language", "source")} == {
                "text": transcript, "language": language, "source": "voiceToSign",
            }
            expect(voice.get_by_role("button", name="Clear", exact=True)).to_be_enabled()
            voice.get_by_role("button", name="Clear", exact=True).click()
        voice.close()

        call = context.new_page()
        call.add_init_script("""const NativePeer = window.RTCPeerConnection;
            window.RTCPeerConnection = class extends NativePeer {
                constructor(config) {
                    super(config);
                    window.testCallPeer = this;
                }
            };""")
        call.goto(origin + "/app/video-call")
        expect(call.get_by_text("Calling service connected", exact=True)).to_be_visible()
        preview = call.get_by_role("button", name="Test camera and microphone")
        cancel_devices = call.get_by_role("button", name="Cancel camera and microphone request")
        call.evaluate("""() => {
            const media = navigator.mediaDevices;
            window.fixtureAcquireMedia = media.getUserMedia.bind(media);
            media.getUserMedia = () => Promise.reject(new DOMException('Fixture denial', 'NotAllowedError'));
        }""")
        preview.click()
        expect(call.get_by_role("alert").filter(has_text="Permission was denied")).to_be_visible()
        assert call.evaluate("!document.querySelector(\"video[aria-label='Your camera']\").srcObject")
        call.evaluate("""window.deferMediaRequests = () => {
            window.finishMediaRequests = [];
            navigator.mediaDevices.getUserMedia = constraints => new Promise(resolve => {
                finishMediaRequests.push(async () => {
                    const stream = await fixtureAcquireMedia(constraints);
                    resolve(stream);
                    return stream.getTracks();
                });
            });
        };""")
        call.evaluate("window.deferMediaRequests()")
        preview.click()
        wait_for_browser(call, "finishMediaRequests.length === 1")
        cancel_devices.focus()
        call.keyboard.press("Enter")
        expect(preview).to_be_enabled()
        preview.click()
        wait_for_browser(call, "finishMediaRequests.length === 2")
        call.evaluate("async () => { window.cancelledTracks = await finishMediaRequests[0](); }")
        wait_for_browser(call, "cancelledTracks.every(track => track.readyState === 'ended')")
        expect(cancel_devices).to_be_visible()
        call.evaluate("""async () => {
            await finishMediaRequests[1]();
            navigator.mediaDevices.getUserMedia = fixtureAcquireMedia;
        }""")
        expect(call.get_by_role("button", name="Stop preview")).to_be_visible()
        tracks = call.locator("video[aria-label='Your camera']").evaluate(
            "(video) => video.srcObject.getTracks().map(track => track.kind).sort()")
        assert tracks == ["audio", "video"]
        assert call.evaluate("""() => new Promise((resolve, reject) => {
            const worker = new Worker('/policy-fixture-worker.js');
            const timeout = setTimeout(() => { worker.terminate(); reject(new Error('Worker timed out')); }, 5000);
            worker.onmessage = event => { clearTimeout(timeout); worker.terminate(); resolve(event.data); };
            worker.onerror = event => { clearTimeout(timeout); worker.terminate(); reject(event); };
        })""") == "ready"
        call.evaluate("""() => {
            const bytes = new ArrayBuffer(844);
            const pcm = new DataView(bytes);
            pcm.setUint32(0, 0x52494646);  // RIFF
            pcm.setUint32(4, bytes.byteLength - 8, true);
            pcm.setUint32(8, 0x57415645);  // WAVE
            pcm.setUint32(12, 0x666d7420); // fmt
            pcm.setUint32(16, 16, true);
            pcm.setUint16(20, 1, true);
            pcm.setUint16(22, 1, true);
            pcm.setUint32(24, 8000, true);
            pcm.setUint32(28, 8000, true);
            pcm.setUint16(32, 1, true);
            pcm.setUint16(34, 8, true);
            pcm.setUint32(36, 0x64617461); // data
            pcm.setUint32(40, 800, true);
            new Uint8Array(bytes, 44).fill(128);
            const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
            const audio = document.createElement('audio');
            document.body.append(audio);
            const finish = (loaded) => {
                window.fixtureAudioLoaded = loaded;
                audio.remove();
                URL.revokeObjectURL(url);
            };
            audio.onloadedmetadata = () => finish(audio.duration > 0);
            audio.onerror = () => finish(false);
            audio.preload = 'metadata';
            audio.src = url;
            audio.load();
        }""")
        wait_for_browser(call, "typeof window.fixtureAudioLoaded === 'boolean'")
        assert call.evaluate("window.fixtureAudioLoaded")
        assert call.evaluate("policyViolations") == []

        peer_context = browser.new_context(ignore_https_errors=True, permissions=["camera", "microphone"],
                                           viewport={"width": 390, "height": 840})
        peer_context.route("**/api/**", lambda route: api(route, dict(user, id="peer", email="peer@example.org")))
        peer = peer_context.new_page()
        peer.goto(origin + "/app/video-call")
        expect(peer.get_by_text("Calling service connected", exact=True)).to_be_visible()
        call.get_by_label("Recipient email").fill("peer@example.org")
        start_call = call.get_by_role("button", name="Start call", exact=True)
        call.get_by_role("button", name="Stop preview").click()
        call.evaluate("window.deferMediaRequests()")
        start_call.click()
        wait_for_browser(call, "finishMediaRequests.length === 1")
        cancel_devices.click()
        start_call.click()
        wait_for_browser(call, "finishMediaRequests.length === 2")
        call.evaluate("async () => { window.cancelledTracks = await finishMediaRequests[0](); }")
        wait_for_browser(call, "cancelledTracks.every(track => track.readyState === 'ended')")
        expect(cancel_devices).to_be_visible()
        expect(peer.get_by_role("dialog")).to_have_count(0)
        call.evaluate("""async () => {
            await finishMediaRequests[1]();
            navigator.mediaDevices.getUserMedia = fixtureAcquireMedia;
        }""")
        answer = peer.get_by_role("dialog").get_by_role("button", name="Accept", exact=True)
        expect(answer).to_be_visible()
        expect(call.get_by_text("Calling", exact=True)).to_be_visible()
        assert not call.evaluate("Boolean(window.testCallPeer)")
        answer.click()
        for participant in (call, peer):
            expect(participant.get_by_text("Connected", exact=True)).to_be_visible()
            wait_for_browser(participant, """document.querySelector('video[aria-label="Remote participant video"]')
                ?.srcObject?.getTracks().length === 2""")
            participant.evaluate("""window.callTracks =
                document.querySelector('video[aria-label="Your camera"]').srcObject.getTracks();""")
        captions = call.get_by_role("log", name="Live captions")
        expect(captions.get_by_text(CAPTION, exact=True)).to_be_visible()
        expect(captions.get_by_text("Fixture caption", exact=True)).to_have_count(0)
        peer.get_by_role("button", name="End call", exact=True).click()
        expect(call.get_by_text("Call ended", exact=True)).to_be_visible()
        for participant in (call, peer):
            wait_for_browser(participant, "callTracks.every(track => track.readyState === 'ended')")
        call.evaluate("delete window.testCallPeer")
        call.get_by_role("button", name="Start call", exact=True).click()
        expect(answer).to_be_visible()
        expect(call.get_by_text("Calling", exact=True)).to_be_visible()
        assert not call.evaluate("Boolean(window.testCallPeer)")
        answer.click()
        expect(call.get_by_text("Connected", exact=True)).to_be_visible()
        call.evaluate("""() => {
            window.failedCallTracks = document.querySelector('video[aria-label="Your camera"]').srcObject.getTracks();
            Object.defineProperty(window.testCallPeer, 'connectionState', {value: 'failed'});
            window.testCallPeer.dispatchEvent(new Event('connectionstatechange'));
        }""")
        expect(call.get_by_text("Connection failed", exact=True)).to_be_visible()
        wait_for_browser(call, "failedCallTracks.every(track => track.readyState === 'ended')")
        expect(peer.get_by_text("Call ended", exact=True)).to_be_visible()
        peer_context.close()
        call.get_by_role("button", name="Test camera").click()
        expect(call.get_by_role("button", name="Stop preview")).to_be_visible()

        call.evaluate("""window.fixtureTracks = document.querySelector("video[aria-label='Your camera']").srcObject.getTracks();
            localStorage.setItem("ssp.session", "old");
            sessionStorage.setItem("ssp.session", "old");""")

        recognition = context.new_page()
        recognition.goto(origin + "/app/recognition")
        recognition.evaluate("""() => {
            navigator.mediaDevices.getUserMedia = () => new Promise(resolve => {
                window.finishCameraGrant = () => resolve({ getTracks: () => [{ stop: () => { window.lateCameraStopped = true; } }] });
            });
        }""")
        recognition.get_by_role("button", name="Start camera").click()
        wait_for_browser(recognition, "Boolean(window.finishCameraGrant)")
        menu = page.locator("#mobile-navigation")
        page.get_by_role("button", name="Open menu").click()
        menu.get_by_role("button", name="Sign out").click()
        expect(page).to_have_url(origin + "/login")
        expect(call).to_have_url(origin + "/login")
        expect(recognition).to_have_url(origin + "/login")
        recognition.evaluate("window.finishCameraGrant()")
        wait_for_browser(recognition, "Boolean(window.lateCameraStopped)")
        assert call.evaluate("fixtureTracks.every(track => track.readyState === 'ended')")
        assert call.evaluate("!localStorage.getItem('ssp.session') && !sessionStorage.getItem('ssp.session')")
        assert call.evaluate("localStorage.getItem('ssp.auth-event') === null")
        page.evaluate("""const inline = document.createElement('script');
            inline.textContent = 'window.inlineFixtureRan = true'; document.head.append(inline);""")
        wait_for_browser(page, "policyViolations.includes('script-src-elem')")
        assert not page.evaluate("Boolean(window.inlineFixtureRan)")
        with page.expect_navigation(url=google_url):
            page.locator(".google-signin").click()
        expect(page.get_by_text("Google navigation fixture")).to_be_visible()
        browser.close()


def run(dist, storage_fallback=False):
    with TemporaryDirectory(prefix="ssp-browser-policy-") as temporary, socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        origin = f"https://127.0.0.1:{listener.getsockname()[1]}"
        app = create_app(Config(environment="production", origin=origin, frontend_dist=str(dist)),
                         database=mongomock.MongoClient(tz_aware=True).test)

        peers = {}
        request_id = call_id = None

        async def signaling(websocket: WebSocket):
            nonlocal request_id, call_id
            role = "caller" if "caller" not in peers else "peer"
            assert role not in peers
            peers[role] = websocket
            await websocket.accept()
            try:
                assert await websocket.receive_json() == {"type": "register"}
                await websocket.send_json({"type": "registered", "userId": role})
                async for message in websocket.iter_json():
                    other = peers.get("peer" if role == "caller" else "caller")
                    if other is None:
                        continue
                    kind = message["type"]
                    if kind == "call":
                        assert role == "caller" and message["to"] == "peer@example.org"
                        previous_id = request_id or str(uuid4())
                        request_id = message["requestId"]
                        assert UUID(request_id).version == 4 and request_id != previous_id
                        call_id = str(uuid4())
                        await websocket.send_json({"type": "accepted", "callId": call_id})
                        await websocket.send_json({"type": "unavailable", "requestId": previous_id})
                        await websocket.send_json({"type": "accepted", "callId": call_id, "requestId": previous_id})
                        outgoing = {"type": "incoming", "callId": call_id, "fromName": "Fixture caller"}
                    else:
                        assert message["callId"] == call_id
                        assert kind in {"accept", "offer", "answer", "ice", "hangup"}
                        outgoing = dict(message, type="accepted", requestId=request_id) if kind == "accept" else message
                    await other.send_json(outgoing)
                    if kind == "answer":
                        await other.send_json({"type": "caption", "callId": call_id,
                                               "from": "Fixture peer", "text": CAPTION, "source": "speech"})
            except WebSocketDisconnect:
                pass
            finally:
                peers.pop(role)

        app.add_api_websocket_route("/signal/call", signaling)
        app.router.routes.insert(-1, app.router.routes.pop())

        async def recognition(websocket: WebSocket):
            await websocket.accept()
            frame = await websocket.receive_bytes()
            assert frame.startswith(b"\xff\xd8") and len(frame) <= 512 * 1024
            await websocket.send_json({"type": "error"})
            await websocket.close()

        app.add_api_websocket_route("/signal/recognition", recognition)
        app.router.routes.insert(-1, app.router.routes.pop())

        async def worker():
            return Response("postMessage('ready')", media_type="text/javascript")

        app.add_api_route("/policy-fixture-worker.js", worker)
        app.router.routes.insert(-1, app.router.routes.pop())
        cert, key = test_certificate(Path(temporary))
        server = uvicorn.Server(uvicorn.Config(app, ssl_certfile=cert, ssl_keyfile=key, proxy_headers=False,
                                               access_log=False, log_level="warning"))
        def serve():
            with asyncio.Runner(loop_factory=asyncio.SelectorEventLoop) as runner:
                runner.run(server.serve(sockets=[listener]))

        thread = Thread(target=serve, daemon=True)
        thread.start()
        try:
            deadline = monotonic() + 10
            while not server.started and thread.is_alive() and monotonic() < deadline:
                sleep(.05)
            assert server.started, "Loopback HTTPS fixture failed to start"
            verify_browser(origin, storage_fallback)
        finally:
            server.should_exit = True
            thread.join(timeout=10)
    transport = "storage events" if storage_fallback else "BroadcastChannel"
    print("PASS: production CSP, two-party WSS/WebRTC with call request correlation, camera and microphone denial, recognition consent and error cleanup, "
          f"call end and failure cleanup, cross-tab logout via {transport}, WebGL, workers and Google navigation")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dist", type=Path, help="Vite build with VITE_SIGNALING_URL=/signal")
    parser.add_argument("--storage-fallback", action="store_true", help="disable BroadcastChannel in the logout fixture")
    args = parser.parse_args()
    run(args.dist, args.storage_fallback)
