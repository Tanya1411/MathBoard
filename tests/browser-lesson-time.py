"""The time of a lesson: every stage is timed by itself from the first opened one, and the plan stands beside the fact."""
import itertools
import json
import os
import re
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
sockets, lines, keys, errors = {}, {}, itertools.count(1), []


def exchange(data):
    api.stdin.write(json.dumps(data) + "\n")
    api.stdin.flush()
    result = json.loads(api.stdout.readline())
    for item in result.get("sockets", []):
        ws = sockets.get(item["socket"])
        if ws and item.get("closed"):
            sockets.pop(item["socket"])
            ws.close()
        elif ws:
            ws.send(item["data"])
    return result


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
        result = exchange(data)
        return r.fulfill(status=result["status"], headers=headers, body=json.dumps(result["body"]))
    return r.continue_() if url.startswith((base, "blob:")) else r.abort()


def member(browser, room, token, role, **options):
    ctx = browser.new_context(service_workers="block", locale="uk-UA", device_scale_factor=2 if SHOTS else 1, **options)
    session = {"room": room["room"], "token": token, "role": role, "expires": room["expires"], "endpoint": API}
    if role == "owner":
        session["invite"] = room["invite"]
    ctx.add_init_script("if(location.origin!=='null'&&!sessionStorage.getItem('mb310-room-session'))sessionStorage.setItem('mb310-room-session'," + json.dumps(json.dumps(session)) + ")")
    # Minutes pass at once: the page reads its clock through this shift.
    ctx.add_init_script("{const real=Date.now.bind(Date);window.fixtureShift=Number(sessionStorage.fixtureShift||0);Date.now=()=>real()+window.fixtureShift}")
    ctx.route("**/*", route)
    ctx.set_default_timeout(12000)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))

    def connect(ws):
        key = next(keys)
        sockets[key] = ws
        lines[page] = key

        def receive(data):
            exchange({"action": "fixture-socket", "key": key, **({"room": room["room"], "ticket": data} if data.startswith("ticket.") else {"data": data})})

        ws.on_message(receive)

    page.route_web_socket(re.compile(r"^wss://rooms\.fixture\.invalid/"), connect)
    # Playwright does not show the requested protocols to the mock; repeat the ticket as the first message.
    page.add_init_script("""{const Native=window.WebSocket;window.WebSocket=class extends Native{constructor(url,protocols){super(url);
      const ticket=[protocols].flat().find(p=>p?.startsWith('ticket.'));if(ticket)this.addEventListener('open',()=>super.send(ticket))}}}""")
    page.goto(f"{base}/board.html?mbWorkspace={room['room'][:32]}&mbOnlineRoom={room['room']}", wait_until="domcontentloaded")
    page.wait_for_function("window.mb19?.selectTool&&/Збережено|перегляд/.test(document.querySelector('#mb311-sync-badge')?.textContent)", timeout=20000)
    page.wait_for_timeout(700)
    return page


def shot(page, name):
    if SHOTS:
        page.wait_for_timeout(300)
        page.screenshot(path=f"{SHOTS}/{name}.png")


def stored(owner):
    return json.loads(call(action="board-read", **owner)["raw"])


def taught(owner, page=0):
    return stored(owner)["lessonV4"]["pages"][page].get("taught", [])


def wait_for(check, page, seconds=12):
    for _ in range(int(seconds * 5)):
        if check():
            return
        page.wait_for_timeout(200)
    raise AssertionError("did not happen in time")


def later(page, minutes, move=True):
    """Time passes in pieces shorter than a silence that ends the lesson, and the teacher moves the mouse after each."""
    while minutes > 0:
        part = min(minutes, 15)
        minutes -= part
        page.evaluate("ms=>{window.fixtureShift+=ms;sessionStorage.fixtureShift=window.fixtureShift}", part * 60000)
        if move:
            page.mouse.move(400 + minutes, 400)
            page.mouse.move(420 + minutes, 410)
            page.wait_for_timeout(2300)


def text(n, y, words, stage):
    return {"_id": n, "type": "text", "a": {"x": 60, "y": y}, "text": words, "fs": 26, "color": "#172033", "lessonStage": stage, "teacherOnly": stage}


PLAN = [("Розминка", 5), ("Правило", 10), ("Самостійна робота", 12), ("Ще приклади", 8), ("Домашнє завдання", 2)]


def board():
    pages, plans = [], []
    for p, title in enumerate(("Урок 1. Дискримінант", "Урок 2. Теорема Вієта")):
        things, blocks = [], []
        for n, (name, minutes) in enumerate(PLAN):
            stage, y = f"p{p}s{n}", 40 + n * 900
            things += [text(100 * p + 10 * n + 1, y, name, stage), text(100 * p + 10 * n + 2, y + 500, f"{n + 1}. Розв’яжіть рівняння", stage)]
            blocks.append({"name": name, "x": 0, "y": y, "w": 900, "h": 600, "stage": stage, "minutes": minutes})
        pages.append(things)
        plans.append({"title": title, "notes": "", "blocks": blocks})
    return {"pi": 0, "pages": pages, "lessonV4": {"title": "Рівняння", "grade": "8", "goal": "", "pages": plans}}


def rows(page):
    return [[c.strip() for c in r.split("\t")] for r in page.locator("#mb-lesson-time tbody").inner_text().strip().split("\n") if r.strip()]


def window(page):
    page.click("#mb18-lesson-btn")
    page.locator("#mb18-lesson-pop").get_by_role("button", name="План і факт", exact=True).click()
    page.locator("#mb-lesson-time").wait_for()


try:
    with sync_playwright() as pw:
        path = "/opt/pw-browsers/chromium"
        browser = pw.chromium.launch(**({"executable_path": path} if os.environ.get("MB_SANDBOX") and os.path.exists(path) else {}))
        room = call(action="create", teacherToken="fixture")
        owner = {"room": room["room"], "token": room["token"]}
        call(action="board-write", base=0, raw=json.dumps(board()), **owner)
        teacher = member(browser, room, room["token"], "owner", viewport={"width": 1200, "height": 780})
        names, chip, lab = teacher.locator("#mb-stages .list button"), teacher.locator("#mb-stages .time"), teacher.locator("#mb-lesson-time")

        # Before the first lesson the window says how the time gets there.
        window(teacher)
        assert "Час ще не записано" in lab.inner_text() and not chip.is_visible()
        teacher.keyboard.press("Escape")

        # A stage opened by mistake and closed again leaves no lesson behind.
        names.nth(0).click()
        chip.wait_for()
        wait_for(lambda: len(taught(owner)) == 1, teacher)
        teacher.locator("#mb-stages .again").click()
        wait_for(lambda: not taught(owner), teacher)
        assert not chip.is_visible()

        # What is opened before the pupil comes is getting ready: the lesson begins with the pupil.
        teacher.wait_for_timeout(500)
        names.nth(0).click()
        chip.wait_for()
        later(teacher, 9)
        wait_for(lambda: chip.inner_text() == "◷ 9 хв", teacher)
        guest = call(action="join", room=room["room"], token=room["invite"])
        for m in call(action="status", **owner)["members"]:
            if m["role"] != "owner":
                call(action="role-set", id=m["id"], role="editor", **owner)
        pupil = member(browser, room, guest["token"], "editor", viewport={"width": 1000, "height": 700})
        wait_for(lambda: chip.inner_text() == "◷ 0 хв", teacher)

        # Every stage gets its own time, also through a reload, and nothing has to be started.
        later(teacher, 4)
        names.nth(1).click()
        wait_for(lambda: taught(owner)[-1]["cur"] == "p0s1", teacher)
        assert 235 <= taught(owner)[-1]["t"]["p0s0"] <= 255, taught(owner)
        later(teacher, 6)
        teacher.reload(wait_until="domcontentloaded")
        teacher.wait_for_function("window.mb19?.selectTool&&/Збережено|перегляд/.test(document.querySelector('#mb311-sync-badge')?.textContent)", timeout=20000)
        chip.wait_for()
        wait_for(lambda: chip.inner_text() == "◷ 10 хв", teacher)
        later(teacher, 9)
        # Back to an earlier stage: the time goes to what is in front of the teacher.
        names.nth(0).click()
        teacher.wait_for_timeout(2600)
        later(teacher, 2)
        # A mistake in the middle of the lesson gives its time back.
        names.nth(3).click()
        wait_for(lambda: taught(owner)[-1]["cur"] == "p0s3", teacher)
        later(teacher, 1)
        teacher.locator("#mb-stages .again").click()
        wait_for(lambda: taught(owner)[-1]["cur"] == "p0s0", teacher)
        names.nth(2).click()
        wait_for(lambda: taught(owner)[-1]["cur"] == "p0s2", teacher)
        later(teacher, 10)
        # The pupil writes meanwhile, and both the drawing and the time stay.
        pupil.evaluate("mb19.selectTool('pen')")
        box = pupil.locator("#c").bounding_box()
        pupil.mouse.move(box["x"] + 200, box["y"] + 300)
        pupil.mouse.down()
        pupil.mouse.move(box["x"] + 320, box["y"] + 320, steps=6)
        pupil.mouse.up()
        names.nth(4).click()
        wait_for(lambda: any(o.get("studentWork") for o in stored(owner)["pages"][0]) and taught(owner)[-1]["cur"] == "p0s4", teacher)
        later(teacher, 3)
        shot(teacher, "pid-chas-uroku")
        chip.click()
        lab.wait_for()
        assert "Урок триває 35 хв" in lab.inner_text(), lab.inner_text()
        # While the window is open the shared board goes on.
        assert teacher.evaluate("mb311RoomBoard.idle()")
        lab.get_by_role("button", name="Завершити урок").click()
        words = lab.inner_text()
        assert "Урок тривав 35 хв" in words and "За планом на ці етапи 29 хв: на 6 хв довше." in words, words
        got = rows(teacher)
        assert got == [["Розминка", "5 хв", "7 хв", "+2"], ["Правило", "10 хв", "15 хв", "+5"], ["Самостійна робота", "12 хв", "10 хв", "−2"], ["Ще приклади", "8 хв", "не відкривали", ""], ["Домашнє завдання", "2 хв", "3 хв", "+1"]], got
        shot(teacher, "plan-i-fakt")
        wait_for(lambda: taught(owner)[-1].get("done") == 1, teacher)
        assert len(taught(owner)) == 1
        teacher.keyboard.press("Escape")
        assert not chip.is_visible()

        # Undo keeps the record: it is no step of the teacher.
        teacher.evaluate("mb19.selectTool('pen')")
        box = teacher.locator("#c").bounding_box()
        teacher.mouse.move(box["x"] + 300, box["y"] + 350)
        teacher.mouse.down()
        teacher.mouse.move(box["x"] + 420, box["y"] + 380, steps=6)
        teacher.mouse.up()
        ink = lambda: sum(o["type"] == "pen" for o in stored(owner)["pages"][0])
        wait_for(lambda: ink() == 2, teacher)
        teacher.keyboard.press("Control+z")
        wait_for(lambda: ink() == 1, teacher)
        teacher.wait_for_timeout(2500)
        assert taught(owner)[-1].get("done") == 1

        # The next lesson on another page; after a long silence it ends by itself at the last movement.
        teacher.evaluate("mb19.selectTool('select')")
        teacher.locator("#mb709-board-tabs [data-page='1']").click()
        names.nth(0).click()
        wait_for(lambda: len(taught(owner, 1)) == 1, teacher)
        later(teacher, 5)
        later(teacher, 15, move=False)
        later(teacher, 15, move=False)
        wait_for(lambda: taught(owner, 1)[0]["t"].get("p1s0", 0) > 200, teacher)
        assert 290 <= taught(owner, 1)[0]["t"]["p1s0"] <= 325, taught(owner, 1)
        assert not chip.is_visible()
        # On a phone everything fits, and the other lesson is one tap away.
        teacher.set_viewport_size({"width": 390, "height": 780})
        teacher.evaluate("mbLessonTime.open()")
        lab.locator("summary").click()
        assert "35 хв, план 29" in lab.inner_text(), lab.inner_text()
        assert lab.evaluate("e=>e.scrollWidth<=e.clientWidth")
        shot(teacher, "plan-i-fakt-telefon")
        # The pupil has neither the row of stages nor the window.
        assert not pupil.locator("#mb-stages").count() and not pupil.locator("#mb-lesson-time-open").count()

        # On a personal board nothing is opened for anybody, so the lesson begins with the timer.
        ctx = browser.new_context(service_workers="block", locale="uk-UA", viewport={"width": 1200, "height": 780})
        ctx.route("**/*", route)
        own = ctx.new_page()
        own.on("pageerror", lambda e: errors.append(str(e)))
        own.goto(f"{base}/board.html", wait_until="domcontentloaded")
        own.wait_for_function("document.documentElement.dataset.mbStartup==='ready'&&window.mb54Board&&window.mbLessonTime", timeout=20000)
        own.wait_for_timeout(1000)
        own.evaluate("raw=>{mb54Board.openFiles([new File([raw],'Урок.json',{type:'application/json'})])}", json.dumps(board()))
        stages = own.locator("#mb-stages .list button")
        stages.nth(0).click()
        own.wait_for_timeout(600)
        assert not own.locator("#mb-stages .time").is_visible(), "looking through a lesson is not holding it"
        own.evaluate("mb169.toggleDock()")
        own.locator("#mb169-dock [data-toggle]").click()
        own.locator("#mb-stages .time").wait_for()
        stages.nth(1).click()
        wait_for(lambda: own.evaluate("mbBoardPages.taught(0).at(-1)?.cur") == "p0s1", own)
        browser.close()
    assert not errors, errors
finally:
    api.kill()
    server.shutdown()
print("PASS the time of a lesson: every stage, a reload, a mistake, undo, silence and the plan beside the fact")
