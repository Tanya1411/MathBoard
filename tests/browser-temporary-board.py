"""A temporary board warns before its four hours end and then says what has happened. The real Worker runs in memory."""
import json
import os
import subprocess
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
from room_api import request_json

ROOT = Path(__file__).resolve().parents[1]
API = "https://rooms.fixture.invalid"
SHOTS = os.environ.get("MB_SHOTS")
HOUR = 3600000


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    # Cloudflare serves board.html at /board.
    def translate_path(self, path):
        return super().translate_path("/board.html" if path.split("?")[0] == "/board" else path)


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(ROOT / "public")))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}"
api = subprocess.Popen(["node", str(ROOT / "tests/room-browser-api.mjs")], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8")


def exchange(data):
    api.stdin.write(json.dumps(data) + "\n")
    api.stdin.flush()
    return json.loads(api.stdout.readline())


def route(r):
    url = r.request.url
    if url.endswith("/rooms-config.js"):
        return r.fulfill(content_type="application/javascript", body="window.MB_ROOMS_CONFIG={endpoint:" + json.dumps(API) + "};")
    if url.startswith(API + "/api/rooms"):
        headers = {"Access-Control-Allow-Origin": base, "Access-Control-Allow-Methods": "POST,OPTIONS", "Access-Control-Allow-Headers": "content-type", "Content-Type": "application/json"}
        if r.request.method == "OPTIONS":
            return r.fulfill(status=204, headers=headers, body="")
        result = exchange(request_json(r.request))
        return r.fulfill(status=result["status"], headers=headers, body=json.dumps(result["body"]))
    return r.continue_() if url.startswith(base) else r.abort()


def shot(page, name):
    if SHOTS:
        page.wait_for_timeout(300)
        page.screenshot(path=f"{SHOTS}/{name}.png")


READY = "document.documentElement.dataset.mbStartup==='ready'&&window.mb142&&window.mbStudents&&window.mbLasting"
SAVED = "document.querySelector('#mb311-sync-badge')?.textContent.includes('Збережено')"


BOX = "#mb-room-stopped"
LINES = "JSON.parse(mb311RoomBoard.read()).pages[0].length"


def ready(page):
    page.wait_for_function(READY, timeout=20000)


def later(page, ms):
    """Both clocks move on: the one of the server and the one of the page."""
    global passed
    passed += ms
    exchange({"action": "fixture-clock", "ms": passed})
    page.clock.fast_forward(ms)


passed = 0
try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        errors = []
        ctx = browser.new_context(viewport={"width": 1366, "height": 768}, service_workers="block", locale="uk-UA", device_scale_factor=2 if SHOTS else 1)
        ctx.set_default_timeout(12000)
        ctx.route("**/*", route)
        ctx.on("weberror", lambda e: errors.append(str(e.error)))
        page = ctx.new_page()
        page.clock.install()
        page.goto(base + "/board.html", wait_until="domcontentloaded")
        page.evaluate("api=>sessionStorage.setItem('mb-teacher-session-v1',JSON.stringify({endpoint:api,teacherToken:'fixture',expires:Date.now()+8*3600000}))", API)
        page.reload(wait_until="domcontentloaded")
        ready(page)
        page.evaluate("mb19.selectTool('line')")
        box = page.locator("#c").bounding_box()
        page.mouse.move(box["x"] + 400, box["y"] + 300)
        page.mouse.down()
        page.mouse.move(box["x"] + 500, box["y"] + 330, steps=5)
        page.mouse.up()
        page.evaluate("document.getElementById('mb138-room-button').click()")
        page.get_by_role("button", name="Створити заняття").click()
        page.locator("[data-create-for]").select_option("once")
        page.locator("#mb310-rooms").get_by_role("button", name="Створити з поточною дошкою").click()
        page.wait_for_url("**mbOnlineRoom=**")
        ready(page)
        page.wait_for_function(SAVED, timeout=20000)
        page.locator("#mb310-rooms [data-dismiss]").click()
        assert page.evaluate(LINES) == 1
        address = page.url

        later(page, 3 * HOUR)
        page.wait_for_timeout(1500)
        assert page.locator(BOX).count() == 0

        # Ten minutes before the end the teacher learns when the board goes, and the message can be put away.
        later(page, HOUR * 5 // 6)
        ending = page.locator(BOX + "[data-kind=ending]")
        ending.wait_for()
        assert "зникне о " in ending.inner_text() and ending.get_by_role("button", name="Зберегти мою копію у файл").is_visible()
        shot(page, "poperedzhennia")
        ending.get_by_role("button", name="Сховати").click()
        page.wait_for_timeout(4000)
        assert page.locator(BOX).count() == 0
        print("PASS a temporary board warns before it ends", flush=True)

        # Another tab with the same address has no key to the board, though the board is still there.
        other = ctx.new_page()
        other.goto(address, wait_until="domcontentloaded")
        ready(other)
        other.locator(BOX).wait_for()
        assert "від тимчасової дошки" in other.locator(BOX).inner_text(), other.locator(BOX).inner_text()
        other.close()

        # The end: the copy stays, says why it is only a copy, and is saved whole, also after a reload.
        later(page, HOUR // 4)
        lost = page.locator(BOX + "[data-kind=lost]")
        lost.wait_for(timeout=20000)
        for again in (False, True):
            if again:
                page.reload(wait_until="domcontentloaded")
                ready(page)
                lost.wait_for()
            assert "минув" in lost.inner_text() and "постійній дошці учня" in lost.inner_text(), lost.inner_text()
            assert not lost.get_by_role("button", name="Повернутися на дошку").is_visible()
            assert page.evaluate(LINES) == 1
        with page.expect_download() as saved:
            lost.get_by_role("button", name="Зберегти мою копію у файл").click()
        assert len(json.loads(Path(saved.value.path()).read_text(encoding="utf-8"))["pages"][0]) == 1
        shot(page, "chas-mynuv")
        lost.get_by_role("button", name="Сховати").click()
        page.wait_for_timeout(1500)
        assert page.locator(BOX).count() == 0 and "Від’єднано" in page.locator("#mb311-sync-badge").inner_text()
        assert not errors, errors
        print("PASS an ended temporary board explains itself and keeps the copy", flush=True)
        browser.close()
finally:
    api.kill()
    server.shutdown()
