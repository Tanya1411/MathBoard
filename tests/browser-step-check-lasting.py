"""A solution line by line on a pupil's permanent board: a locked lesson page, homework, a new sign-in, clearing and updating the lesson."""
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
    session = {"room": room["room"], "token": token, "role": role, "expires": room["expires"], "endpoint": API, "permanent": True, "label": "Андрій"}
    if role == "owner":
        session["invite"] = room["invite"]
        session["code"] = room["code"]
        ctx.add_init_script("if(location.origin!=='null')sessionStorage.setItem('mb-teacher-session-v1',JSON.stringify({endpoint:" + json.dumps(API) + ",teacherToken:'fixture',expires:Date.now()+3600000}))")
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


def wait_for(ready, page, seconds=12):
    for _ in range(seconds * 10):
        if ready():
            return
        page.wait_for_timeout(100)
    raise AssertionError("not in time")


def lines_are(page, wanted):
    page.wait_for_function("w=>JSON.stringify(JSON.parse(mb311RoomBoard.read()).pages[0].find(o=>o.kind==='steps113')?.steps113.rows.map(r=>r.expr))===w", arg=json.dumps(wanted, separators=(",", ":"), ensure_ascii=False), timeout=8000)


def open_card(page):
    """Shows the card and taps its button."""
    page.evaluate("mbBoardPages.showBlock({x:0,y:0,w:560,h:620})")
    page.wait_for_timeout(500)
    at = page.evaluate("""()=>{const o=JSON.parse(mb311RoomBoard.read()).pages[0].find(o=>o.kind==='steps113'),box={x:o.a.x,y:o.a.y,w:o.b.x-o.a.x,h:o.b.y-o.a.y},c=document.createElement('canvas').getContext('2d'),on=[];
      for(let y=box.y;y<box.y+box.h;y+=3)for(let x=box.x;x<box.x+box.w;x+=3)if(mbSteps.writeAt(c,o.steps113,box,{x,y}))on.push([x,y]);
      const mid=i=>(Math.min(...on.map(p=>p[i]))+Math.max(...on.map(p=>p[i])))/2,x=mid(0),y=mid(1),v=mb311RoomBoard.cursorView(),p=mb311RoomBoard.cursorProject({page:0,x,y});return [v.left+p.x,v.top+p.y]}""")
    page.touchscreen.tap(*at)


def write_line(page, words):
    page.fill("#mb-steps .mbf-field input >> nth=0", words)
    page.press("#mb-steps .mbf-field input >> nth=0", "Enter")


def marks(page):
    return page.evaluate("[...document.querySelectorAll('#mb-steps li')].map(n=>n.dataset.s).join(' ')")


def stored():
    return json.loads(call(action="board-read", **owner)["raw"])


def board(task):
    card = {"_id": 2, "type": "model", "kind": "steps113", "a": {"x": 40, "y": 110}, "b": {"x": 520, "y": 294}, "color": "#1d4ed8", "size": 2, "steps113": {"rows": [{"expr": task}], "hide": False}, "lessonStage": "g-etap-9"}
    title = {"_id": 1, "type": "text", "a": {"x": 40, "y": 40}, "text": "Домашнє завдання", "fs": 26, "color": "#172033", "lessonStage": "g-etap-9"}
    return {"pi": 0, "pages": [[title, card]], "lessonV4": {"title": "", "grade": "", "goal": "", "pages": [{"title": "Урок 2. Дроби", "notes": "", "studentLocked": True, "blocks": [{"name": "Домашнє завдання", "x": 0, "y": 0, "w": 560, "h": 620, "stage": "g-etap-9"}]}]}}


def join(name):
    seat = call(action="lasting-join", code=room["code"], name=name)
    pending = next(m for m in call(action="status", **owner)["members"] if m["role"] == "pending")
    call(action="role-set", id=pending["id"], role="editor", **owner)
    return seat


TASK, FIRST, WRONG = "(x^2-9)/(x-3)=0", "x^2-9=0, x-3≠0", "x=3"
PHONE = {"viewport": {"width": 360, "height": 740}, "has_touch": True, "is_mobile": True}
try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        room = call(action="lasting-open", teacherToken="fixture", sid="s1")
        owner = {"room": room["room"], "token": room["token"]}
        start = call(action="board-read", **owner)
        call(action="board-write", base=start["revision"], raw=json.dumps(board(TASK)), **owner)
        teacher = member(browser, room, room["token"], "owner", viewport={"width": 1500, "height": 850})
        phone = member(browser, room, join("Андрій")["token"], "editor", **PHONE)

        # The page is locked, as in the teacher's course. The pupil answers all the same, and hands it in.
        open_card(phone)
        phone.wait_for_selector("#mb-steps[open]")
        assert phone.locator("#mb-steps li button").count() == 0
        write_line(phone, FIRST)
        write_line(phone, WRONG)
        lines_are(teacher, [TASK, FIRST, WRONG])
        assert phone.evaluate("[...document.querySelectorAll('#mb-steps li')].map(n=>n.dataset.s).join(' ')") == "task ok bad"
        phone.click('#mb-steps button[aria-label="Закрити"]')
        shot(phone, "permanent-phone")
        phone.evaluate("mbBoardPages.showBlock({x:0,y:0,w:560,h:620})")
        done = phone.locator("#mb-homework-done")
        done.wait_for()
        done.tap()
        wait_for(lambda: done.inner_text() == "✓ Здано", phone)
        assert phone.locator("#mb-action-dialog[open]").count() == 0, "typed lines are the pupil's work"
        # The card itself still belongs to the teacher.
        card = stored()["pages"][0][1]
        assert card["a"] == {"x": 40, "y": 110} and card["steps113"]["rows"][1] == {"expr": FIRST, "own": True}
        print("PASS a locked homework page takes the lines and is handed in", flush=True)

        # The board is opened anew on another device: the lines are there and can be corrected.
        phone.context.close()
        again = member(browser, room, join("Андрій")["token"], "editor", **PHONE)
        lines_are(again, [TASK, FIRST, WRONG])
        open_card(again)
        again.click("#mb-steps li:nth-child(3) button")
        write_line(again, "x=-3")
        lines_are(teacher, [TASK, FIRST, "x=-3"])
        assert "Рівняння розв’язано" in again.inner_text("#mb-steps li:nth-child(3)")
        again.click('#mb-steps button[aria-label="Закрити"]')
        shot(teacher, "permanent-teacher")
        assert call(action="status", **owner)["members"]
        print("PASS a new sign-in continues the solution", flush=True)

        # A corrected file of the lesson keeps the lines; clearing the pupil's work takes them away and undo brings them back.
        teacher.evaluate("raw=>mb336Packages.updateLesson(raw)", json.dumps(board(TASK)))
        teacher.wait_for_timeout(500)
        lines_are(teacher, [TASK, FIRST, "x=-3"])
        teacher.evaluate("void mbBoardPages.clearPupilWork()")
        teacher.locator("#mb-action-dialog button", has_text=re.compile("Очистити|Так|OK|Гаразд|Продовжити")).last.click()
        lines_are(teacher, [TASK])
        lines_are(again, [TASK])
        teacher.keyboard.press("Control+z")
        lines_are(again, [TASK, FIRST, "x=-3"])
        print("PASS updating keeps the lines, clearing removes them", flush=True)

        # Roots, an inequality and a system, typed with the keys of the window on the locked page.
        def key(name):
            again.click(f'#mb-steps button[aria-label="{name}"]')

        for name, task, typed, wanted, done in (
            ("root", "√12+√27", [["2", "Квадратний корінь", "3", "→", "+3", "Квадратний корінь", "3"], "5√3", "√39"], "task ok ok bad", ""),
            ("inequality", "x^2-5x+6>0", ["(x-2)(x-3)>0", ["x", "Менше", "2", "Або", "x", "Більше", "3"], "(-∞; 2)∪(3; +∞)"], "task ok ok ok", "Нерівність розв’язано"),
            ("system", "x+y=5; xy=6", ["y=5-x; x(5-x)=6", "x^2-5x+6=0", "(2; 3); (3; 2)"], "task ok ok ok", "Систему розв’язано"),
        ):
            assert teacher.evaluate("expr=>mb19.saveSteps({_id:2},{rows:[{expr}],hide:false})", task)
            lines_are(again, [task])
            open_card(again)
            again.wait_for_selector("#mb-steps[open]")
            for line in typed:
                if isinstance(line, str):
                    write_line(again, line)
                    continue
                for part in line:
                    if part == "→":
                        again.keyboard.press("ArrowRight")
                    elif len(part) > 2:
                        key(part)
                    else:
                        again.keyboard.type(part)
                again.click("#mb-steps [data-save]")
            assert marks(again) == wanted, (name, marks(again))
            assert done in again.inner_text("#mb-steps li:last-child")
            again.fill("#mb-steps .mbf-field input >> nth=0", typed[-1])
            shot(again, f"phone-window-{name}")
            again.fill("#mb-steps .mbf-field input >> nth=0", "")
            again.click('#mb-steps button[aria-label="Закрити"]')
            lines_are(teacher, json.loads(again.evaluate("JSON.stringify(JSON.parse(mb311RoomBoard.read()).pages[0].find(o=>o.kind==='steps113').steps113.rows.map(r=>r.expr))")))
            shot(again, f"phone-board-{name}")
            shot(teacher, f"teacher-{name}")
        print("PASS roots, inequalities and systems on a locked page", flush=True)

        # A card that the teacher locked itself is only to look at.
        call(action="lock-set", id=2, locked=True, base=call(action="board-read", **owner)["revision"], **owner)
        again.wait_for_function("mb314RoomLocks?.has(2)")
        open_card(again)
        again.wait_for_timeout(400)
        assert again.locator("#mb-steps[open]").count() == 0
        print("PASS a locked card stays locked", flush=True)
        assert not errors, errors
        browser.close()
    print("Solution line by line on a permanent board: OK")
finally:
    api.kill()
    server.shutdown()
