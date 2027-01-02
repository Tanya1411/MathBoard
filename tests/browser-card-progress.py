"""The teacher sees which formulas a pupil knows: a personal link, two devices and the lasting board. The real Worker code runs in memory."""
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


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(ROOT / "public")))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}"
api = subprocess.Popen(["node", str(ROOT / "tests/room-browser-api.mjs")], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8")
sent, errors, offline = [], [], set()


def exchange(data):
    api.stdin.write(json.dumps(data) + "\n")
    api.stdin.flush()
    return json.loads(api.stdout.readline())


def call(**data):
    result = exchange(data)
    assert result["status"] < 300, (data["action"], result)
    return result["body"]


def route(r):
    url = r.request.url
    if url.endswith("/rooms-config.js"):
        return r.fulfill(content_type="application/javascript", body="window.MB_ROOMS_CONFIG={endpoint:" + json.dumps(API) + "};")
    if url.startswith(API + "/api/rooms"):
        headers = {"Access-Control-Allow-Origin": base, "Access-Control-Allow-Methods": "POST,OPTIONS", "Access-Control-Allow-Headers": "content-type", "Content-Type": "application/json"}
        if r.request.method == "OPTIONS":
            return r.fulfill(status=204, headers=headers, body="")
        data = request_json(r.request)
        if data["action"] in offline:
            return r.abort()
        sent.append(data)
        result = exchange(data)
        return r.fulfill(status=result["status"], headers=headers, body=json.dumps(result["body"]))
    return r.continue_() if url.startswith((base, "blob:")) else r.abort()


def context(browser, width, height, script=""):
    phone = width < 500
    ctx = browser.new_context(viewport={"width": width, "height": height}, has_touch=phone, is_mobile=phone, device_scale_factor=2 if SHOTS else 1, service_workers="block", locale="uk-UA", timezone_id="Europe/Kyiv", reduced_motion="reduce")
    ctx.set_default_timeout(12000)
    ctx.route("**/*", route)
    ctx.on("weberror", lambda e: errors.append(str(e.error)))
    if script:
        ctx.add_init_script("if(location.origin!=='null'){" + script + "}")
    return ctx


def shot(page, name):
    if SHOTS:
        page.wait_for_timeout(300)
        page.screenshot(path=f"{SHOTS}/{name}.png")


def turn(page, right):
    page.click(".mbfc-card")
    name = page.inner_text(".mbfc-name")
    page.click(".mbfc-yes" if right(name) else ".mbfc-no")
    return name


def syncs():
    return [d for d in sent if d["action"] == "cards-sync"]


SEEN = "text=Ваш поступ бачить учитель"
TEACHER = "sessionStorage.setItem('mb-teacher-session-v1',JSON.stringify({endpoint:" + json.dumps(API) + ",teacherToken:'fixture',expires:Date.now()+3600000}));"
PUPILS = {"format": "MathBoard-students", "version": 1, "lessons": [], "payments": [], "students": [{"id": "s1", "t": 1, "name": "Андрій", "price": 0, "note": ""}, {"id": "s2", "t": 1, "name": "Софія", "price": 0, "note": ""}, {"id": "g1", "t": 1, "name": "Група 8 клас", "price": 0, "note": "", "members": [{"sid": "s2", "from": "2026-01-01"}]}]}
LIST = "localStorage['mathboard-students-v1:local']??=" + json.dumps(json.dumps(PUPILS)) + ";"


def teacher(browser, width, height):
    page = context(browser, width, height, TEACHER + LIST).new_page()
    page.goto(base + "/board.html", wait_until="domcontentloaded")
    page.wait_for_function("document.documentElement.dataset.mbStartup==='ready'&&window.mb142&&window.mbStudents", timeout=20000)
    page.wait_for_timeout(1000)
    if width < 500:
        page.click("#mb1708-toolbar [data-menu]")
    page.click("#mb-students-open")
    page.click("#mb-students [data-st-tab=people]")
    return page, page.locator("#mb-students")


def see(box, name):
    box.locator(".st-person", has_text=name).click()
    box.get_by_text("Картки формул: що знає, а що плутає").click()


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()

        # The plain page stays as it was: no sign-in and not a word to the server.
        plain = context(browser, 360, 740).new_page()
        plain.goto(base + "/kartky.html#fractions")
        for _ in range(3):
            turn(plain, lambda name: True)
        plain.wait_for_timeout(3000)
        assert not sent and plain.locator(".mbfc-seen").count() == 0, sent

        # The teacher copies a personal link.
        page, box = teacher(browser, 1366, 768)
        page.context.grant_permissions(["clipboard-read", "clipboard-write"], origin=base)
        see(box, "Андрій")
        box.get_by_role("button", name="Скопіювати посилання на картки: Андрій").click()
        box.get_by_text("Скопійовано").wait_for()
        link = page.evaluate("navigator.clipboard.readText()")
        assert link.startswith(base + "/kartky.html#u=") and len(link.split("#u=")[1]) == 64, link

        # The pupil answers on a phone; earlier answers of this browser without the link are somebody else's.
        plain.goto("about:blank")
        plain.goto(link)
        plain.wait_for_selector(SEEN)
        assert "добре знаю 0 з 7" in plain.inner_text(".mbfc-count")
        plain.click("[data-topic=short-multiplication]")
        names = [turn(plain, lambda name: name != "Квадрат різниці") for _ in range(10)]
        assert names.count("Квадрат різниці") >= 3, names
        shot(plain, "telefon-uchnia")
        before = len(syncs())
        plain.wait_for_timeout(3500)
        assert 1 <= len(syncs()) - before <= 2, "answers are sent together, not one by one"

        # The teacher sees what is known and what is confused.
        box.get_by_role("button", name="Оновити поступ карток").click()
        topic = box.locator(".st-card-topic")
        topic.wait_for()
        assert topic.count() == 1, "topics that were not opened are left out"
        bad = topic.locator(".st-card-bad")
        assert bad.locator("li").count() == 1 and bad.locator("li").get_attribute("title") == "Квадрат різниці"
        assert "помилок " in bad.inner_text() and "зліва направо" in bad.inner_text(), bad.inner_text()
        assert topic.locator(".st-card-good li").count() >= 1
        box.locator("summary").first.evaluate("e => e.scrollIntoView()")
        shot(page, "postup-u-vchytelia")

        # The bot's message opens five cards of the day, also on a phone that has never seen them: mistakes first.
        day = plain.evaluate("Math.ceil(Date.now() / 60000)")
        fresh = context(browser, 360, 740).new_page()
        offline.add("cards-sync")
        fresh.goto(f"{link}&day={day}")
        fresh.get_by_text("Поступ збережено тут").wait_for()
        assert fresh.locator(".mbfc-card").count() == 0, "nothing is chosen before the progress is known"
        offline.clear()
        fresh.evaluate("dispatchEvent(new Event('online'))")
        fresh.wait_for_selector(".mbfc-card")
        total = int(fresh.inner_text(".mbfc-count").split(" з ")[1])
        assert 2 <= total <= 5 and fresh.inner_text(".mbfc-count").startswith("Картки на сьогодні: 1 з"), total
        assert not fresh.locator(".mbfc-topics").is_visible() and not fresh.locator(".mbfc-ways").is_visible()
        shot(fresh, "kartky-na-sohodni")
        asked = [turn(fresh, lambda name: False)] + [turn(fresh, lambda name: True) for _ in range(total - 1)]
        assert asked[0] == "Квадрат різниці" and len(set(asked)) == total, asked
        fresh.get_by_text("На сьогодні все").wait_for()
        assert fresh.locator(".mbfc-end li").count() == 1
        shot(fresh, "na-sohodni-vse")
        fresh.get_by_role("button", name="Вчити далі").click()
        assert "Картка 1 з 12" in fresh.inner_text(".mbfc-count") and fresh.locator(".mbfc-topics").is_visible()
        fresh.close()
        plain.reload()
        plain.wait_for_selector(SEEN)

        # The roots come to the teacher as well.
        plain.click("[data-topic=roots]")
        for _ in range(6):
            turn(plain, lambda name: not name.startswith("Корінь із квадрата"))
        plain.wait_for_timeout(3500)
        box.get_by_role("button", name="Оновити поступ карток").click()
        roots = box.locator(".st-card-topic[aria-label=Корені]")
        roots.wait_for()
        assert roots.locator(".st-card-bad li").get_attribute("title") == "Корінь із квадрата, a будь-яке"
        assert roots.locator(".st-card-bad .mbfc-root").count() == 1
        roots.evaluate("e => e.scrollIntoView({block: 'center'})")
        shot(page, "koreni-u-vchytelia")
        plain.click("[data-topic=short-multiplication]")

        # Without a connection nothing is lost: it goes later, also when the page has been closed meanwhile.
        offline.add("cards-sync")
        turn(plain, lambda name: True)
        plain.get_by_text("буде надіслано пізніше").wait_for()
        count = plain.inner_text(".mbfc-count").split("·")[1]
        plain.reload()
        offline.clear()
        plain.reload()
        plain.wait_for_selector(SEEN)
        assert count in plain.inner_text(".mbfc-count"), count

        # The same pupil on their lasting board, on a computer: the progress goes on.
        room = call(action="lasting-open", teacherToken="fixture", sid="s1")
        owner = {"room": room["room"], "token": room["token"]}
        kid = call(action="lasting-join", code=room["code"], name="Андрій")
        pending = next(m for m in call(action="status", **owner)["members"] if m["role"] == "pending")
        call(action="role-set", id=pending["id"], role="editor", **owner)
        session = {"room": kid["room"], "token": kid["token"], "role": "editor", "expires": kid["expires"], "endpoint": API, "permanent": True, "label": "Андрій"}
        board = context(browser, 1366, 768, "sessionStorage['mb310-room-session']??=" + json.dumps(json.dumps(session)) + ";").new_page()
        board.goto(f"{base}/board.html?mbWorkspace={room['room'][:32]}&mbOnlineRoom={room['room']}", wait_until="domcontentloaded")
        board.wait_for_function("window.mbPupil&&/Збережено|перегляд/.test(document.querySelector('#mb311-sync-badge')?.textContent)", timeout=20000)
        board.evaluate("mbFlashCards.open()")
        board.wait_for_selector(SEEN)
        assert count in board.inner_text("#mb-flash-cards .mbfc-count"), (count, board.inner_text("#mb-flash-cards .mbfc-count"))
        shot(board, "na-doshtsi-uchnia")
        board.click("[data-topic=powers]")
        turn(board, lambda name: False)
        board.keyboard.press("Escape")
        board.wait_for_timeout(800)
        assert "a^m · a^n" in syncs()[-1]["cards"], "closing the window sends the last answers at once"

        # Another device of the teacher, a phone: everything fits. A group has no link of its own.
        small, list_ = teacher(browser, 360, 740)
        see(list_, "Андрій")
        list_.locator(".st-card-topic").nth(1).wait_for()
        assert list_.locator(".st-cards").count() == 1, "the link and the board are one progress"
        list_.locator(".st-card-topic").first.scroll_into_view_if_needed()
        shot(small, "telefon-vchytelia")
        wide = small.evaluate("[...document.querySelectorAll('#mb-students [data-st-body],#mb-students .st-details,#mb-students .st-card-topic')].filter(e=>e.scrollWidth>e.clientWidth).map(e=>[e.className,e.scrollWidth,e.clientWidth])")
        assert not wide, wide
        list_.locator(".st-person", has_text="Андрій").click()
        see(list_, "Група 8 клас")
        list_.get_by_text("Учень ще не відповідав").wait_for()
        assert list_.get_by_role("button", name="Скопіювати посилання на картки").count() == 0

        # The teacher removes the progress: the old link says so and the cards still work.
        box.get_by_role("button", name="Видалити поступ карток: Андрій").click()
        page.click("#mb-action-dialog .mb-action-danger")
        box.get_by_text("Учень ще не відповідав").wait_for()
        plain.reload()
        plain.get_by_text("Це посилання вже не діє").wait_for()
        turn(plain, lambda name: True)
        assert not errors, errors
        browser.close()
    print("Card progress: personal link, two devices, lasting board, no connection and removal OK")
finally:
    api.kill()
    server.shutdown()
