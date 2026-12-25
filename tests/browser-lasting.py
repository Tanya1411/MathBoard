"""A lasting board for a pupil and for a group, across lessons, against the real Worker code in memory."""
import json
import os
import subprocess
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
API = "https://rooms.fixture.invalid"
SHOTS = os.environ.get("MB_SHOTS")
WEEK = 7 * 86400000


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
sent = []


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
        sent.append(r.request.post_data)
        result = exchange(r.request.post_data_json)
        return r.fulfill(status=result["status"], headers=headers, body=json.dumps(result["body"]))
    return r.continue_() if url.startswith(base) else r.abort()


def shot(page, name):
    if SHOTS:
        page.wait_for_timeout(300)
        page.screenshot(path=f"{SHOTS}/{name}.png")


READY = "document.documentElement.dataset.mbStartup==='ready'&&window.mb142&&window.mbStudents&&window.mbLasting"
SAVED = "document.querySelector('#mb311-sync-badge')?.textContent.includes('Збережено')"


def draw(page, y):
    page.evaluate("mb19.selectTool('line')")
    box = page.locator("#c").bounding_box()
    x = box["x"] + box["width"] * .35
    page.mouse.move(x, box["y"] + y)
    page.mouse.down()
    page.mouse.move(x + 90, box["y"] + y + 30, steps=5)
    page.mouse.up()


def objects(page, count):
    page.wait_for_function("n=>JSON.parse(mb311RoomBoard.read()).pages[0].length===n", arg=count, timeout=15000)
    page.wait_for_function(SAVED, timeout=15000)


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        errors = []

        def context(width, height):
            ctx = browser.new_context(viewport={"width": width, "height": height}, has_touch=width < 500, is_mobile=width < 500, service_workers="block", locale="uk-UA", device_scale_factor=2 if SHOTS else 1)
            ctx.set_default_timeout(12000)
            ctx.route("**/*", route)
            ctx.on("weberror", lambda e: errors.append(str(e.error)))
            return ctx

        teacher = context(1366, 768)
        teacher.add_init_script("if(location.origin!=='null')sessionStorage.setItem('mb-teacher-session-v1',JSON.stringify({endpoint:" + json.dumps(API) + ",teacherToken:'fixture',expires:Date.now()+3600000}))")

        def personal():
            page = teacher.new_page()
            page.goto(base + "/board.html", wait_until="domcontentloaded")
            page.wait_for_function(READY, timeout=20000)
            page.wait_for_timeout(1000)
            page.click("#mb-students-open")
            return page

        def start(page, name):
            page.get_by_role("button", name="Почати урок: " + name).click()
            page.wait_for_url("**mbOnlineRoom=**")
            page.wait_for_function(READY, timeout=20000)
            page.wait_for_function(SAVED, timeout=20000)
            page.wait_for_timeout(800)

        board = personal()
        people = board.locator("#mb-students")
        for name, price in (("Андрій", "500"), ("Група 8-А", "1200")):
            people.get_by_label("Ім’я учня або назва групи").fill(name)
            people.get_by_label("Ціна заняття, ₴").fill(price)
            board.keyboard.press("Enter")
        links = {}
        for name in ("Андрій", "Група 8-А"):
            people.locator(".st-person", has_text=name).click()
            people.get_by_role("button", name="Посилання на дошку").click()
            field = people.get_by_label("Постійне посилання: " + name)
            field.wait_for()
            links[name] = field.input_value()
        assert links["Андрій"] != links["Група 8-А"] and "/#" in links["Андрій"]
        shot(board, "people")
        people.get_by_role("button", name="Розклад").click()
        people.get_by_role("button", name="+ Заняття", exact=True).first.click()
        people.get_by_role("button", name="Група 8-А").click()
        people.get_by_role("button", name="Зберегти", exact=True).click()
        shot(board, "schedule")
        start(board, "Група 8-А")
        assert "Група 8-А" in board.locator("#mb311-sync-badge").text_content()
        draw(board, 130)
        objects(board, 1)

        # Two pupils of the group open one link and write without asking for anything.
        pupils = []
        for width, height in ((1024, 768), (390, 844)):
            page = context(width, height).new_page()
            page.goto(links["Група 8-А"], wait_until="domcontentloaded")
            page.wait_for_url("**#mbdoshka=*")
            page.wait_for_function(READY, timeout=20000)
            objects(page, 1)
            page.wait_for_timeout(800)
            pupils.append(page)
        draw(pupils[0], 220)
        objects(board, 2)
        objects(pupils[1], 2)
        assert not pupils[0].locator("#mb-room-participant [data-ask-write]").is_visible()
        shot(pupils[1], "pupil-phone")
        pupils[0].locator("[data-my-name]").click()
        pupils[0].fill("[data-alias]", "Оля К.")
        pupils[0].click("[data-save-alias]")
        pupils[0].wait_for_function("localStorage.getItem('mb-lasting-alias-v1')==='Оля К.'")
        pupils[0].locator("#mb310-rooms [data-dismiss]").click()

        # The room window shows the same link and offers no way to erase the board.
        board.locator("#mb311-sync-badge").click()
        board.wait_for_function("document.querySelector('#mb310-rooms [data-link]').value")
        assert board.locator("#mb310-rooms [data-link]").input_value() == links["Група 8-А"]
        assert not board.locator("#mb310-rooms [data-close]").is_visible()
        assert "Постійне посилання" in board.locator("[data-room-invite-status]").inner_text()
        shot(board, "room")
        address = pupils[0].url
        board.close()

        # A sleeping pupil's tab comes back by itself, and unsent work is not lost.
        exchange({"action": "fixture-clock", "ms": 3600000})
        draw(pupils[1], 330)
        objects(pupils[1], 3)
        pupils[1].close()

        # A week later the same browser and the same address open the same board, without a conflict.
        exchange({"action": "fixture-clock", "ms": WEEK})
        ctx = pupils[0].context
        pupils[0].close()
        for url in (address, links["Група 8-А"]):
            page = ctx.new_page()
            page.goto(url, wait_until="domcontentloaded")
            page.wait_for_url("**#mbdoshka=*")
            objects(page, 3)
            page.wait_for_function("document.querySelector('[data-my-name]')?.textContent.includes('Оля К.')")
            page.close()

        board = personal()
        start(board, "Група 8-А")
        objects(board, 3)
        # Another entry has its own, empty board.
        board.close()
        board = personal()
        board.locator("#mb-students").get_by_role("button", name="Учні та оплати").click()
        start(board, "Андрій")
        assert board.evaluate("JSON.parse(mb311RoomBoard.read()).pages[0].length") == 0
        board.close()

        # Deleting an entry ends its link; the pupil gets a clear message.
        board = personal()
        people = board.locator("#mb-students")
        people.get_by_role("button", name="Учні та оплати").click()
        people.locator(".st-person", has_text="Група 8-А").click()
        people.get_by_role("button", name="Видалити: Група 8-А").click()
        dialog = board.locator("#mb-action-dialog")
        assert "постійною дошкою" in dialog.inner_text()
        dialog.get_by_role("button", name="Підтвердити").click()
        board.wait_for_function("document.querySelectorAll('.st-person').length===1")
        page = ctx.new_page()
        page.goto(address, wait_until="domcontentloaded")
        page.get_by_text("Це посилання вже не діє.").wait_for()

        assert not [s for s in sent if "Андрій" in s or "Група" in s], "names from the private list reached the server"
        assert not errors, errors
        browser.close()
    print("Lasting boards for a pupil and a group work across lessons.")
finally:
    api.kill()
    server.shutdown()
