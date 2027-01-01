"""Exercises of the teacher: typed in the window, put on a lasting board with a locked page, answered by the pupil on a phone, changed by the teacher."""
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


def stored():
    return json.loads(call(action="board-read", **owner)["raw"])


def thing(page_or_none, kind):
    data = stored() if page_or_none is None else json.loads(page_or_none.evaluate("mb311RoomBoard.read()"))
    return next((o for p in data["pages"] for o in p if o.get("kind") == kind), None)


def order_spot(page, wanted):
    """A line (its grip) or a button of the exercise on the screen."""
    return page.evaluate("""([o,wanted])=>{const v=mb311RoomBoard.presentationView(),r=document.querySelector('#c').getBoundingClientRect(),z=r.width/v.w,
      box={x:o.a.x,y:o.a.y,w:o.b.x-o.a.x,h:o.b.y-o.a.y},c=document.createElement('canvas').getContext('2d'),all=[];
      for(let y=box.y;y<box.y+box.h;y+=2)for(let x=box.x;x<box.x+box.w;x+=6){const p=mbOrderSteps.partAt(c,o.orderTask,o.orderRows,o.orderChecked,box,{x,y},undefined);
       if(p&&(p.button===wanted||p.row===wanted&&p.mark))all.push([x,y])}
      const mid=i=>{const s=all.map(q=>q[i]);return (Math.min(...s)+Math.max(...s))/2};
      return [r.left+(mid(0)-v.x)*z+r.width/2,r.top+(mid(1)-v.y)*z+r.height/2]}""", [thing(page, "order-steps"), wanted])


def error_spot(page, n):
    return page.evaluate("""([o,n])=>{const v=mb311RoomBoard.presentationView(),r=document.querySelector('#c').getBoundingClientRect(),z=r.width/v.w,
      box={x:o.a.x,y:o.a.y,w:o.b.x-o.a.x,h:o.b.y-o.a.y},c=document.createElement('canvas').getContext('2d'),x=box.x+box.w*.3,ys=[];
      for(let y=box.y;y<box.y+box.h;y++)if(mbFindError.lineAt(c,o.errorTask,box,{x,y})?.n===n)ys.push(y);
      return [r.left+(x-v.x)*z+r.width/2,r.top+(ys[ys.length>>1]-v.y)*z+r.height/2]}""", [thing(page, "find-error"), n])


def drag(page, start, end):
    page.mouse.move(*start)
    page.mouse.down()
    page.mouse.move(*end, steps=8)
    page.mouse.up()


def still(page):
    before = None
    for _ in range(60):
        now = page.evaluate("JSON.stringify(mb311RoomBoard.presentationView())")
        if now == before:
            return
        before = now
        page.wait_for_timeout(200)


def type_line(page, field, value):
    field.locator("input").last.click()
    page.keyboard.type(value)


def press(page, button):
    """A button of an exercise on the board: partAt and lineAt tell where it is."""
    x, y = page.evaluate("""([o,wanted])=>{const v=mb311RoomBoard.presentationView(),r=document.querySelector('#c').getBoundingClientRect(),z=r.width/v.w,
      box={x:o.a.x,y:o.a.y,w:o.b.x-o.a.x,h:o.b.y-o.a.y},c=document.createElement('canvas').getContext('2d'),xs=[];
      const y=box.y+box.h*.03;for(let x=box.x;x<box.x+box.w;x+=3){const p=o.kind==='order-steps'?mbOrderSteps.partAt(c,o.orderTask,o.orderRows,o.orderChecked,box,{x,y},undefined,true)?.button:mbFindError.lineAt(c,o.errorTask,box,{x,y},undefined,true,true)?.edit&&'edit';if(p===wanted)xs.push(x)}
      return [r.left+(xs[xs.length>>1]-v.x)*z+r.width/2,r.top+(y-v.y)*z+r.height/2]}""", [next(o for o in json.loads(page.evaluate("mb311RoomBoard.read()"))["pages"][0] if o.get("kind") in ("order-steps", "find-error")), button])
    page.mouse.click(x, y)


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        room = call(action="lasting-open", teacherToken="fixture", sid="s1")
        owner = {"room": room["room"], "token": room["token"]}
        start = call(action="board-read", **owner)
        # The pages of the course are locked for pupils.
        lesson = {"pi": 0, "pages": [[]], "lessonV4": {"title": "", "grade": "", "goal": "", "pages": [{"title": "Урок 1", "notes": "", "studentLocked": True}]}}
        call(action="board-write", base=start["revision"], raw=json.dumps(lesson), **owner)
        kid = call(action="lasting-join", code=room["code"], name="Андрій")
        pending = next(m for m in call(action="status", **owner)["members"] if m["role"] == "pending")
        call(action="role-set", id=pending["id"], role="editor", **owner)
        teacher = member(browser, room, room["token"], "owner", viewport={"width": 1500, "height": 850})
        phone = member(browser, room, kid["token"], "editor", viewport={"width": 360, "height": 740}, has_touch=True, is_mobile=True)

        # The teacher types a solution; a slash makes a bar, Enter makes the next line.
        teacher.click('#mb669-menu button[aria-label="Математика"]')
        teacher.click("text=Склади розв’язок >> visible=true")
        teacher.click("#mb-order-steps .mbfe-own")
        window = teacher.locator("#mb-own-exercise")
        field = lambda i: window.locator("li .mbf-field").nth(i)
        main = window.locator(".mboe-main")
        main.click()
        assert "Запишіть умову" in window.locator("[role=alert]").inner_text()
        type_line(teacher, window.locator(".mboe-form .mbf-field").first, "(x^2-9)/")
        teacher.keyboard.type("x^2+3x")
        assert window.locator(".mboe-form .mbf-part").count() == 1, "a fraction with a bar"
        field(0).locator("input").click()
        teacher.evaluate("""()=>{const data=new DataTransfer();data.setData('text','= ((x-3)(x+3))/(x(x+3))\\n= (x-3)/x\\n= 1-3/x');
          document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}))}""")
        teacher.wait_for_function("[...document.querySelectorAll('#mb-own-exercise li i')].filter(i=>i.textContent==='✓').length===3")
        assert window.locator("li").count() == 3, "the empty lines give way to the pasted ones"
        shot(teacher, "own-order-window")
        main.click()
        window.wait_for(state="hidden")
        wait_for(lambda: thing(phone, "order-steps") is not None, phone)
        task = thing(None, "order-steps")["orderTask"]
        assert task["given"] == "(x^2-9)/(x^2+3x)" and len(task["rows"]) == 3 and task["ask"] == "Спростити вираз", task
        still(teacher)
        shot(teacher, "own-order-board")

        # The pupil puts the lines in order on the locked page.
        o = thing(phone, "order-steps")
        phone.evaluate("o=>mbBoardPages.showBlock({x:o.a.x-10,y:o.a.y-10,w:o.b.x-o.a.x+20,h:o.b.y-o.a.y+20})", o)
        still(phone)
        shot(phone, "own-order-phone")
        for row in (1, 2):
            rows = thing(phone, "order-steps")["orderRows"]
            if rows[row - 1] != row:
                (x, y), (_, top) = order_spot(phone, row), order_spot(phone, rows[row - 1])
                drag(phone, (x, y), (x, top - 8))
                wait_for(lambda: thing(None, "order-steps")["orderRows"][row - 1] == row, phone)
        phone.touchscreen.tap(*order_spot(phone, "check"))
        wait_for(lambda: thing(None, "order-steps")["orderChecked"] is True, phone)
        wait_for(lambda: thing(teacher, "order-steps")["orderChecked"] is True, teacher)
        shot(phone, "own-order-phone-done")
        # The pencil is the teacher's alone.
        press(phone, "edit")
        phone.evaluate("mbOwnExercise.open()")
        phone.wait_for_timeout(300)
        assert phone.locator("#mb-own-exercise").count() == 0
        print("PASS a typed solution becomes an exercise, and the pupil answers it on a locked page", flush=True)

        # New words around the same lines keep the answer.
        press(teacher, "edit")
        window.wait_for()
        window.locator("textarea").fill("Спершу розкладаємо на множники.")
        window.locator("select").select_option("Раціональні дроби")
        main.click()
        wait_for(lambda: thing(None, "order-steps")["orderTask"]["why"] == "Спершу розкладаємо на множники.", teacher)
        now = thing(None, "order-steps")
        assert now["orderRows"] == [1, 2, 3] and now["orderChecked"] is True
        # The same solution with a slip becomes «Знайди помилку»; the board itself notices the line.
        press(teacher, "edit")
        window.wait_for()
        window.locator("input[value=error]").check()
        field(1).locator(".mbf-part input").first.fill("x+3")
        teacher.wait_for_function("document.querySelectorAll('#mb-own-exercise li')[1].hasAttribute('data-bad')")
        type_line(teacher, window.locator(".mboe-form>div>.mbf-field").last, "=(x-3)/")
        teacher.keyboard.type("x")
        teacher.wait_for_timeout(300)
        assert "помилок буде дві" in window.locator("[role=status]").inner_text()
        field(2).locator("input").first.fill("= 1+")
        teacher.wait_for_function("!document.querySelector('#mb-own-exercise [role=status]').textContent")
        shot(teacher, "own-error-window")
        # Typing here does not stop the shared board.
        assert teacher.evaluate("mb311RoomBoard.idle()") is True
        main.click()
        wait_for(lambda: thing(phone, "find-error") is not None, phone)
        now = thing(None, "find-error")
        assert now["errorTask"]["bad"] == 2 and now["errorTask"]["fix"] == "=(x-3)/x" and not [k for k in now if k.startswith("order")], now
        still(phone)
        for n in (1, 2):
            phone.touchscreen.tap(*error_spot(phone, n))
            wait_for(lambda: thing(None, "find-error")["errorPicks"] == list(range(1, n + 1)), phone)
        wait_for(lambda: thing(teacher, "find-error")["errorPicks"] == [1, 2], teacher)
        shot(phone, "own-error-phone")
        shot(teacher, "own-error-board")
        assert teacher.evaluate("mbExerciseTopics(mb311RoomBoard.read())") == {"Раціональні дроби": [0, 1]}
        assert teacher.evaluate("mb408Lesson.validate(mb311RoomBoard.read()).pages[0].find(o=>o.errorTask).errorTask.rows.length") == 3
        board_then = teacher.evaluate("mb311RoomBoard.read()")
        teacher.keyboard.press("Control+z")
        teacher.wait_for_timeout(200)
        # On the board of a group the room notes the first answer of each person; those to the old lines do not count any more.
        people = call(action="exercise-list", **owner)["people"]
        assert [p["name"] for p in people] == ["Андрій"] and len(people[0]["answers"]) == 2, people
        mine = teacher.evaluate("([raw,answers])=>mbExerciseTopicsOf(raw,answers)", [board_then, people[0]["answers"]])
        assert mine == {"Раціональні дроби": [0, 1]}, mine
        print("PASS the teacher changes the exercise, the mistake counts for its topic", flush=True)

        # Both exercises are at hand for another board; the window starts empty after an exercise is placed.
        teacher.evaluate("mbOwnExercise.open()")
        assert field(0).locator("input").input_value() == ""
        window.locator("summary").click()
        assert window.locator(".mboe-mine>div").count() == 3
        window.locator(".mboe-mine>div>button:first-child").last.click()
        assert window.locator("li").count() == 3
        window.locator(".mboe-mine .mboe-drop").last.click()
        assert window.locator(".mboe-mine>div").count() == 2
        teacher.set_viewport_size({"width": 390, "height": 800})
        teacher.wait_for_timeout(300)
        assert teacher.evaluate("(d=>d.scrollWidth<=d.clientWidth)(document.querySelector('#mb-own-exercise'))")
        window.locator("input[value=error]").check()
        shot(teacher, "own-window-phone")
        print("PASS own exercises are kept for the next lesson", flush=True)
        assert not errors, errors
        browser.close()
    print("Exercises of the teacher: OK")
finally:
    api.kill()
    server.shutdown()
