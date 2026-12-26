"""Run against an isolated development stack, or use --ui with Vite alone."""

import os
import sys
from base64 import b64encode
from pathlib import Path
from tempfile import gettempdir
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


def run():
    origin = os.getenv("SSP_BROWSER_ORIGIN", "http://localhost:5173")
    email = os.getenv("SSP_BROWSER_TEST_EMAIL")
    password = os.getenv("SSP_BROWSER_TEST_PASSWORD")
    if not email or not password:
        raise SystemExit("Configure a verified synthetic account for the isolated browser smoke test.")
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", args=[
            "--enable-webgl", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
        ])
        context = browser.new_context(viewport={"width": 390, "height": 844})
        page = context.new_page()
        page.set_default_timeout(9000)
        page.set_default_navigation_timeout(25000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))

        page.goto(origin + "/login")
        page.locator("input[type=email]").fill(email)
        page.locator("input[autocomplete=current-password]").fill(password)
        page.locator("form button.btn-primary").click()
        page.wait_for_url("**/app", timeout=10000)
        page.reload()
        expect(page.locator("h1")).to_be_visible()

        page.goto(origin + "/app/settings")
        page.locator("#settings-privacy > summary").click()
        page.get_by_role("switch", name="Save translation history").click()
        expect(page.get_by_role("switch", name="Save translation history")).to_be_checked()
        page.goto(origin + "/app/recognition")
        page.get_by_label("Manual test label").fill("water")
        page.get_by_role("button", name="Add test label").click()
        expect(page.locator(".big-sign")).to_have_text("WATER")
        page.get_by_role("button", name="Finish phrase", exact=True).click()
        consent = page.get_by_role("dialog")
        expect(consent.get_by_role("button", name="Decline")).to_be_focused()
        page.get_by_role("button", name="Finish phrase", exact=True).evaluate("(button) => button.focus()")
        expect(consent.get_by_role("button", name="Decline")).to_be_focused()
        accessibility = page.context.new_cdp_session(page)
        names = accessibility.send("Accessibility.getFullAXTree")["nodes"]
        assert not any(node.get("name", {}).get("value") == "Finish phrase"
                       for node in names if not node["ignored"])
        page.keyboard.press("Shift+Tab")
        expect(consent.get_by_role("button", name="Continue")).to_be_focused()
        consent.get_by_role("button", name="Decline").click()
        expect(page.get_by_text("Sentence generation requires separate consent.", exact=False)).to_be_visible()
        page.goto(origin + "/app/history")
        page.get_by_role("button", name="Open saved translation").click()
        expect(page.get_by_role("dialog").get_by_text("WATER", exact=True)).to_be_visible()
        page.keyboard.press("Escape")
        expect(page.get_by_role("dialog")).to_have_count(0)
        expect(page.get_by_role("button", name="Open saved translation")).to_be_focused()
        page.goto(origin + "/app/admin/accounts")
        expect(page.get_by_role("heading", name="Access denied")).to_be_visible()

        page.goto(origin + "/app/text-to-sign")
        page.locator("textarea").fill("Hello world")
        page.locator("form button.btn-primary").click()
        expect(page.get_by_text("Unsupported: 2", exact=True)).to_be_visible()
        with page.expect_response(lambda res: res.ok and res.url.endswith("rocketbox-male-04.glb")):
            page.get_by_role("button", name="Load 3D avatar").click()
        expect(page.locator("canvas")).to_be_visible(timeout=20000)
        page.get_by_role("button", name="Run rig test").click()
        expect(page.get_by_text("Technical rig test", exact=False)).to_be_visible()
        expect(page.get_by_role("button", name="Pause", exact=True)).to_have_count(0, timeout=12000)
        expect(page.get_by_text("The avatar or animation could not load.", exact=False)).to_be_hidden()
        assert page.evaluate("""() => performance.getEntriesByType('resource').some(
          r => r.name.endsWith('rig-demo.json') && r.encodedBodySize > 0)""")
        page.get_by_role("button", name="Replay", exact=True).click()
        page.get_by_role("button", name="Pause", exact=True).click()
        page.get_by_role("button", name="Play", exact=True).click()
        fps = page.evaluate("""() => new Promise(resolve => {
          let frames = 0;
          const start = performance.now();
          requestAnimationFrame(function sample(t) {
            frames++;
            if (t - start > 1000) resolve(Math.round(frames * 1000 / (t - start)));
            else requestAnimationFrame(sample);
          });
        })""")
        cdp = page.context.new_cdp_session(page)
        cdp.send("Performance.enable")
        memory = next(metric["value"] for metric in cdp.send("Performance.getMetrics")["metrics"]
                      if metric["name"] == "JSHeapUsedSize")
        page.locator(".avatar-stage").screenshot(path=Path(gettempdir()) / "ssp-avatar-smoke.png")
        transfer = page.evaluate("""() => performance.getEntriesByType('resource').filter(
          r => r.name.endsWith('rocketbox-male-04.glb') && r.encodedBodySize > 0).map(
          r => ({bytes: r.encodedBodySize, ms: Math.round(r.duration)}))""")
        assert page.evaluate("innerWidth === document.documentElement.scrollWidth")

        page.emulate_media(reduced_motion="reduce")
        page.get_by_role("button", name="Run rig test").click()
        assert page.get_by_role("button", name="Pause", exact=True).count() == 0
        expect(page.get_by_role("button", name="Play", exact=True)).to_be_enabled()
        page.get_by_role("button", name="Play", exact=True).click()
        expect(page.get_by_role("button", name="Pause", exact=True)).to_be_visible()
        page.emulate_media(reduced_motion="no-preference")
        page.route("**/avatar/clips/rig-demo.json", lambda route: route.fulfill(status=404))
        page.get_by_role("button", name="Run rig test").click()
        expect(page.get_by_text("The avatar or animation could not load.", exact=False).last).to_be_visible()
        expect(page.locator("textarea")).to_have_value("Hello world")
        page.unroute("**/avatar/clips/rig-demo.json")

        # Temporary technical steps exercise the player without adding any release signs.
        transcript = ["Synthetic first", "Synthetic repeat", "Synthetic gap"]
        motions = [
            {"kind": "technical", "text": label, "clipUrl": "/avatar/clips/rig-demo.json"}
            for label in transcript[:2]
        ]
        motions.append({"kind": "unsupported", "text": transcript[2]})
        page.route("**/api/translate/text-to-sign", lambda route: route.fulfill(json={"items": motions}))
        page.locator("textarea").fill("Synthetic playback fixture")
        page.locator("form button.btn-primary").click()
        avatar_status = page.locator(".avatar-stage + [role=status]")
        expect(avatar_status).to_contain_text("Synthetic first")
        page.get_by_role("button", name="Play", exact=True).click()
        expect(avatar_status).to_contain_text("Synthetic repeat", timeout=12000)
        expect(page.get_by_role("button", name="Pause", exact=True)).to_be_visible()
        expect(avatar_status).to_contain_text("Synthetic gap", timeout=12000)
        expect(page.get_by_role("button", name="Play", exact=True)).to_be_disabled()
        page.get_by_role("button", name="Previous", exact=True).click()
        expect(avatar_status).to_contain_text("Synthetic repeat")
        page.get_by_role("button", name="Replay", exact=True).click()
        expect(page.get_by_role("button", name="Pause", exact=True)).to_be_visible()
        page.unroute("**/api/translate/text-to-sign")

        fallback = page.context.new_page()
        fallback.add_init_script("""(() => {
          const getContext = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function(type, ...args) {
            return type === "webgl2" ? null : getContext.call(this, type, ...args);
          };
        })();""")
        fallback.goto(origin + "/app/text-to-sign")
        assert fallback.evaluate("document.createElement('canvas').getContext('webgl2') === null")
        fallback.locator("textarea").fill("Keep this text")
        fallback.locator("form button.btn-primary").click()
        fallback.get_by_role("button", name="Load 3D avatar").click()
        expect(fallback.get_by_text("The avatar or animation could not load.", exact=False)).to_be_visible()
        expect(fallback.locator("textarea")).to_have_value("Keep this text")
        expect(fallback.locator("canvas")).to_have_count(0)
        fallback.close()

        page.goto(origin + "/app/voice-to-sign")
        page.locator("#vts-transcript").fill("Editable fixture")
        page.get_by_role("button", name="Translate to PSL", exact=True).click()
        expect(page.get_by_text("Unsupported: 2", exact=True)).to_be_visible()
        page.goto(origin + "/app/settings")
        page.get_by_role("button", name="اردو", exact=True).first.click()
        expect(page.locator("html")).to_have_attribute("dir", "rtl")
        page.reload()
        expect(page.locator("html")).to_have_attribute("dir", "rtl")
        page.goto(origin + "/app/history")
        expect(page.locator("aside.sidebar").get_by_role("navigation")).to_have_count(0)
        menu = page.locator(".menu-btn")
        menu.focus()
        page.keyboard.press("Enter")
        expect(menu).to_have_attribute("aria-expanded", "true")
        drawer = page.get_by_role("dialog")
        expect(drawer).to_be_visible()
        assert drawer.bounding_box()["x"] > 0
        names = cdp.send("Accessibility.getFullAXTree")["nodes"]
        assert any(node.get("role", {}).get("value") == "dialog" and node.get("name", {}).get("value")
                   for node in names if not node["ignored"])
        expect(drawer.get_by_role("button").first).to_be_focused()
        page.keyboard.press("Shift+Tab")
        expect(drawer.get_by_role("button").last).to_be_focused()
        page.keyboard.press("Escape")
        expect(menu).to_be_focused()
        expect(menu).to_have_attribute("aria-expanded", "false")
        page.route("**/api/history", lambda route: route.fulfill(
            status=503, json={"detail": "Database operation unavailable."}))
        page.reload()
        expect(page.get_by_role("alert")).to_contain_text("ڈیٹا بیس عارضی طور پر دستیاب نہیں۔")
        page.unroute("**/api/history")
        menu.focus()
        page.keyboard.press("Enter")
        expect(drawer).to_be_visible()
        page.set_viewport_size({"width": 1280, "height": 900})
        expect(drawer).to_have_count(0)
        page.reload()
        expect(page.locator("html")).to_have_attribute("dir", "rtl")
        expect(page.locator("aside.sidebar").get_by_role("navigation")).to_be_visible()
        assert page.evaluate("innerWidth === document.documentElement.scrollWidth")
        page.goto(origin + "/app/recognition")
        page.evaluate("""() => { navigator.mediaDevices.getUserMedia = async () => {
          throw new DOMException("Permission denied", "NotAllowedError");
        }; }""")
        page.get_by_role("button", name="کیمرہ شروع کریں", exact=True).click()
        expect(page.locator(".video-frame").get_by_role("alert")).to_contain_text("اجازت نہیں ملی۔")
        for path in ("/app/profile", "/app/feedback", "/app/vocabulary", "/app/voice-to-sign"):
            page.goto(origin + path)
            expect(page.locator("h1")).to_be_visible()
        guest = browser.new_page(viewport={"width": 390, "height": 844})
        guest.goto(origin + "/login")
        guest.get_by_role("button", name="اردو", exact=True).click()
        expect(guest.locator("html")).to_have_attribute("lang", "ur")
        guest.locator("input[type=email]").fill(email)
        guest.locator("input[autocomplete=current-password]").fill("Incorrect password")
        guest.locator("form button.btn-primary").focus()
        guest.keyboard.press("Enter")
        expect(guest.get_by_role("alert")).to_contain_text("ای میل یا پاس ورڈ")
        assert not errors, errors
        print(f"PASS: account, dialog focus and inertness, reduced motion, repeated avatar clips, avatar fallbacks, Urdu errors, keyboard menu, and 390/1280 px RTL")
        print(f"Desktop software WebGL: {fps} FPS rAF sample, {memory / 1024**2:.1f} MiB page JS heap, {transfer}")
        browser.close()


def run_ui():
    expect.set_options(timeout=12000)
    origin = os.getenv("SSP_BROWSER_ORIGIN", "http://localhost:5173")
    account = {"id": "test-user", "name": "Browser Fixture", "email": "browser@example.org",
               "profile": "hearing", "hasPassword": True, "role": "admin"}
    settings = {"uiLanguage": "en", "outputLanguage": "en", "fontScale": 1}
    session = {"user": account, "csrfToken": "fixture"}
    responses = {
        "/api/auth/google/status": {"available": True, "origin": origin},
        "/api/health": {"models": {}},
        "/api/recognition/dev": {"enabled": False},
        "/api/history": {"items": [], "cursor": None},
        "/api/vocabulary": {"release": "fixture", "entries": [
            {"id": "water", "label": "WATER", "type": "static", "category": "Example", "en": "Water", "ur": "پانی", "hasAnimation": True},
        ]},
        "/api/admin/overview": {"users": {"total": 1, "active": 1, "suspended": 0, "admins": 1},
                                "health": {"api": "ok", "database": "ok"},
                                "modules": {"recoveryEmail": "configured"}},
        "/api/admin/users": {"items": [account], "total": 1},
        "/api/admin/audit": {"items": [], "total": 0},
        "/api/admin/users/test-user/revoke-sessions": {},
        "/api/avatar/m6-review/translate": {"items": [{"kind": "unsupported", "text": "fixture"}]},
    }
    unexpected = []
    failures = []
    writes = []
    pending = []
    signed_in = False
    translation_error = False
    device_id = "2" * 32
    devices = [{"id": "1" * 32, "browser": "Chrome", "current": True, "lastSeen": "2026-12-25T12:00:00Z"},
               {"id": device_id, "browser": "Firefox", "current": False, "lastSeen": "2026-12-25T11:00:00Z"}]

    def api(route):
        nonlocal signed_in
        path = urlsplit(route.request.url).path
        if path == "/api/auth/me":
            route.fulfill(json=session if signed_in else {"user": None})
        elif path == "/api/auth/login":
            route.fulfill(json=session)
        elif path == "/api/auth/sessions":
            route.fulfill(json={"devices": devices, "hasMore": False, "loginHistory": [
                {"method": "password", "signedInAt": "2026-12-25T12:00:00Z", "browser": "Chrome"},
            ]})
        elif path == "/api/auth/sessions/" + device_id and route.request.method == "DELETE":
            assert route.request.headers.get("x-csrf-token") == "fixture"
            devices.pop()
            route.fulfill(status=204)
        elif path == "/api/auth/logout-all" and route.request.method == "POST":
            assert route.request.headers.get("x-csrf-token") == "fixture"
            signed_in = False
            route.fulfill(status=204)
        elif path == "/api/admin/users/lifecycle-target/activation" and route.request.method == "PATCH":
            data = route.request.post_data_json
            assert data["confirm"] is True and data["deactivated"] is True
            responses["/api/admin/users"]["items"][-1]["deactivated"] = True
            route.fulfill(json={"ok": True})
        elif path == "/api/admin/users/lifecycle-target" and route.request.method == "DELETE":
            data = route.request.post_data_json
            assert data["confirm"] is True and data["confirmEmail"] == "lifecycle@example.org"
            responses["/api/admin/users"]["items"].pop()
            responses["/api/admin/users"]["total"] -= 1
            route.fulfill(json={"ok": True})
        elif path == "/api/users/me/settings":
            if route.request.method == "PATCH":
                settings.update(route.request.post_data_json)
            route.fulfill(json={"settings": settings, "consents": {}})
        elif path == "/api/translate/text-to-sign":
            if translation_error:
                route.fulfill(status=503, json={"detail": "Database operation unavailable."})
            else:
                route.fulfill(json={"items": [{"kind": "unsupported", "text": "fixture"}]})
        elif path in responses:
            if route.request.method == "POST":
                writes.append((path, bool(route.request.post_data_json.get("confirm"))))
            route.fulfill(json=responses[path])
        else:
            unexpected.append((route.request.method, path))
            route.fulfill(status=404, json={"detail": "Unexpected fixture request"})

    def fits(page):
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), page.url

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", args=[
            "--enable-webgl", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
        ])
        page = browser.new_page(viewport={"width": 320, "height": 800}, reduced_motion="reduce")
        page.route("**/api/**", api)
        page.on("pageerror", lambda error: failures.append(str(error)))
        page.on("console", lambda message: failures.append(message.text)
                if message.type == "error" and not (translation_error and "503" in message.text) else None)
        page.on("response", lambda res: failures.append(f"{res.status} {urlsplit(res.url).path}")
                if res.status >= 400 and not (res.status == 503 and translation_error) else None)
        page.goto(origin + "/")
        skip_link = page.get_by_role("link", name="Skip to content")
        skip_link.wait_for(state="attached")
        page.keyboard.press("Tab")
        expect(skip_link).to_be_focused()
        page.keyboard.press("Enter")
        expect(page.get_by_role("main")).to_be_focused()
        fits(page)
        page.goto(origin + "/login")
        expect(page.get_by_role("heading", level=1)).to_be_visible()
        expect(page.locator(".google-signin")).to_be_visible()
        page.get_by_role("button", name="اردو", exact=True).click()
        expect(page.locator("html")).to_have_attribute("dir", "rtl")
        password = page.locator("input[autocomplete=current-password]")
        toggle = page.locator(".input-group button")
        password.fill("Synthetic passphrase 42")
        toggle.focus()
        page.keyboard.press("Space")
        expect(password).to_have_attribute("type", "text")
        assert toggle.bounding_box()["x"] > password.bounding_box()["x"]
        fits(page)
        page.get_by_role("button", name="English", exact=True).click()
        page.locator("input[type=email]").fill(account["email"])
        signed_in = True
        page.locator("form .btn-primary").click()
        page.wait_for_url("**/app")
        menu = page.locator(".menu-btn")
        menu.focus()
        page.keyboard.press("Enter")
        drawer = page.get_by_role("dialog")
        drawer.get_by_role("link", name="Text to Sign").focus()
        page.keyboard.press("Enter")
        expect(drawer).to_have_count(0)
        expect(page.get_by_role("main")).to_be_focused()
        text = page.locator("#tts-input")
        page.get_by_role("button", name="Water", exact=True).click()
        expect(text).to_have_value("Water")
        text.fill("Fixture text")
        translate = page.get_by_role("button", name="Translate to PSL", exact=True)
        page.route("**/api/translate/text-to-sign", lambda route: pending.append(route))
        translate.click()
        expect(page.get_by_role("status").filter(has_text="Translating")).to_be_visible()
        expect(translate).to_be_disabled()
        pending.pop().fulfill(json={"items": [{"kind": "unsupported", "text": "fixture"}]})
        page.unroute("**/api/translate/text-to-sign")
        expect(page.get_by_role("status").filter(has_text="Translated")).to_be_visible()
        page.get_by_role("button", name="Load 3D avatar").click()
        expect(page.locator("canvas")).to_be_visible(timeout=20000)
        page.get_by_role("button", name="Run rig test").click()
        page.get_by_role("button", name="Play", exact=True).click()
        expect(page.get_by_role("button", name="Pause", exact=True)).to_be_visible()
        fits(page)
        text.fill("Edited fixture")
        expect(page.get_by_role("status").filter(has_text="Ready")).to_be_visible()
        expect(page.get_by_text("Unsupported: 1", exact=True)).to_have_count(0)
        translation_error = True
        translate.click()
        expect(page.get_by_role("alert")).to_contain_text("Database operation unavailable")
        expect(text).to_have_value("Edited fixture")
        translation_error = False

        page.goto(origin + "/app/voice-to-sign")
        page.locator("#vts-transcript").fill("Typed transcript")
        page.get_by_role("button", name="Translate to PSL", exact=True).click()
        expect(page.get_by_role("status").filter(has_text="Translated")).to_be_visible()
        page.goto(origin + "/app/admin/accounts")
        users = page.get_by_role("region", name="Users")
        action = users.get_by_role("button", name="Revoke sessions")
        expect(action).to_be_visible()
        assert users.evaluate("(node) => node.scrollWidth <= node.clientWidth")
        action.focus()
        page.keyboard.press("Enter")
        dialog = page.get_by_role("dialog")
        expect(dialog.locator("input")).to_be_focused()
        page.keyboard.press("Escape")
        expect(users.get_by_role("button", name="Revoke sessions")).to_be_focused()
        assert not writes
        page.goto(origin + "/app/m6-review")
        page.locator("#m6-clips").set_input_files({"name": "bad.json", "mimeType": "application/json", "buffer": b"{}"})
        expect(page.get_by_role("alert")).to_contain_text("bad.json")
        page.get_by_role("button", name="Map prototype text").click()
        expect(page.get_by_role("status").filter(has_text="Prototype mapping ready.")).to_be_visible()
        page.goto(origin + "/app/settings")
        page.get_by_role("button", name="اردو", exact=True).first.click()
        expect(page.locator("html")).to_have_attribute("dir", "rtl")
        for width in (320, 390, 768, 1440):
            page.set_viewport_size({"width": width, "height": 800})
            for path in ("", "/recognition", "/text-to-sign", "/voice-to-sign", "/video-call",
                         "/history", "/vocabulary", "/profile", "/settings", "/feedback", "/admin/accounts"):
                page.goto(origin + "/app" + path)
                expect(page.get_by_role("heading", level=1), f"{width}px {page.url}").to_be_visible()
                fits(page)
        expect(menu).to_be_hidden()
        expect(page.get_by_text("صارفین تلاش کریں", exact=True)).to_be_visible()
        page.set_viewport_size({"width": 320, "height": 800})
        page.goto(origin + "/app/vocabulary")
        vocabulary = page.locator(".table-wrap")
        vocabulary.focus()
        expect(vocabulary).to_be_focused()
        assert vocabulary.evaluate("(node) => node.scrollWidth <= node.clientWidth")
        expect(vocabulary.get_by_role("cell", name="WATER", exact=True)).to_be_visible()
        fits(page)
        settings["fontScale"] = 1.25
        page.goto(origin + "/app/settings")
        expect(page.locator("html")).to_have_css("font-size", "20px")
        fits(page)
        responses["/api/admin/users"]["items"].append({"id": "lifecycle-target", "name": "Lifecycle Fixture",
            "email": "lifecycle@example.org", "role": "user", "hasPassword": True, "deactivated": False})
        responses["/api/admin/users"]["total"] += 1
        page.goto(origin + "/app/admin/accounts")
        target = page.get_by_role("row").filter(has_text="Lifecycle Fixture")
        target.get_by_role("button", name="غیر فعال کریں", exact=True).click()
        dialog = page.get_by_role("dialog")
        dialog.get_by_label("منتظم کا موجودہ پاس ورڈ").fill("Synthetic administrator password")
        dialog.get_by_role("button", name="تصدیق کریں", exact=True).click()
        target.get_by_role("button", name="مستقل طور پر حذف کریں", exact=True).click()
        dialog.get_by_label("منتظم کا موجودہ پاس ورڈ").fill("Synthetic administrator password")
        final_confirm = dialog.get_by_role("button", name="تصدیق کریں", exact=True)
        expect(final_confirm).to_be_disabled()
        dialog.get_by_label("تصدیق کے لیے اکاؤنٹ کا ای میل درج کریں").fill("lifecycle@example.org")
        final_confirm.click()
        expect(target).to_have_count(0)
        fits(page)
        account["role"] = "user"
        page.goto(origin + "/app/admin/accounts")
        expect(page).to_have_url(origin + "/unauthorized")
        literal_text = '<b data-history-fixture="text">اردو & English</b>'
        responses["/api/history"]["items"] = [{"id": "legacy:fixture", "type": "voiceToSign", "language": "ur",
                                                 "input": literal_text, "createdAt": "2026-12-25T12:00:00Z"}]
        page.goto(origin + "/app/history")
        expect(page.get_by_text(literal_text, exact=True)).to_be_visible()
        expect(page.locator("[data-history-fixture]")).to_have_count(0)
        page.goto(origin + "/app/profile")
        page.get_by_text("سائن اِن کی سرگرمی", exact=True).click()
        expect(page.get_by_role("heading", name="فعال ڈیوائسز")).to_be_visible()
        expect(page.get_by_text("یہ ڈیوائس", exact=True)).to_be_visible()
        expect(page.get_by_role("heading", name="حالیہ سائن اِن")).to_be_visible()
        page.get_by_role("button", name="اس ڈیوائس سے سائن آؤٹ کریں", exact=True).click()
        dialog = page.get_by_role("dialog")
        expect(dialog.get_by_role("button", name="منسوخ", exact=True)).to_be_focused()
        dialog.get_by_role("button", name="اس ڈیوائس سے سائن آؤٹ کریں", exact=True).click()
        expect(page.get_by_text("Firefox", exact=True)).to_have_count(0)
        fits(page)
        page.get_by_role("button", name="تمام ڈیوائسز سے سائن آؤٹ کریں", exact=True).click()
        dialog.get_by_role("button", name="تمام ڈیوائسز سے سائن آؤٹ کریں", exact=True).click()
        expect(page).to_have_url(origin + "/login")
        assert not unexpected, unexpected
        assert not failures, failures
        browser.close()
    print("PASS: keyboard and RTL navigation, reflow, translation and playback, M6, admin guards and session controls")


def run_auth_ui():
    origin = os.getenv("SSP_BROWSER_ORIGIN", "http://localhost:5173")
    password = "a synthetic browser passphrase"
    token = "v" * 43
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome")
        page = browser.new_page(viewport={"width": 390, "height": 800})
        page.route("**/api/auth/me", lambda route: route.fulfill(status=401, json={}))
        page.route("**/api/auth/google/status", lambda route: route.fulfill(json={"available": False}))
        page.route("**/api/auth/register", lambda route: route.fulfill(status=201, json={"ok": True}))
        page.route("**/api/auth/verify-email", lambda route: route.fulfill(json={"ok": True}))
        page.goto(origin + "/register")
        page.get_by_label("Full name").fill("Browser Smoke")
        page.locator("input[type=email]").fill("browser@example.org")
        page.locator("input[autocomplete=new-password]").nth(0).fill(password)
        page.locator("input[autocomplete=new-password]").nth(1).fill(password)
        page.locator("input[value=hearing]").check()
        page.locator("form button.btn-primary").click()
        expect(page).to_have_url(origin + "/login")
        expect(page.get_by_text("If registration is available for this address", exact=False)).to_be_visible()
        page.goto(origin + "/verify-email#" + token)
        expect(page).to_have_url(origin + "/verify-email")
        expect(page.get_by_role("heading", name="Verify your email")).to_be_visible()
        page.get_by_role("button", name="اردو", exact=True).click()
        expect(page.locator("html")).to_have_attribute("dir", "rtl")
        expect(page.get_by_role("heading", name="اپنی ای میل کی تصدیق کریں")).to_be_visible()
        page.locator("input[autocomplete=current-password]").fill(password)
        with page.expect_request("**/api/auth/verify-email") as verification:
            page.get_by_role("button", name="ای میل کی تصدیق کریں", exact=True).click()
        assert verification.value.post_data_json == {"token": token, "password": password}
        expect(page.get_by_text("ای میل کی تصدیق ہو گئی ہے۔ سائن اِن کریں۔", exact=True)).to_be_visible()
        browser.close()
    print("PASS: registration handoff, verification fragment cleanup, password proof and Urdu RTL")


def run_mfa_ui():
    origin = os.getenv("SSP_BROWSER_ORIGIN", "http://localhost:5173")
    user = {"id": "fixture", "name": "MFA fixture", "email": "mfa@example.org", "role": "admin",
            "profile": "hearing", "hasPassword": True, "mfaRequired": True, "mfaEnabled": False}
    code = "1" * 32
    setup = {"enrollmentId": "fixture", "setupKey": "A" * 32, "qrSvg": b64encode(
        b'<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"/>').decode()}

    def api(route):
        path = urlsplit(route.request.url).path
        if path == "/api/auth/me":
            route.fulfill(json={"user": user, "csrfToken": "fixture"})
        elif path == "/api/auth/mfa/enroll":
            assert route.request.headers["x-csrf-token"] == "fixture"
            assert route.request.post_data_json == {"grant": "B" * 43}
            route.fulfill(json=setup)
        elif path == "/api/auth/mfa/confirm":
            assert route.request.post_data_json == {"enrollmentId": "fixture", "code": "123456"}
            user.update(mfaRequired=False, mfaEnabled=True)
            route.fulfill(json={"user": user, "csrfToken": "confirmed", "recoveryCodes": [code]})
        elif path == "/api/auth/mfa/verify":
            assert route.request.post_data_json == {"code": code}
            user["mfaRequired"] = False
            route.fulfill(json={"user": user, "csrfToken": "verified"})
        elif path == "/api/users/me/settings":
            assert not user["mfaRequired"]
            route.fulfill(json={"settings": {}, "consents": {}})
        else:
            route.fulfill(json={"items": [], "models": {}})

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome")
        page = browser.new_page(viewport={"width": 320, "height": 800})
        page.route("**/api/**", api)
        page.goto(origin + "/app/admin/accounts")
        expect(page).to_have_url(origin + "/app/mfa")
        expect(page.get_by_role("heading", name="Two-factor authentication")).to_be_visible()
        page.get_by_label("Administrator enrollment grant", exact=True).fill("B" * 43)
        page.get_by_role("button", name="Start setup").click()
        expect(page.get_by_role("heading", name="Set up your authenticator app")).to_be_focused()
        expect(page.get_by_role("img", name="Authenticator setup QR code")).to_be_visible()
        page.get_by_role("button", name="اردو", exact=True).click()
        expect(page.locator("html")).to_have_attribute("dir", "rtl")
        page.get_by_label("توثیقی ایپ کا کوڈ", exact=True).fill("123456")
        page.get_by_role("button", name="سیٹ اپ کی تصدیق کریں").click()
        expect(page.get_by_role("heading", name="اپنے بازیابی کوڈ محفوظ کریں")).to_be_focused()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.get_by_role("button", name="میں نے بازیابی کوڈ محفوظ کر لیے ہیں").click()
        expect(page).to_have_url(origin + "/app")
        user["mfaRequired"] = True
        page.goto(origin + "/app")
        expect(page).to_have_url(origin + "/app/mfa")
        page.get_by_role("button", name="بازیابی کوڈ استعمال کریں", exact=True).click()
        page.get_by_label("بازیابی کوڈ", exact=True).fill(code)
        page.get_by_role("button", name="تصدیق کریں اور سائن اِن کریں").click()
        expect(page).to_have_url(origin + "/app")
        browser.close()
    print("PASS: administrator MFA gate, QR and manual key setup, recovery code focus, narrow Urdu RTL and recovery sign-in")


if __name__ == "__main__":
    if "--auth-ui" in sys.argv:
        run_auth_ui()
    elif "--ui" in sys.argv:
        run_ui()
    elif "--mfa-ui" in sys.argv:
        run_mfa_ui()
    else:
        run()

