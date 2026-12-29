"""A lesson in stages: answers shown together, homework, a pupil's phone and a corrected file of the same lesson."""
import copy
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


def text(n, x, y, words, **more):
    return {"_id": n, "type": "text", "a": {"x": x, "y": y}, "text": words, "fs": 26, "color": "#172033", **more}


def held(page):
    """The whole board as this browser holds it."""
    return page.evaluate("JSON.parse(mb78CloudBoard.snapshot())")


def stored(owner):
    return json.loads(call(action="board-read", **owner)["raw"])


def draw(page, tool, y, x0=100, x1=340):
    page.evaluate("t=>mb19.selectTool(t)", tool)
    a, b = page.evaluate("""([y,x0,x1])=>{const v=mb311RoomBoard.cursorView();return [x0,x1].map(x=>{const p=mb311RoomBoard.cursorProject({page:v.page,x,y});return [v.left+p.x,v.top+p.y]})}""", [y, x0, x1])
    page.mouse.move(*a)
    page.mouse.down()
    page.mouse.move((a[0] + b[0]) / 2, a[1], steps=6)
    page.mouse.move(*b, steps=6)
    page.mouse.up()
    page.wait_for_timeout(200)


def open_lesson(page, lesson):
    page.evaluate("raw=>{mb54Board.openFiles([new File([raw],'Урок.json',{type:'application/json'})])}", json.dumps(lesson))


def wait_for(check, page, seconds=10):
    for _ in range(int(seconds * 5)):
        if check():
            return
        page.wait_for_timeout(200)
    raise AssertionError("did not happen in time")


NAMES = ["Розминка", "Самостійна робота", "Домашнє завдання"]


def lesson():
    """Three closed stages of two columns; each has two answers with marks of their own."""
    numbers, things, blocks = itertools.count(1), [], []
    for n, name in enumerate(NAMES):
        stage, y = f"s{n + 1}", 40 + n * 760
        mine = {"lessonStage": stage, "teacherOnly": stage}
        things.append(text(next(numbers), 60, y, name, **mine))
        for r in range(4):
            things.append(text(next(numbers), 60, y + 100 + r * 140, f"{r + 1}. Розв’яжіть рівняння: {r + 2}x + {n + 3} = {r * 3 + 10}", **mine))
            things.append(text(next(numbers), 660, y + 100 + r * 140, f"{r + 5}. Знайдіть корінь: {r + 3}(x − {n + 1}) = {r * 6 + 12}", **mine))
        things.append(text(next(numbers), 60, y + 150, f"x = {n}1", lessonStage=stage, teacherOnly=stage + "a"))
        things.append(text(next(numbers), 1100, y + 240, f"x = {n}2", teacherOnly=stage + "b"))
        blocks.append({"name": name, "x": 0, "y": y, "w": 1200, "h": 700, "stage": stage})
    return {"pi": 0, "pages": [things, []], "lessonV4": {"title": "Рівняння", "grade": "7", "goal": "", "pages": [{"title": "Лінійні рівняння", "notes": "", "blocks": blocks}, {"title": "Чернетка", "notes": ""}]}}


def words(page):
    return [o["text"] for o in held(page)["pages"][0] if o["type"] == "text"]


try:
    with sync_playwright() as pw:
        path = "/opt/pw-browsers/chromium"
        browser = pw.chromium.launch(**({"executable_path": path} if os.environ.get("MB_SANDBOX") and os.path.exists(path) else {}))
        room = call(action="create", teacherToken="fixture")
        owner = {"room": room["room"], "token": room["token"]}
        call(action="board-write", base=0, raw=json.dumps(lesson()), **owner)
        guest = call(action="join", room=room["room"], token=room["invite"])
        for m in call(action="status", **owner)["members"]:
            if m["role"] != "owner":
                call(action="role-set", id=m["id"], role="editor", **owner)
        teacher = member(browser, room, room["token"], "owner", viewport={"width": 1100, "height": 760})
        phone = member(browser, room, guest["token"], "editor", viewport={"width": 390, "height": 780}, has_touch=True, is_mobile=True)
        names = teacher.locator("#mb-stages .list button")
        answers, again = teacher.locator("#mb-stages .answers"), teacher.locator("#mb-stages .again")

        # A stage opens although its answers stay hidden, and every name is seen, whatever word it is.
        assert not answers.is_visible() and names.nth(1).is_visible()
        names.nth(0).click()
        wait_for(lambda: len(words(phone)) == 9, phone)
        assert names.all_inner_texts() == ["Розминка", "Відкрити: Самостійна робота", "Домашнє завдання"], names.all_inner_texts()
        assert not any(w.startswith("x =") for w in words(phone))

        # The phone shows the stage in readable parts, and turning them does not leave the teacher.
        steps = phone.locator("#mb-block-steps")
        zoom = lambda: 390 / phone.evaluate("mb311RoomBoard.presentationView().w")
        wait_for(lambda: steps.locator("span").inner_text() == "1/2", phone)
        assert zoom() > .55, zoom()
        shot(phone, "telefon-chastyna-1")
        left = phone.evaluate("mb311RoomBoard.presentationView().x")
        steps.locator("[data-step='1']").tap()
        wait_for(lambda: steps.locator("span").inner_text() == "2/2", phone)
        phone.wait_for_timeout(3000)
        assert phone.evaluate("mb311RoomBoard.presentationView().x") > left + 300 and steps.locator("span").inner_text() == "2/2"
        assert not phone.locator("#mb-room-participant [data-roam]").is_visible(), "still with the teacher"

        # Both answers of the stage with one tap, and back with another.
        assert "(2)" in answers.inner_text()
        shot(teacher, "vidpovidi-etapu")
        answers.click()
        wait_for(lambda: sum(w.startswith("x =") for w in words(phone)) == 2, phone)
        assert again.inner_text() == "Сховати знову"
        again.click()
        wait_for(lambda: not any(w.startswith("x =") for w in words(phone)), phone)
        answers.click()
        wait_for(lambda: sum(w.startswith("x =") for w in words(phone)) == 2, phone)

        # Homework: the pupil has the button once the stage is open, and it leads there from anywhere.
        home = phone.locator("#mb-homework-go")
        assert not home.is_visible()
        names.nth(2).click()
        home.wait_for()
        names.nth(0).click()
        middle = lambda: phone.evaluate("mb311RoomBoard.presentationView().y")
        wait_for(lambda: middle() < 800, phone, 15)
        home.tap()
        wait_for(lambda: middle() > 1500, phone)
        shot(phone, "domashnie-uchen")
        assert not teacher.locator("#mb-homework-go").is_visible()
        phone.locator("#mb-room-participant [data-roam]").tap()

        # A corrected file takes the place of the tasks and leaves the rest.
        teacher.wait_for_timeout(800)
        wait_for(lambda: middle() < 800, phone)
        phone.evaluate("mb19.selectTool('pen')")
        box = phone.locator("#c").bounding_box()
        phone.mouse.move(box["x"] + 60, box["y"] + 90)
        phone.mouse.down()
        phone.mouse.move(box["x"] + 180, box["y"] + 100, steps=8)
        phone.mouse.up()
        wait_for(lambda: any(o.get("studentWork") for o in stored(owner)["pages"][0]), phone)
        draw(teacher, "pen", 260)
        wait_for(lambda: sum(o["type"] == "pen" for o in stored(owner)["pages"][0]) == 2, teacher)
        before = stored(owner)
        fixed = copy.deepcopy(lesson())
        tasks = fixed["pages"][0]
        for o in tasks:
            o["_id"] += 500
        next(o for o in tasks if o["text"].startswith("1. "))["text"] = "1. Виправлена умова"
        tasks.remove(next(o for o in tasks if o["text"].startswith("4. ")))
        tasks.append(text(990, 60, 700, "9. Нова задача", lessonStage="s1", teacherOnly="s1"))
        fixed["pages"].insert(1, [text(995, 60, 60, "Контрольна")])
        fixed["lessonV4"]["pages"].insert(1, {"title": "Контрольна", "notes": ""})
        open_lesson(teacher, fixed)
        ask = teacher.locator("#mb-action-dialog")
        ask.wait_for()
        assert "Лінійні рівняння" in ask.inner_text()
        shot(teacher, "onovyty-zavdannia")
        ask.get_by_role("button", name="Оновити завдання").click()
        wait_for(lambda: len(stored(owner)["pages"]) == 3, teacher)
        after = stored(owner)
        assert [p["title"] for p in after["lessonV4"]["pages"]] == ["Лінійні рівняння", "Контрольна", "Чернетка"]
        old, new = [{o["_id"]: o for o in board["pages"][0]} for board in (before, after)]
        assert {i for i, o in old.items() if o["type"] == "pen"} <= set(new), "everything written by hand stays"
        assert [old[i]["text"] for i in set(old) - set(new)] == ["4. Розв’яжіть рівняння: 5x + 3 = 19"]
        assert [new[i]["text"] for i in set(new) - set(old)] == ["9. Нова задача"]
        wait_for(lambda: "1. Виправлена умова" in words(phone) and "9. Нова задача" in words(phone), phone)
        # What was closed is closed, what was shown is shown.
        assert sum(w.startswith("x =") for w in words(phone)) == 2 and "Самостійна робота" not in words(phone)
        teacher.evaluate("document.activeElement?.blur()")
        teacher.keyboard.press("Control+z")
        wait_for(lambda: len(stored(owner)["pages"]) == 2, teacher)
        assert stored(owner)["pages"] == before["pages"]
        # Another lesson is not taken for this one.
        other = {"pi": 0, "pages": [[text(1, 60, 60, "Розминка"), text(2, 60, 200, "Площа трикутника")]], "lessonV4": {"title": "Г", "grade": "", "goal": "", "pages": [{"title": "Площі", "notes": "", "blocks": [{"name": "Розминка", "x": 0, "y": 0, "w": 90, "h": 90}]}]}}
        open_lesson(teacher, other)
        ask.wait_for()
        assert not ask.get_by_role("button", name="Оновити завдання").count()
        browser.close()
    assert not errors, errors
finally:
    api.kill()
    server.shutdown()
print("PASS a lesson in stages: answers, homework, a phone and a corrected file")
