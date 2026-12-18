"""Run against an isolated development stack with simulation enabled."""

import os
from pathlib import Path
from tempfile import gettempdir
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright


def run():
    origin = os.getenv("SSP_BROWSER_ORIGIN", "http://localhost:5173")
    email = f"smoke-{uuid4().hex[:10]}@example.org"
    password = "Smoke passphrase 12"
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

        page.goto(origin + "/register")
        page.get_by_label("Full name").fill("Browser Smoke")
        page.locator("input[type=email]").fill(email)
        page.locator("input[autocomplete=new-password]").nth(0).fill(password)
        page.locator("input[autocomplete=new-password]").nth(1).fill(password)
        page.locator("input[value=hearing]").check()
        page.locator("form button.btn-primary").click()
        page.wait_for_url("**/login", timeout=10000)
        page.locator("input[type=email]").fill(email)
        page.locator("input[autocomplete=current-password]").fill(password)
        page.locator("form button.btn-primary").click()
        page.wait_for_url("**/app", timeout=10000)
        page.reload()
        expect(page.locator("h1")).to_be_visible()

        page.goto(origin + "/app/settings")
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
        page.get_by_role("button", name="Translate", exact=True).click()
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


if __name__ == "__main__":
    run()

