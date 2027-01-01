"""A lasting board for a pupil and for a group, across lessons, against the real Worker code in memory."""
import json
import os
import subprocess
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
from room_api import request_json

ROOT = Path(__file__).resolve().parents[1]
API = "https://rooms.fixture.invalid"
SHOTS = os.environ.get("MB_SHOTS")
WEEK = 7 * 86400000
# A stand-in for Google's button. The account chosen in the browser is window.fixtureAccount.
GSI = """window.google={accounts:{oauth2:{initCodeClient(o){return {requestCode(){if(window.fixtureTeacher)o.callback({code:'fixture'})}}}},id:{
 initialize(o){window.fixtureGoogle=o},
 renderButton(host){const b=document.createElement('button');b.type='button';b.textContent='Увійти через Google';b.onclick=()=>window.fixtureGoogle.callback({credential:'fixture:'+window.fixtureAccount});host.append(b)}}}};"""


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
        if request_json(r.request)["action"] == "google-login":
            return r.fulfill(status=200, headers=headers, body=json.dumps({"teacherToken": "fixture", "expires": int(time.time() * 1000) + 3600000, "accessToken": "fixture", "expiresIn": 3600, "displayName": "Вчитель", "scopes": []}))
        sent.append(json.dumps(request_json(r.request), ensure_ascii=False))
        result = exchange(request_json(r.request))
        return r.fulfill(status=result["status"], headers=headers, body=json.dumps(result["body"]))
    if url == "https://accounts.google.com/gsi/client":
        return r.fulfill(content_type="application/javascript", body=GSI)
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


def allow(board, name, button="Дозволити писати"):
    """The teacher answers a request from the board."""
    if not board.locator("#mb310-rooms").is_visible():
        board.locator("#mb-room-access").click()
    row = board.locator("#mb310-rooms [data-members] li", has_text=name)
    row.get_by_role("button", name=button).click()


def sign_in(page, account):
    page.evaluate("a=>window.fixtureAccount=a", account)
    page.locator("#mb-lasting-entry").get_by_role("button", name="Увійти через Google").click()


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

        # The address opened in another tab, or after the browser was closed: a signed-in teacher is back on the board at once.
        again = teacher.new_page()
        again.goto(board.url, wait_until="domcontentloaded")
        again.wait_for_function(READY, timeout=20000)
        again.wait_for_function(SAVED, timeout=20000)
        objects(again, 1)
        again.close()
        # Without the sign-in the board says that it is cut off, so nobody teaches a lesson into nothing.
        alone = teacher.new_page()
        alone.add_init_script("sessionStorage.removeItem('mb-teacher-session-v1')")
        alone.goto(board.url, wait_until="domcontentloaded")
        alone.locator("#mb-room-stopped").get_by_role("button", name="Повернутися на дошку").wait_for()
        assert "бачите лише ви" in alone.locator("#mb-room-stopped").inner_text()
        shot(alone, "vidiednano")
        alone.close()
        # The browser may hold no note about the board. The teacher signs in right there: the same tab finds the board and goes back.
        lines = "JSON.parse(mb311RoomBoard.read()).pages[0].length"
        for drawn in (False, True):
            board.evaluate("localStorage.removeItem('mb-own-lasting-v1')")
            alone = teacher.new_page()
            alone.add_init_script("window.fixtureTeacher=true;if(location.origin!=='null'&&!sessionStorage.getItem('mb-signed-out')){sessionStorage.setItem('mb-signed-out','1');sessionStorage.removeItem('mb-teacher-session-v1')}else if(location.origin!=='null'&&!sessionStorage.getItem('mb310-room-session'))sessionStorage.removeItem('mb-teacher-session-v1')")
            alone.goto(board.url, wait_until="domcontentloaded")
            alone.wait_for_function(READY, timeout=20000)
            alone.locator("#mb-room-stopped").get_by_role("button", name="Повернутися на дошку").wait_for()
            for button in ("#mb-teacher-menu-login", "#mb-livekit-open", "#mb-students-open"):
                alone.locator(button).wait_for()
            assert "Увійти" in alone.locator("#mb-teacher-menu-login").inner_text()
            shot(alone, "vidiednano-uviity")
            if drawn:
                draw(alone, 320)
                alone.wait_for_function(lines + "===2")
            asked = []
            alone.on("dialog", lambda d: (asked.append(d.type), d.accept()))
            alone.locator("#mb-teacher-menu-login").click()
            alone.locator("#mb310-rooms [data-teacher-google] button").click()
            if drawn:
                # What was drawn meanwhile is still on the screen, and the shared board is as it was.
                alone.locator("#mb-room-stopped[data-kind=differs]").wait_for(timeout=20000)
                assert alone.evaluate(lines) == 2 and board.evaluate(lines) == 1
                alone.locator("#mb-room-stopped").get_by_role("button", name="Відкрити спільну дошку").click()
                alone.locator("#mb-action-dialog").get_by_role("button", name="Продовжити").click()
            alone.wait_for_function(SAVED, timeout=20000)
            assert alone.evaluate(lines) == 1 and "Група 8-А" in alone.locator("#mb311-sync-badge").text_content()
            assert alone.evaluate("JSON.parse(localStorage.getItem('mb-own-lasting-v1')).length") == 1
            assert not asked, asked
            alone.close()
        # Nothing but the copy itself tells whose tab it is: pupils never receive the answers of a stage.
        kept = board.evaluate("""room=>{
         const before={...localStorage},key='mathboard-v1:workspace:'+room,d=JSON.parse(before[key]);
         d.pages[0][0].teacherOnly='g-etap-1';localStorage.setItem(key,JSON.stringify(d));
         for(const k of Object.keys(before))if(/^(mathboard-students|mb-own-lasting)/.test(k))localStorage.removeItem(k);
         return before}""", board.url.split("mbWorkspace=")[1][:32])
        alone = teacher.new_page()
        alone.add_init_script("if(location.origin!=='null')sessionStorage.removeItem('mb-teacher-session-v1')")
        alone.goto(board.url, wait_until="domcontentloaded")
        alone.wait_for_function(READY, timeout=20000)
        alone.locator("#mb-teacher-menu-login").wait_for()
        alone.locator("#mb-room-stopped").get_by_role("button", name="Повернутися на дошку").wait_for()
        assert alone.evaluate(lines) == 1
        alone.close()
        board.evaluate("d=>{for(const k in d)localStorage.setItem(k,d[k])}", kept)
        # Two tabs with different copies in one browser: the first one waits until it is loaded again.
        board.reload(wait_until="domcontentloaded")
        board.wait_for_function(READY, timeout=20000)
        board.wait_for_function(SAVED, timeout=20000)

        # Two pupils of the group open one link: one signs in with Google, the other has no account.
        pupils = []
        for width, height in ((1024, 768), (390, 844)):
            page = context(width, height).new_page()
            page.goto(links["Група 8-А"], wait_until="domcontentloaded")
            page.wait_for_url("**#mbdoshka=*")
            page.wait_for_function(READY, timeout=20000)
            page.locator("#mb-lasting-entry").get_by_role("button", name="Увійти через Google").wait_for()
            pupils.append(page)
        shot(pupils[0], "sign-in")
        shot(pupils[1], "sign-in-phone")
        assert pupils[0].locator("#mb-lasting-entry").get_by_role("button", name="Закрити").count() == 0
        pupils[0].keyboard.press("Escape")
        assert pupils[0].locator("#mb-lasting-entry").is_visible()
        sign_in(pupils[0], "Оля Коваль")
        pupils[0].get_by_text("Очікуємо на вчителя").wait_for()
        pupils[1].get_by_text("Немає акаунта Google").click()
        pupils[1].get_by_label("Ваше ім’я для вчителя").fill("Іван")
        shot(pupils[1], "sign-in-guest")
        pupils[1].get_by_role("button", name="Попросити вхід").click()
        pupils[1].get_by_text("Очікуємо на вчителя").wait_for()
        shot(pupils[1], "waiting")
        for page in pupils:
            assert page.evaluate("JSON.parse(mb311RoomBoard.read()).pages[0].length") == 0, "nothing is shown before consent"
        board.locator("#mb-room-waiting").wait_for()
        board.locator("#mb-room-access").click()
        rows = board.locator("#mb310-rooms [data-members]")
        rows.get_by_text("fixture@example.com").wait_for()
        assert "без Google" in rows.inner_text()
        shot(board, "requests")
        allow(board, "Оля Коваль")
        allow(board, "Іван")
        for page in pupils:
            objects(page, 1)
            assert page.locator("#mb-lasting-entry").count() == 0
            page.wait_for_timeout(800)
        present = board.locator("#mb310-rooms [data-members] li")
        board.wait_for_function("document.querySelectorAll('#mb310-rooms [data-members] li:not([data-waiting])').length===2")
        assert not board.locator("#mb310-rooms [data-people]").is_visible(), "everyone with access is on the board"
        # A reload takes a new seat, and the pupil still has one row.
        for _ in range(2):
            pupils[0].reload(wait_until="domcontentloaded")
            pupils[0].wait_for_function(READY, timeout=20000)
            objects(pupils[0], 1)
        board.wait_for_timeout(3500)
        assert present.count() == 2, present.all_inner_texts()
        assert "Учасник" not in " ".join(present.all_inner_texts())
        assert not board.locator("#mb310-rooms [data-mode-hint]").is_visible()
        fits = "(e=>e.scrollHeight<=e.clientHeight+1&&e.scrollWidth<=e.clientWidth+1)"
        assert board.locator("#mb310-rooms").evaluate(fits), "two pupils need no scrolling"
        shot(board, "access")
        # Renaming and taking access away wait behind «⋯», which stays open while the list refreshes.
        row = present.filter(has_text="Оля Коваль")
        assert not row.get_by_role("button", name="Перейменувати").is_visible()
        row.get_by_role("button", name="Ще дії").click()
        shot(board, "access-more")
        row.get_by_role("button", name="Лише перегляд").click()
        row.get_by_role("button", name="Дозволити писати").click()
        row.get_by_role("button", name="Лише перегляд").wait_for()
        assert row.get_by_role("button", name="Перейменувати").is_visible()
        assert row.get_by_role("button", name="Забрати доступ").is_visible()
        board.set_viewport_size({"width": 390, "height": 844})
        shot(board, "access-phone")
        assert board.locator("#mb310-rooms").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        board.set_viewport_size({"width": 1366, "height": 768})
        board.locator("#mb310-rooms [data-dismiss]").click()
        # The pupil's own browser has to hear that writing is allowed again.
        pupils[0].wait_for_function("mbRoomAccess().canEdit===true")
        draw(pupils[0], 220)
        objects(board, 2)
        objects(pupils[1], 2)
        assert not pupils[0].locator("#mb-room-participant [data-ask-write]").is_visible()
        pupils[0].wait_for_function("document.querySelector('[data-my-name]')?.textContent.includes('Оля Коваль')")
        shot(pupils[1], "pupil-phone")

        # Someone else's account with the same link is turned away and has seen nothing.
        stranger = context(1024, 768).new_page()
        stranger.goto(links["Група 8-А"], wait_until="domcontentloaded")
        stranger.wait_for_function(READY, timeout=20000)
        sign_in(stranger, "Чужий")
        stranger.get_by_text("Очікуємо на вчителя").wait_for()
        board.locator("#mb-room-waiting").wait_for()
        allow(board, "Чужий", "Відхилити")
        stranger.get_by_text("Учитель не підтвердив вхід").wait_for()
        assert stranger.evaluate("JSON.parse(mb311RoomBoard.read()).pages[0].length") == 0
        stranger.close()
        board.locator("#mb310-rooms [data-dismiss]").click()

        # The room window shows the same link and offers no way to erase the board.
        board.locator("#mb311-sync-badge").click()
        board.wait_for_function("document.querySelector('#mb310-rooms [data-link]').value")
        assert board.locator("#mb310-rooms [data-link]").input_value() == links["Група 8-А"]
        assert not board.locator("#mb310-rooms [data-close]").is_visible()
        assert "Посилання постійне" in board.locator("[data-room-entry-hint]").inner_text()
        shot(board, "room")
        address = pupils[0].url
        board.close()

        # A sleeping pupil's tab comes back by itself, and unsent work is not lost.
        exchange({"action": "fixture-clock", "ms": 3600000})
        draw(pupils[1], 330)
        # The badge may still show the previous save, so the other pupil's copy proves that the line was sent.
        objects(pupils[0], 3)
        objects(pupils[1], 3)
        pupils[1].close()

        # A week later the same browser opens the same board at once, without signing in or a conflict.
        exchange({"action": "fixture-clock", "ms": WEEK})
        ctx = pupils[0].context
        pupils[0].close()
        for url in (address, links["Група 8-А"]):
            page = ctx.new_page()
            page.goto(url, wait_until="domcontentloaded")
            page.wait_for_url("**#mbdoshka=*")
            objects(page, 3)
            page.wait_for_function("document.querySelector('[data-my-name]')?.textContent.includes('Оля Коваль')")
            assert page.locator("#mb-lasting-entry").count() == 0
            page.close()

        board = personal()
        start(board, "Група 8-А")
        objects(board, 3)

        # On a new device the same Google account needs no second consent. Taking access away ends it at once.
        tablet = context(1024, 768).new_page()
        tablet.goto(links["Група 8-А"], wait_until="domcontentloaded")
        tablet.wait_for_function(READY, timeout=20000)
        sign_in(tablet, "Оля Коваль")
        objects(tablet, 3)
        board.locator("#mb-room-access").click()
        present = board.locator("#mb310-rooms [data-members] li")
        present.filter(has_text="Оля Коваль").get_by_role("button", name="Ще дії").click()
        shot(board, "people-with-access")
        board.get_by_role("button", name="Забрати доступ: Оля Коваль").click()
        board.locator("#mb-action-dialog").get_by_role("button", name="Продовжити").click()
        present.filter(has_text="Оля Коваль").wait_for(state="detached")
        tablet.get_by_text("Доступ до цієї дошки завершено.").wait_for(timeout=15000)
        tablet.close()

        # The list of pupils is on a shared board too. The board that is open is not opened again and cannot be deleted from here.
        board.locator("#mb310-rooms [data-dismiss]").click()
        board.locator("#mb-students-open").click()
        people = board.locator("#mb-students")
        people.get_by_role("button", name="Учні та оплати").click()
        shot(board, "people-on-shared-board")
        people.locator(".st-person", has_text="Група 8-А").click()
        people.get_by_role("button", name="Видалити: Група 8-А").click()
        board.locator("#mb-action-dialog").get_by_role("button", name="Підтвердити").click()
        board.get_by_text("Ця дошка зараз відкрита.").wait_for()
        board.locator("#mb-action-dialog button").last.click()
        here = board.url
        people.get_by_role("button", name="Почати урок: Група 8-А").click()
        people.wait_for(state="hidden")
        assert board.url == here
        # Another entry has its own, empty board, one step away from this one.
        board.locator("#mb-students-open").click()
        board.locator("#mb-students").get_by_role("button", name="Учні та оплати").click()
        board.get_by_role("button", name="Почати урок: Андрій").click()
        board.wait_for_url(lambda url: "mbOnlineRoom=" in url and url != here)
        board.wait_for_function(READY, timeout=20000)
        board.wait_for_function(SAVED, timeout=20000)
        assert "Андрій" in board.locator("#mb311-sync-badge").text_content()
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
