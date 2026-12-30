"""The teacher reaches a shared board without needless questions, and undo brings back what a click removed. The real Worker runs in memory."""
import json
import os
import re
import subprocess
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from room_api import request_json

ROOT = Path(__file__).resolve().parents[1]
API = "https://rooms.fixture.invalid"
SHOTS = os.environ.get("MB_SHOTS")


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
actions, sent = [], []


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
        actions.append(request_json(r.request)["action"])
        sent.append(json.dumps(request_json(r.request), ensure_ascii=False))
        result = exchange(request_json(r.request))
        return r.fulfill(status=result["status"], headers=headers, body=json.dumps(result["body"]))
    return r.continue_() if url.startswith(base) else r.abort()


READY = "document.documentElement.dataset.mbStartup==='ready'&&window.mb142&&window.mbStudents&&window.mbLasting"
SAVED = "document.querySelector('#mb311-sync-badge')?.textContent.includes('Збережено')"
OBJECTS = "JSON.parse(mb311RoomBoard.read()).pages.map(p=>p.length)"


def shot(page, name):
    if SHOTS:
        page.wait_for_timeout(300)
        page.screenshot(path=f"{SHOTS}/{name}.png")


def line(page, y):
    page.evaluate("mb19.selectTool('line')")
    box = page.locator("#c").bounding_box()
    x = box["x"] + box["width"] * .3
    page.mouse.move(x, box["y"] + y)
    page.mouse.down()
    page.mouse.move(x + 90, box["y"] + y + 30, steps=5)
    page.mouse.up()


def ready(page):
    page.wait_for_function(READY, timeout=20000)
    page.wait_for_timeout(800)


def menu(page, choice, screen):
    """A personal board offers the three actions at once; once a lesson is open they are in its settings."""
    page.locator("#mb669-menu .mb670-service").click()
    shot(page, "panel")
    page.locator("#mb-room-panel").wait_for()
    if page.locator("#mb-room-panel [data-manage]").count():
        page.locator("#mb-room-panel [data-manage]").click()
        page.locator(f"#mb310-rooms [data-room-nav={screen}]").click()
    else:
        page.locator("#mb-room-panel [data-tools]").get_by_role("button", name=choice, exact=True).click()


def create(page, name, button, kept=False, link=True):
    """From the collaboration menu to the shared board: whose it is and one click. Without a name it is a board for one time."""
    menu(page, "Створити заняття", "create")
    dialog = page.locator("#mb310-rooms")
    choice = dialog.locator("[data-create-for]")
    if not name:
        choice.select_option("once")
    elif kept:
        choice.select_option(label=name)
    else:
        choice.select_option("new")
        dialog.locator("[data-create-new]").fill(name)
    shot(page, "stvorennia-" + ("razova" if not name else "nayavna" if kept else "nova"))
    dialog.get_by_role("button", name=button, exact=True).click()
    page.wait_for_url("**mbOnlineRoom=**")
    ready(page)
    page.wait_for_function(SAVED, timeout=20000)
    if name:
        expect(page.locator("#mb311-sync-badge")).to_contain_text(name)
    if not link:
        return
    # The link for pupils is in front of the teacher at once.
    expect(dialog).to_have_attribute("data-quick-access", "", timeout=15000)
    expect(dialog.locator("[data-link]")).to_have_value(re.compile("https?://.+"), timeout=15000)
    expect(page.locator("#mb-action-dialog")).to_have_count(0)


def back(page):
    """To the personal board: everything is saved, so no question."""
    page.locator("#mb311-sync-badge").click()
    page.locator("#mb310-rooms [data-personal]").click()
    page.wait_for_url(base + "/board.html")
    ready(page)


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        errors = []
        ctx = browser.new_context(viewport={"width": 1366, "height": 768}, service_workers="block", locale="uk-UA", device_scale_factor=2 if SHOTS else 1)
        ctx.set_default_timeout(12000)
        ctx.route("**/*", route)
        ctx.on("weberror", lambda e: errors.append(str(e.error)))
        ctx.add_init_script("if(location.origin!=='null')sessionStorage.setItem('mb-teacher-session-v1',JSON.stringify({endpoint:" + json.dumps(API) + ",teacherToken:'fixture',expires:Date.now()+3600000}))")
        page = ctx.new_page()
        page.goto(base + "/board.html", wait_until="domcontentloaded")
        ready(page)
        question = page.locator("#mb-action-dialog")

        # Clearing a page is immediate and undo returns it.
        assert page.evaluate("mb78CloudBoard.blank()")
        line(page, 200)
        line(page, 300)
        assert page.evaluate(OBJECTS) == [2]
        assert not page.evaluate("mb78CloudBoard.blank()")
        page.evaluate("document.getElementById('clear').click()")
        page.wait_for_function(OBJECTS + "[0]===0")
        assert "Повернути" in page.locator("#msg").inner_text()
        shot(page, "ochyshcheno")
        page.keyboard.press("Control+z")
        page.wait_for_function(OBJECTS + "[0]===2")

        # An object goes together with those built on it; one undo returns them all.
        raw = json.loads(page.evaluate("mb78CloudBoard.snapshot()"))
        raw["pages"][0][1]["host"] = {"$id": raw["pages"][0][0]["_id"]}
        assert page.evaluate("raw=>mb78CloudBoard.load(raw)", json.dumps(raw))
        page.evaluate("mb19.selectTool('select')")
        box = page.locator("#c").bounding_box()
        page.mouse.click(box["x"] + box["width"] * .3 + 45, box["y"] + 215)
        page.keyboard.press("Delete")
        page.wait_for_function(OBJECTS + "[0]===0")
        assert "разом із пов’язаними" in page.locator("#msg").inner_text()
        page.keyboard.press("Control+z")
        page.wait_for_function(OBJECTS + "[0]===2")
        expect(question).to_have_count(0)

        # Another lesson in place of this one is still a question; in place of an empty board it is not.
        page.evaluate("()=>{window.answer='';mbDialogs.replaceLesson('Відкрити інший урок?').then(v=>answer=v)}")
        question.get_by_role("button", name="Скасувати").click()
        page.wait_for_function("answer===false")
        print("PASS clearing and deleting without questions, undo returns everything", flush=True)

        personal = page.evaluate(OBJECTS)
        create(page, "8-А", "Створити з чистою дошкою")
        assert page.evaluate(OBJECTS) == [0], "pupils see the personal lesson"
        shot(page, "chysta-doshka")
        page.locator("#mb310-rooms [data-dismiss]").click()
        line(page, 200)
        page.wait_for_function(OBJECTS + "[0]===1")
        page.wait_for_function(SAVED)
        page.wait_for_timeout(3500)
        # Others write here too, so clearing asks first.
        page.evaluate("document.getElementById('clear').click()")
        question.get_by_role("button", name="Скасувати").click()
        assert page.evaluate(OBJECTS) == [1]
        back(page)
        assert page.evaluate(OBJECTS) == personal, "the personal lesson has changed"

        # The board is one click away again, without the invitation window.
        page.locator("#mb669-menu .mb670-service").click()
        shot(page, "menu")
        page.locator("#mb-room-panel").get_by_role("button", name="Повернутися на спільну дошку").click()
        page.wait_for_url("**mbOnlineRoom=**")
        ready(page)
        page.wait_for_function(OBJECTS + "[0]===1")
        page.wait_for_timeout(1500)
        assert not page.locator("#mb310-rooms").is_visible()
        back(page)

        create(page, "", "Створити з поточною дошкою")
        assert page.evaluate(OBJECTS) == personal
        page.locator("#mb310-rooms [data-dismiss]").click()
        page.wait_for_timeout(1500)
        back(page)

        # The board of a pupil or group is kept under their name; the personal pages can join it.
        create(page, "8-А", "Відкрити й додати поточну дошку", kept=True, link=False)
        page.wait_for_function(OBJECTS + "[1]===2")
        assert page.evaluate(OBJECTS) == [1, 2]
        page.wait_for_function(SAVED)
        page.wait_for_timeout(3500)
        with page.expect_download() as download:
            page.locator("#mb311-sync-badge").click()
            page.evaluate("document.querySelector('#mb310-rooms [data-board-export]').click()")
        assert download.value.suggested_filename.startswith("8-А "), download.value.suggested_filename
        page.locator("#mb310-rooms [data-dismiss]").click()
        back(page)
        create(page, "8-А", "Відкрити дошку", kept=True, link=False)
        page.wait_for_function(OBJECTS + "[1]===2")
        assert page.evaluate(OBJECTS) == [1, 2], "the pages were added twice"
        back(page)
        assert page.evaluate(OBJECTS) == personal

        # A new name takes the current board as its first page and gets into the list of pupils.
        create(page, "Марко", "Створити з поточною дошкою")
        page.wait_for_function(OBJECTS + "[0]===2")
        assert page.evaluate(OBJECTS) == personal
        page.locator("#mb310-rooms [data-dismiss]").click()
        page.wait_for_function(SAVED)
        page.wait_for_timeout(3500)
        back(page)
        assert [s["name"] for s in page.evaluate("mbStudents.boardChoices()")] == ["8-А", "Марко"]
        assert not [s for s in sent if "8-А" in s or "Марко" in s], "names from the private list reached the server"
        print("PASS shared boards are kept under the name of a pupil or group", flush=True)

        # A lesson that is on now by the schedule: the video button opens the board of that pupil at once.
        page.evaluate("""()=>{
         const k='mathboard-students-v1:local',d=JSON.parse(localStorage.getItem(k)),now=new Date(),p=n=>String(n).padStart(2,'0');
         d.lessons.push({id:'now',t:Date.now(),sid:d.students.find(s=>s.name==='Марко').id,date:now.getFullYear()+'-'+p(now.getMonth()+1)+'-'+p(now.getDate()),time:p(now.getHours())+':'+p(now.getMinutes()),min:60,price:0,topic:'',weekly:false,until:''});
         localStorage.setItem(k,JSON.stringify(d));sessionStorage.removeItem('mb310-room-session')}""")
        page.reload(wait_until="domcontentloaded")
        ready(page)
        page.locator("#mb-livekit-open").click()
        assert page.locator("[data-create-for] option:checked").inner_text() == "Марко"
        shot(page, "video-za-rozkladom")
        page.locator("#mb310-rooms").get_by_role("button", name="Відкрити дошку", exact=True).click()
        page.wait_for_url("**mbOnlineRoom=**")
        ready(page)
        expect(page.locator("#mb311-sync-badge")).to_contain_text("Марко")
        page.wait_for_function(OBJECTS + "[0]===2")
        page.locator("#mb-livekit-panel").wait_for()
        page.goto(base + "/board.html", wait_until="domcontentloaded")
        ready(page)
        print("PASS a video lesson opens the board of the pupil from the schedule", flush=True)

        # The list of lessons opens the first board directly.
        menu(page, "Мої заняття", "tasks")
        dialog = page.locator("#mb310-rooms")
        dialog.locator("[data-lesson-scope]").select_option("all")
        dialog.locator(".mb318-room-card").first.click()
        dialog.locator("[data-task-open]").click()
        page.wait_for_url("**mbOnlineRoom=**")
        ready(page)
        page.wait_for_function("[1,2].includes(" + OBJECTS + "[0])")
        assert actions.count("create") == 1 and actions.count("lasting-open") == 5
        assert not errors, errors
        browser.close()
    print("PASS a shared board opens in one click, with the current or a blank board; the personal one stays as it was")
finally:
    api.kill()
    server.shutdown()
