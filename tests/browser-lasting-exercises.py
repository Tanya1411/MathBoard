"""Exercises on the lasting board of a pupil: a locked page, a closed stage, homework, coming back, a corrected lesson."""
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


def text(n, x, y, words, **more):
    return {"_id": n, "type": "text", "a": {"x": x, "y": y}, "text": words, "fs": 26, "color": "#172033", **more}


def telegram(**data):
    return exchange({"action": "fixture-telegram", **data})["body"]


def wait_for(ready, page, seconds=12):
    for _ in range(seconds * 10):
        if ready():
            return
        page.wait_for_timeout(100)
    raise AssertionError("not in time")


def write(page, dy=0):
    page.evaluate("mb19.selectTool('pen')")
    box = page.locator("#c").bounding_box()
    page.mouse.move(box["x"] + 90, box["y"] + 230 + dy)
    page.mouse.down()
    page.mouse.move(box["x"] + 170, box["y"] + 240 + dy, steps=8)
    page.mouse.up()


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


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        room = call(action="lasting-open", teacherToken="fixture", sid="s1")
        owner = {"room": room["room"], "token": room["token"]}
        start = call(action="board-read", **owner)
        # A lesson as in the course: the pupil may not change its page, and the homework is not open yet.
        shut = {"lessonStage": "h1", "teacherOnly": "h1"}
        order = {"_id": 3, "type": "model", "kind": "order-steps", "orderTask": "cancel-common", "orderRows": [2, 3, 1], "orderChecked": False, "a": {"x": 40, "y": 700}, "b": {"x": 520, "y": 1080}, "color": "#1d4ed8", "size": 2, **shut}
        find = {"_id": 4, "type": "model", "kind": "find-error", "errorTask": "fraction-add", "errorPicks": [], "a": {"x": 40, "y": 1110}, "b": {"x": 500, "y": 1510}, "color": "#1d4ed8", "size": 2, **shut}
        lesson = {"pi": 0, "pages": [[text(1, 60, 60, "Розминка"), text(2, 60, 650, "Домашнє завдання", **shut), order, find]], "lessonV4": {"title": "", "grade": "", "goal": "", "pages": [
            {"title": "Урок 3. Дроби", "notes": "", "studentLocked": True, "blocks": [{"name": "Домашнє завдання", "x": 0, "y": 600, "w": 900, "h": 930, "stage": "h1"}]}]}}
        call(action="board-write", base=start["revision"], raw=json.dumps(lesson), **owner)
        kid = call(action="lasting-join", code=room["code"], name="Андрій")
        pending = next(m for m in call(action="status", **owner)["members"] if m["role"] == "pending")
        call(action="role-set", id=pending["id"], role="editor", **owner)
        teacher = member(browser, room, room["token"], "owner", viewport={"width": 1500, "height": 850})
        small = dict(viewport={"width": 360, "height": 740}, has_touch=True, is_mobile=True)
        phone = member(browser, room, kid["token"], "editor", **small)
        assert thing(phone, "order-steps") is None and thing(phone, "find-error") is None, "a closed stage keeps its exercises"

        opened = stored()
        for o in opened["pages"][0]:
            o.pop("teacherOnly", None)
        call(action="board-write", base=call(action="board-read", **owner)["revision"], raw=json.dumps(opened), **owner)
        wait_for(lambda: thing(phone, "order-steps") is not None, phone)
        phone.locator("#mb-homework-go").tap()
        done = phone.locator("#mb-homework-done")
        done.wait_for()
        still(phone)
        shot(phone, "lasting-order")

        # The page is locked, yet the pupil answers. The exercise itself stays in its place.
        # A wrong order that was checked is remembered also after it is corrected.
        phone.touchscreen.tap(*order_spot(phone, "check"))
        wait_for(lambda: thing(None, "order-steps").get("orderMissed") is True, phone)
        (x, y), (_, top) = order_spot(phone, 1), order_spot(phone, 2)
        drag(phone, (x, y), (x, top - 8))
        wait_for(lambda: thing(None, "order-steps")["orderRows"] == [1, 2, 3], phone)
        phone.touchscreen.tap(*order_spot(phone, "check"))
        wait_for(lambda: thing(None, "order-steps")["orderChecked"] is True, phone)
        shot(phone, "lasting-order-done")
        x, y = phone.evaluate("""o=>{const v=mb311RoomBoard.presentationView(),r=document.querySelector('#c').getBoundingClientRect(),z=r.width/v.w;
          return [r.left+(o.a.x+60-v.x)*z+r.width/2,r.top+(o.a.y+18-v.y)*z+r.height/2]}""", thing(phone, "order-steps"))
        phone.evaluate("mb19.selectTool('select')")
        drag(phone, (x, y), (x + 60, y + 40))
        phone.wait_for_timeout(600)
        assert thing(phone, "order-steps")["a"] == order["a"] == thing(None, "order-steps")["a"], "the exercise does not move"

        # The work is not empty, so it is handed in without a question.
        done.tap()
        wait_for(lambda: done.inner_text() == "✓ Здано", phone)

        # After coming back the answers are there, and the other exercise goes on.
        phone.context.close()
        phone = member(browser, room, kid["token"], "editor", **small)
        wait_for(lambda: thing(phone, "order-steps") is not None, phone)
        again = thing(phone, "order-steps")
        assert again["orderRows"] == [1, 2, 3] and again["orderChecked"] is True
        still(phone)
        phone.evaluate("mbBoardPages.showBlock({x:0,y:1100,w:560,h:420})")
        still(phone)
        phone.touchscreen.tap(*error_spot(phone, 1))
        wait_for(lambda: thing(None, "find-error")["errorPicks"] == [1], phone)
        wait_for(lambda: thing(teacher, "find-error")["errorPicks"] == [1], teacher)
        shot(phone, "lasting-error")
        print("PASS a pupil answers on a locked page of a lasting board, hands in and comes back", flush=True)

        # A corrected file of the lesson keeps the answers; clearing the pupil's work starts the exercises again.
        fixed = json.loads(json.dumps(lesson))
        for o in fixed["pages"][0]:
            o["_id"] += 500
        fixed["pages"][0][0]["text"] = "Розминка, нова"
        teacher.evaluate("raw=>{mb54Board.openFiles([new File([raw],'Урок.json',{type:'application/json'})])}", json.dumps(fixed))
        ask = teacher.locator("#mb-action-dialog")
        ask.get_by_role("button", name="Оновити завдання").click()
        wait_for(lambda: any(o.get("text") == "Розминка, нова" for o in stored()["pages"][0]), teacher)
        assert thing(None, "order-steps")["orderRows"] == [1, 2, 3] and thing(None, "order-steps")["orderChecked"] is True
        assert thing(None, "find-error")["errorPicks"] == [1]
        # The warm-up knows the topic of the mistake, although the pupil has no results of homework.
        assert thing(None, "order-steps")["orderMissed"] is True
        # The board opened from «Учні» is remembered in this browser under the pupil's entry.
        teacher.evaluate("room=>localStorage.setItem('mb-own-lasting-v1',JSON.stringify([{room,sid:'s1',label:'Андрій'}]))", room["room"])
        teacher.click("#mb-topic-tasks-btn")
        teacher.locator(".mbtt-warm").click()
        teacher.wait_for_function("mbTaskBoard.view().tasks.length===3")
        said = teacher.locator(".mbtt-status").inner_text()
        assert "Андрій: Раціональні дроби (1 з 2). Враховано вправи з дошки." in said, said
        assert all(ref.startswith("8|Раціональні дроби|") for ref in teacher.evaluate("mbTaskBoard.view().tasks.map(t=>t.ref)"))
        shot(teacher, "lasting-warmup")
        print("PASS a mistake in an exercise gives a warm-up on its topic", flush=True)
        teacher.evaluate("void mbBoardPages.clearPupilWork()")
        ask.wait_for()
        assert "спочатку" in ask.inner_text()
        ask.locator("button").last.click()
        wait_for(lambda: thing(None, "find-error")["errorPicks"] == [], teacher)
        assert thing(None, "order-steps")["orderRows"][0] != 1 and not {"orderTouched", "orderMissed"} & set(thing(None, "order-steps"))
        print("PASS a corrected lesson keeps the answers, clearing starts them again", flush=True)
        assert not errors, errors
        browser.close()
    print("Exercises on a lasting board: OK")
finally:
    api.kill()
    server.shutdown()
