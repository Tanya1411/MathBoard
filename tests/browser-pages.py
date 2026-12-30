"""Closed pages, a protected task, blocks of a page, pages added from a file and the size of a formula, against the real Worker code."""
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


def task(n, text, y=90):
    return {"_id": n, "type": "text", "a": {"x": 80, "y": y}, "text": text, "fs": 26, "color": "#172033"}


def line(n, y, **more):
    return {"_id": n, "type": "pen", "color": "#172033", "size": 4, "pts": [{"x": 100 + i * 20, "y": y} for i in range(12)], **more}


def held(page):
    """The whole board as this browser holds it."""
    return page.evaluate("JSON.parse(mb78CloudBoard.snapshot())")


def stored(owner):
    return json.loads(call(action="board-read", **owner)["raw"])


def unpack(o):
    if not isinstance(o["pts"], str):
        return o["pts"]
    n, x, y, out = [int(v) for v in o["pts"].split()], 0, 0, []
    for dx, dy in zip(n[::2], n[1::2]):
        x, y = x + dx, y + dy
        out.append({"x": x / 100, "y": y / 100})
    return out


def go(page, n):
    # A person turns pages by hand: whoever has just touched the board is not taken back to the teacher.
    page.evaluate("n=>{window.dispatchEvent(new KeyboardEvent('keydown',{key:'Shift'}));mb311RoomBoard.goPage(n)}", n)
    page.wait_for_function("n=>mb311RoomBoard.cursorView().page===n", arg=n)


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


SECRET = "Наступна тема: теорема Вієта"
try:
    with sync_playwright() as pw:
        path = "/opt/pw-browsers/chromium"
        browser = pw.chromium.launch(**({"executable_path": path} if os.environ.get("MB_SANDBOX") and os.path.exists(path) else {}))
        room = call(action="create", teacherToken="fixture")
        owner = {"room": room["room"], "token": room["token"]}
        lesson = {
            "pi": 0,
            "pages": [[task(1, "Розв’яжіть рівняння"), line(2, 200)], [task(3, SECRET)], [task(4, "Підсумок")]],
            "lessonV4": {"title": "Рівняння", "grade": "8 клас", "goal": "", "pages": [{"title": "Вправи", "notes": "Нотатка вчителя: відповідь 7"}, {"title": "Урок 2", "notes": "Нотатка вчителя", "access": "closed"}, {"title": "Підсумок", "notes": ""}]},
        }
        call(action="board-write", base=0, raw=json.dumps(lesson), **owner)
        guest = call(action="join", room=room["room"], token=room["invite"])
        for m in call(action="status", **owner)["members"]:
            if m["role"] != "owner":
                call(action="role-set", id=m["id"], role="editor", **owner)
        teacher = member(browser, room, room["token"], "owner", viewport={"width": 1366, "height": 768})
        pupil = member(browser, room, guest["token"], "editor", viewport={"width": 1100, "height": 720})

        # A closed page: the pupil has its name and nothing else, whatever they open.
        go(pupil, 1)
        cover = pupil.locator("#mb-page-closed")
        cover.wait_for()
        assert "Урок 2" in cover.inner_text() and "Урок відкриє вчитель" in cover.inner_text()
        shot(pupil, "uchen-zakryta")
        for text in (json.dumps(held(pupil), ensure_ascii=False), pupil.evaluate("JSON.stringify({...localStorage})+document.body.innerText")):
            assert "Вієта" not in text and "Нотатка вчителя" not in text
        assert held(teacher)["pages"][1][0]["text"] == SECRET
        # The plan of the lesson has no field for notes at the pupil's.
        for page, visible in ((teacher, True), (pupil, False)):
            page.evaluate("document.querySelector('.lesson-plan-btn').click()")
            page.locator("#lesson-title-input").wait_for()
            assert page.locator("#lesson-notes-input").is_visible() == visible
            page.evaluate("document.querySelector('#lesson-setup-save').parentElement.querySelector('[data-close]').click()")
        go(teacher, 1)
        strip = teacher.locator("#mb-page-state")
        strip.wait_for()
        assert "Учень не бачить" in strip.inner_text() and teacher.locator("#mb-page-shut").count() == 1 and not pupil.locator("#mb-page-state").count()
        shot(teacher, "vchytel-zakryta")
        # The pupil writes on an open page; the closed one stays whole on the server.
        go(pupil, 2)
        cover.wait_for(state="detached")
        draw(pupil, "pen", 300)
        wait_for(lambda: len(stored(owner)["pages"][2]) == 2, pupil)
        assert stored(owner)["pages"][1][0]["text"] == SECRET
        assert [m["notes"] for m in stored(owner)["lessonV4"]["pages"]] == ["Нотатка вчителя: відповідь 7", "Нотатка вчителя", ""]
        go(pupil, 1)
        teacher.locator("#mb-page-state [data-open]").click()
        cover.wait_for(state="detached", timeout=10000)
        pupil.wait_for_function("t=>JSON.parse(mb311RoomBoard.read()).pages[1].some(o=>o.text===t)", arg=SECRET, timeout=10000)
        assert "access" not in stored(owner)["lessonV4"]["pages"][1]
        shot(pupil, "uchen-vidkryta")
        # And closed again; the card of the page says so and opens it.
        assert not strip.count() and not teacher.locator(".mb-page-lock").count(), "an open page needs no mark"
        teacher.click("#mb-page-blocks")
        teacher.get_by_label("Учень бачить цю сторінку").uncheck()
        teacher.keyboard.press("Escape")
        cover.wait_for(timeout=10000)
        assert "Вієта" not in json.dumps(held(pupil), ensure_ascii=False)
        print("PASS closed page", flush=True)

        # A protected page: the pupil writes beside the task and erases only their own.
        go(teacher, 0)
        go(pupil, 0)
        teacher.click("#mb-page-blocks")
        teacher.locator("#mb-page-menu label", has_text="не змінює завдання").click()
        pupil.wait_for_function("JSON.parse(mb311RoomBoard.read()).lessonV4.pages[0].studentLocked===true", timeout=10000)
        teacher.click("#mb-page-blocks")
        draw(pupil, "pen", 420)
        wait_for(lambda: len(stored(owner)["pages"][0]) == 3, pupil)
        assert stored(owner)["pages"][0][2]["studentWork"] is True
        draw(pupil, "eraser", 200)
        draw(pupil, "eraser", 420)
        pupil.wait_for_timeout(2500)
        now = {o["_id"]: o for o in stored(owner)["pages"][0]}
        assert now[1]["text"] == "Розв’яжіть рівняння" and now[2]["type"] == "pen", now
        for rub in (o for o in now.values() if o["type"] == "eraser"):
            assert 2 in rub.get("keepInkIds", []) or min(p["y"] for p in unpack(rub)) > 300, rub
        # Even a page that ignores the marks is refused by the server.
        seen = call(action="board-read", room=room["room"], token=guest["token"])
        forged = json.loads(seen["raw"])
        forged["pages"][0] = [o for o in forged["pages"][0] if o["_id"] != 1]
        assert exchange({"action": "board-write", "room": room["room"], "token": guest["token"], "base": seen["revision"], "raw": json.dumps(forged)})["status"] == 423
        assert "Вієта" not in seen["raw"]
        # The teacher edits the same task freely.
        teacher.evaluate("mb19.selectTool('select')")
        teacher.keyboard.press("Escape")
        draw(teacher, "pen", 500)
        wait_for(lambda: any(o["type"] == "pen" and o["pts"] and not o.get("studentWork") and o["_id"] not in (2,) for o in stored(owner)["pages"][0]), teacher)
        print("PASS protected task", flush=True)

        # Blocks: made from what is on the screen, renamed, opened by the teacher and by the pupil.
        teacher.evaluate("mb311RoomBoard.followView(0,{x:900,y:900,w:500,h:300})")
        teacher.click("#mb-page-blocks")
        teacher.click("#mb-page-menu [data-add]")
        name = teacher.locator("#mb-page-menu input[type=text]")
        assert name.input_value() == "Розминка"
        name.fill("Самостійно")
        name.press("Enter")
        teacher.locator("#mb-page-menu .go", has_text="Самостійно").wait_for()
        shot(teacher, "bloky")
        block = held(teacher)["lessonV4"]["pages"][0]["blocks"][0]
        assert abs(block["x"] + block["w"] / 2 - 900) < 2 and abs(block["y"] + block["h"] / 2 - 900) < 2, block
        teacher.evaluate("mb311RoomBoard.followView(0,{x:300,y:300,w:900,h:500})")
        pupil.wait_for_function("getComputedStyle(document.querySelector('#mb-page-blocks')).display!=='none'", timeout=10000)
        pupil.click("#mb-page-blocks")
        assert not pupil.locator("#mb-page-menu [data-add], #mb-page-menu input").count()
        pupil.locator("#mb-page-menu .go").click()
        pupil.wait_for_timeout(500)
        v = pupil.evaluate("mb311RoomBoard.presentationView()")
        assert v["x"] - v["w"] / 2 <= block["x"] and v["x"] + v["w"] / 2 >= block["x"] + block["w"] and v["y"] - v["h"] / 2 <= block["y"] and v["y"] + v["h"] / 2 >= block["y"] + block["h"], (v, block)
        # Another page and back: each person lands on the first block, wherever they looked before.
        for page in (teacher, pupil):
            page.evaluate("mb311RoomBoard.followView(0,{x:5000,y:5000,w:900,h:500})")
            go(page, 2)
            away = page.evaluate("mb311RoomBoard.presentationView()")
            assert abs(away["x"] - 5000) < 2, "a page without blocks keeps the view"
            go(page, 0)
            v = page.evaluate("mb311RoomBoard.presentationView()")
            assert abs(v["x"] - 900) < 40 and abs(v["y"] - 900) < 60, v
        if not teacher.locator("#mb-page-menu").count():
            teacher.click("#mb-page-blocks")

        # An explanation: the pupil goes to the block together with the teacher.
        pupil.evaluate("mb311RoomBoard.followView(0,{x:0,y:0,w:600,h:400})")
        call(action="mode-set", mode="demo", **owner)
        pupil.wait_for_timeout(2500)
        teacher.locator("#mb-page-menu .go").click()
        pupil.wait_for_function("Math.abs(mb311RoomBoard.presentationView().x-900)<40&&Math.abs(mb311RoomBoard.presentationView().y-900)<60", timeout=9000)
        call(action="mode-set", mode="edit", **owner)
        print("PASS blocks", flush=True)

        # Fourteen blocks on a small laptop: access, the last block and the button to add one are all within reach.
        teacher.set_viewport_size({"width": 1366, "height": 640})
        teacher.evaluate("""()=>{const l=JSON.parse(mb78CloudBoard.snapshot()).lessonV4.pages[0].blocks[0];
          mbBoardPages.setBlocks(0,Array.from({length:14},(_,i)=>({...l,name:'Блок '+(i+1)})))}""")
        teacher.wait_for_function("document.querySelectorAll('#mb-page-menu .go').length===14")
        seen_all = """()=>[...document.querySelectorAll('#mb-page-menu label,#mb-page-menu [data-all],#mb-page-menu [data-add]')].map(b=>{const r=b.getBoundingClientRect();
          return r.height>0&&b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))})"""
        assert teacher.evaluate(seen_all) == [True] * 5, teacher.evaluate(seen_all)
        last = teacher.locator("#mb-page-menu .go").last
        last.scroll_into_view_if_needed()
        shot(teacher, "bahato-blokiv")
        down = teacher.evaluate("document.querySelector('#mb-page-menu .list').scrollTop")
        assert down > 0 and teacher.evaluate(seen_all) == [True] * 5
        # A repaint with nothing new leaves the buttons alone, so a press under way is not lost.
        teacher.evaluate("()=>{window.keptRow=[...document.querySelectorAll('#mb-page-menu .go')].at(-1);window.dispatchEvent(new Event('mb-pages'))}")
        teacher.wait_for_timeout(200)
        assert teacher.evaluate("keptRow.isConnected"), "a repaint without changes keeps the buttons"
        # A real change redraws the list and keeps the place in it.
        teacher.evaluate("""()=>{const b=JSON.parse(mb78CloudBoard.snapshot()).lessonV4.pages[0].blocks;b[0].name='Початок';mbBoardPages.setBlocks(0,b)}""")
        teacher.wait_for_function("document.querySelector('#mb-page-menu .go').textContent==='Початок'")
        assert teacher.evaluate("document.querySelector('#mb-page-menu .list').scrollTop") == down, "a redraw keeps the place in the list"
        last.click()
        # On a phone held sideways nothing lies over the menu, and its last button can be scrolled to.
        teacher.set_viewport_size({"width": 750, "height": 342})
        teacher.wait_for_timeout(400)
        assert teacher.evaluate("""()=>{const m=document.querySelector('#mb-page-menu'),r=m.getBoundingClientRect();
          const at=[.05,.2,.35,.5,.65,.8,.95];return at.every(x=>at.every(y=>m.contains(document.elementFromPoint(r.left+r.width*x,r.top+r.height*y))))}"""), "something covers the menu"
        teacher.locator("#mb-page-menu [data-add]").click(trial=True)
        teacher.set_viewport_size({"width": 1366, "height": 768})

        # The next and the previous block without the menu, for both; the ends of the list have no way further.
        teacher.evaluate("""()=>{const l=JSON.parse(mb78CloudBoard.snapshot()).lessonV4.pages[0].blocks[0];
          mbBoardPages.setBlocks(0,['Розминка','Правило','Разом'].map((name,i)=>({...l,name,x:i*3000,y:100})))}""")
        teacher.click("#mb-page-blocks")
        pupil.wait_for_function("JSON.parse(mb311RoomBoard.read()).lessonV4.pages[0].blocks?.length===3", timeout=10000)
        for page in (teacher, pupil):
            go(page, 2)
            page.locator("#mb18-page-pill [data-step]").first.wait_for(state="hidden")  # no blocks, no buttons
            go(page, 0)
            back, ahead = page.locator("#mb18-page-pill [data-step='-1']"), page.locator("#mb18-page-pill [data-step='1']")
            ahead.and_(page.locator("[title*='Правило'],[aria-label*='Правило']")).wait_for()
            assert back.is_disabled()
            for n in (1, 2):
                ahead.click()
                page.wait_for_timeout(150)
                assert abs(page.evaluate("mb311RoomBoard.presentationView().x") - (n * 3000 + block["w"] / 2)) < 40
            assert ahead.is_disabled()
            back.click()
            page.wait_for_timeout(150)
            assert abs(page.evaluate("mb311RoomBoard.presentationView().x") - (3000 + block["w"] / 2)) < 40
        shot(teacher, "knopky-blokiv")
        # Panned by hand to the third block: the way back leads to the second one.
        teacher.evaluate("mb311RoomBoard.followView(0,{x:6100,y:200,w:600,h:300})")
        teacher.locator("#mb18-page-pill [data-step='-1'][title*='Правило'],#mb18-page-pill [data-step='-1'][aria-label*='Правило']").wait_for()
        print("PASS steps between blocks", flush=True)

        # An answer beside the task: only the teacher has it until they show it.
        for page in (teacher, pupil):
            go(page, 2)
            page.evaluate("mb311RoomBoard.followView(2,{x:400,y:300,w:800,h:600})")
        draw(teacher, "pen", 420)
        wait_for(lambda: len(stored(owner)["pages"][2]) == 3, teacher)
        teacher.evaluate("mb19.selectTool('select')")
        spot = "([x,y])=>{const v=mb311RoomBoard.cursorView(),p=mb311RoomBoard.cursorProject({page:2,x,y});return [v.left+p.x,v.top+p.y]}"
        teacher.mouse.click(*teacher.evaluate(spot, [220, 420]), button="right")
        teacher.get_by_role("menuitem", name="Бачить лише вчитель").or_(teacher.get_by_role("button", name="Бачить лише вчитель")).first.click()
        reveal = teacher.locator("#mb-teacher-only button")
        reveal.wait_for()
        shot(teacher, "lyshe-vchytel")
        pupil.wait_for_function("JSON.parse(mb311RoomBoard.read()).pages[2].length===2", timeout=10000)
        assert "teacherOnly" not in json.dumps(held(pupil))
        # Should one reach a pupil's board all the same, it is not drawn there.
        dark = pupil.evaluate("""()=>{const c=document.getElementById('c'),before=mb311RoomBoard.read(),count=()=>{const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;
            for(let i=0;i<d.length;i+=4)if(d[i+3]>200&&d[i]<40&&d[i+1]<40&&d[i+2]<40)n++;return n};
          const put=more=>{const d=JSON.parse(before);d.pages[2].push({_id:9001,type:'pen',color:'#000000',size:12,pts:[{x:200,y:300},{x:320,y:300},{x:440,y:300}],...more});if(!mb311RoomBoard.apply(JSON.stringify(d)))throw Error('not applied');return count()};
          const out=[count(),put({teacherOnly:'k'}),put({})];mb311RoomBoard.apply(before);return out}""")
        assert dark[0] == dark[1] < dark[2], dark
        teacher.keyboard.press("Control+z")
        teacher.wait_for_timeout(300)
        assert reveal.count(), "undo does not show the answer"
        assert not teacher.locator("#mb-page-state").count() and not pupil.locator("#mb-page-state").count()
        # The pupil's eraser over the place does not harm the hidden answer.
        draw(pupil, "eraser", 420)
        wait_for(lambda: any(o["type"] == "eraser" and o.get("keepInkIds") for o in stored(owner)["pages"][2]), pupil)
        reveal.click()
        pupil.wait_for_function("JSON.parse(mb311RoomBoard.read()).pages[2].filter(o=>o.type==='pen').length===2", timeout=10000)
        assert not reveal.count()
        print("PASS answers only the teacher sees", flush=True)

        # What the teacher has added in front of the pupil stays the teacher's when the pupil writes next.
        draw(pupil, "pen", 520)
        wait_for(lambda: len(stored(owner)["pages"][2]) == 5, pupil)
        assert [bool(o.get("studentWork")) for o in stored(owner)["pages"][2] if o["type"] == "pen"].count(False) == 1, stored(owner)["pages"][2]
        teacher.wait_for_function("JSON.parse(mb78CloudBoard.snapshot()).pages[2].length===5")
        # The pupil's writing goes, the task and the teacher's writing stay, and undo brings the writing back.
        teacher.click("#mb-page-blocks")
        teacher.locator("#mb-page-menu [data-clear]").click()
        teacher.locator("#mb-action-dialog button[type=submit]").click()
        wait_for(lambda: len(stored(owner)["pages"][2]) == 2, teacher)
        assert not any(o.get("studentWork") for o in stored(owner)["pages"][2])
        assert [o["type"] for o in stored(owner)["pages"][2]] == ["text", "pen"]
        pupil.wait_for_function("JSON.parse(mb311RoomBoard.read()).pages[2].length===2", timeout=10000)
        teacher.click("#mb-page-blocks")
        teacher.keyboard.press("Control+z")
        wait_for(lambda: len(stored(owner)["pages"][2]) == 5, teacher)
        print("PASS clearing only the pupil's work", flush=True)

        # Stages of the lesson: objects on one page are put together on the board and opened one after another.
        teacher.evaluate("mbBoardPages.setBlocks(2,[])")
        for page in (teacher, pupil):
            page.evaluate("mb311RoomBoard.followView(2,{x:400,y:1500,w:800,h:600})")
        before = len(stored(owner)["pages"][2])
        for y in (1300, 1500, 1700):
            draw(teacher, "pen", y)
        wait_for(lambda: len(stored(owner)["pages"][2]) == before + 3, teacher)
        action = lambda name: teacher.get_by_role("menuitem", name=name).or_(teacher.get_by_role("button", name=name)).first
        for y in (1300, 1500, 1700):
            teacher.evaluate("mb19.selectTool('select')")
            teacher.mouse.click(*teacher.evaluate(spot, [220, y]), button="right")
            action("Етап уроку").click()
            teacher.wait_for_timeout(300)
        # Every stage stands over the board by name, and the first closed one says what a tap does.
        tabs, ahead = teacher.locator("#mb-stages .list button"), teacher.locator("#mb-stages [data-next]")
        row = lambda: tabs.all_inner_texts()
        # The highlighted name is the stage the lesson is at, never the one to be opened next.
        current = lambda: teacher.locator("#mb-stages [aria-current]").all_inner_texts()
        assert row() == ["Відкрити: Розминка", "Правило", "Разом"] and not pupil.locator("#mb-stages").count(), row()
        pens = lambda page: [round(o["pts"][0]["y"]) for o in held(page)["pages"][2] if o["type"] == "pen" and o["pts"][0]["y"] > 1000]
        wait_for(lambda: pens(pupil) == [], pupil)
        names = lambda page: [b["name"] for b in held(page)["lessonV4"]["pages"][2].get("blocks", [])]
        assert names(teacher) == ["Розминка", "Правило", "Разом"] and names(pupil) == [], (names(teacher), names(pupil))
        shot(teacher, "etapy-zakryti")
        # What the teacher adds inside a closed stage stays with it and is not seen while it is written.
        draw(teacher, "pen", 1500, 150, 300)
        wait_for(lambda: len(stored(owner)["pages"][2]) == before + 4, teacher)
        assert stored(owner)["pages"][2][-1].get("lessonStage"), stored(owner)["pages"][2][-1]
        pupil.wait_for_timeout(800)
        assert pens(pupil) == []
        # So does what only begins there: it was hidden while it was being written.
        draw(teacher, "pen", 1500, 280, 700)
        wait_for(lambda: len(stored(owner)["pages"][2]) == before + 5, teacher)
        assert stored(owner)["pages"][2][-1].get("teacherOnly"), stored(owner)["pages"][2][-1]
        # One tap opens the next stage; the pupil sees it and works, and the stages ahead stay as they were.
        ahead.click()
        wait_for(lambda: len(pens(pupil)) == 1, pupil)
        assert row() == ["Розминка", "Відкрити: Правило", "Разом"], row()
        wait_for(lambda: current() == ["Розминка"], teacher)
        assert names(pupil) == ["Розминка"]
        # Opened too early: one tap closes it again, and the button is gone with the next step.
        again = teacher.locator("#mb-stages .again")
        again.click()
        wait_for(lambda: pens(pupil) == [] and names(pupil) == [], pupil)
        assert row() == ["Відкрити: Розминка", "Правило", "Разом"] and not again.is_visible(), row()
        ahead.click()
        wait_for(lambda: len(pens(pupil)) == 1, pupil)
        # The row takes its own place: nothing on the board is under it.
        strip, board = [teacher.locator(s).bounding_box() for s in ("#mb-stages", "#wrap")]
        assert strip["y"] + strip["height"] <= board["y"], (strip, board)
        # The save badge does not cover what the board says about it.
        said, badge = [teacher.locator(s).bounding_box() for s in ("#msg", "#mb311-sync-badge")]
        assert said["x"] + said["width"] < badge["x"] or said["y"] + said["height"] < badge["y"], (said, badge)
        # Undo does not take an open stage away from the pupil.
        teacher.evaluate("document.activeElement?.blur()")
        teacher.keyboard.press("Control+z")
        teacher.wait_for_timeout(1200)
        assert len(pens(pupil)) == 1 and row() == ["Розминка", "Відкрити: Правило", "Разом"]
        draw(pupil, "pen", 1380)
        wait_for(lambda: len(stored(owner)["pages"][2]) == before + 6, pupil)
        assert [b["name"] for b in stored(owner)["lessonV4"]["pages"][2]["blocks"]] == ["Розминка", "Правило", "Разом"]
        shot(teacher, "etapy-pershyi")
        shot(pupil, "etapy-uchen")
        # Out of order, by its name over the board.
        tabs.nth(2).click()
        wait_for(lambda: names(pupil) == ["Розминка", "Разом"], pupil)
        wait_for(lambda: current() == ["Разом"], teacher)
        ahead.click()
        wait_for(lambda: len(pens(pupil)) == 6, pupil)
        ahead.wait_for(state="detached")
        assert row() == ["Розминка", "Правило", "Разом"]
        # An open stage is a way back to it, for the teacher and the pupil.
        # The pupil has just been writing, and for a few seconds after that the board does not move under the hand.
        pupil.wait_for_timeout(4500)
        teacher.evaluate("mb311RoomBoard.followView(2,{x:9000,y:9000,w:800,h:600})")
        tabs.nth(0).click()
        for page in (teacher, pupil):
            wait_for(lambda: abs(page.evaluate("mb311RoomBoard.presentationView().y") - 1300) < 160, page)
        assert current() == ["Розминка"] and len(pens(pupil)) == 6
        # A stage far away comes to both screens when it opens.
        teacher.evaluate("mb311RoomBoard.followView(2,{x:9000,y:9000,w:800,h:600})")
        teacher.click("#mb-page-blocks")
        teacher.get_by_role("button", name="Учень бачить. Закрити: Правило").click()
        ahead.wait_for()
        wait_for(lambda: names(pupil) == ["Розминка", "Разом"], pupil)
        shot(teacher, "etapy-meniu")
        ahead.click()
        wait_for(lambda: abs(teacher.evaluate("mb311RoomBoard.presentationView().y") - 1500) < 120, teacher)
        # For the next lesson everything is closed again; the pupil's own writing stays.
        teacher.click("#mb-page-menu [data-stages]")
        wait_for(lambda: names(pupil) == [] and len(pens(pupil)) == 1, pupil)
        assert current() == []
        assert row() == ["Відкрити: Розминка", "Правило", "Разом"], row()
        # The order of the stages changes by dragging or with the arrow keys, and the room keeps it.
        order = lambda: [b["name"] for b in stored(owner)["lessonV4"]["pages"][2]["blocks"]]
        grips = [g.bounding_box() for g in teacher.locator("#mb-page-menu .grip").all()]
        x, tall = grips[2]["x"] + 10, grips[1]["y"] - grips[0]["y"]
        teacher.mouse.move(x, grips[2]["y"] + 10)
        teacher.mouse.down()
        teacher.mouse.move(x, grips[2]["y"] + 10 - tall, steps=4)
        teacher.mouse.move(x, grips[2]["y"] + 10 - 2 * tall, steps=4)
        shot(teacher, "etapy-poriadok")
        teacher.mouse.up()
        wait_for(lambda: order() == ["Разом", "Розминка", "Правило"], teacher)
        assert row() == ["Відкрити: Разом", "Розминка", "Правило"] and names(pupil) == []
        teacher.locator("#mb-page-menu .grip").first.press("ArrowDown")
        teacher.keyboard.press("ArrowDown")
        wait_for(lambda: order() == ["Розминка", "Правило", "Разом"], teacher)
        assert row() == ["Відкрити: Розминка", "Правило", "Разом"], row()
        teacher.keyboard.press("Escape")
        # The same in the row over the board: a double tap changes the name, dragging changes the order, and neither opens a stage.
        field = teacher.locator("#mb-stages input")
        tabs.nth(1).dblclick()
        field.fill("Теорема")
        field.press("Enter")
        wait_for(lambda: order() == ["Розминка", "Теорема", "Разом"], teacher)
        tabs.nth(2).dblclick()
        field.fill("Не те")
        field.press("Escape")
        field.wait_for(state="detached")
        first, last = [tabs.nth(k).bounding_box() for k in (0, 2)]
        teacher.mouse.move(last["x"] + 20, last["y"] + 12)
        teacher.mouse.down()
        teacher.mouse.move(first["x"] + 60, first["y"] + 12, steps=6)
        teacher.mouse.move(first["x"] + 10, first["y"] + 12, steps=4)
        shot(teacher, "etapy-riadok")
        teacher.mouse.up()
        wait_for(lambda: order() == ["Разом", "Розминка", "Теорема"], teacher)
        tabs.first.press("Shift+ArrowRight")
        teacher.keyboard.press("Shift+ArrowRight")
        wait_for(lambda: order() == ["Розминка", "Теорема", "Разом"], teacher)
        # A name still being written is kept when the teacher goes back to the board.
        teacher.evaluate("mb19.selectTool('select')")
        tabs.nth(1).dblclick()
        field.fill("Правило")
        teacher.mouse.click(*teacher.evaluate(spot, [700, 1400]))
        wait_for(lambda: order() == ["Розминка", "Правило", "Разом"], teacher)
        teacher.wait_for_timeout(600)
        assert row() == ["Відкрити: Розминка", "Правило", "Разом"] and names(pupil) == [], row()
        teacher.evaluate("mb311RoomBoard.followView(2,{x:400,y:300,w:800,h:600})")
        # Several objects are put together with one tap on the button beside them.
        for y in (2600, 2700):
            teacher.evaluate("mb311RoomBoard.followView(2,{x:400,y:2650,w:800,h:600})")
            draw(teacher, "pen", y)
        teacher.evaluate("mb19.selectTool('select')")
        teacher.wait_for_timeout(500)
        start, end = teacher.evaluate(spot, [60, 2560]), teacher.evaluate(spot, [380, 2740])
        teacher.mouse.move(*start)
        teacher.mouse.down()
        teacher.mouse.move(*end, steps=8)
        teacher.mouse.up()
        teacher.click("#mb-make-stage")
        wait_for(lambda: len({o.get("lessonStage") for o in stored(owner)["pages"][2][-2:]} - {None}) == 1, teacher)
        assert tabs.count() == 4 and not teacher.locator("#mb-make-stage").count()
        print("PASS stages of a lesson on one page", flush=True)
        go(teacher, 0)

        # Pages from a file join the end of a shared board; the pupil's writing stays.
        photo = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
        more = {"pi": 0, "pages": [[task(1, "Новий урок"), {"_id": 2, "type": "img", "iid": "i1", "a": {"x": 50, "y": 50}, "b": {"x": 90, "y": 90}}], [task(3, "Ще сторінка")]], "imgs": {"i1": photo},
                "lessonV4": {"title": "Файл", "grade": "", "goal": "", "pages": [{"title": "Сторінка 1", "notes": ""}, {"title": "Контрольна", "notes": "", "access": "closed", "blocks": [{"name": "Разом", "x": 0, "y": 0, "w": 400, "h": 300}]}]}}
        before = stored(owner)
        pupil.wait_for_timeout(1000)
        open_lesson(pupil, more)
        pupil.wait_for_timeout(1000)
        assert len(held(pupil)["pages"]) == 3, "only the teacher opens a lesson on a shared board"
        pupil.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())")
        teacher.keyboard.press("Escape")
        open_lesson(teacher, more)
        ask = teacher.locator("#mb-action-dialog")
        ask.wait_for()
        shot(teacher, "vidkryty")
        ask.get_by_role("button", name="Додати в кінець").click()
        wait_for(lambda: len(stored(owner)["pages"]) == 5, teacher)
        after = stored(owner)
        ids = [o["_id"] for p in after["pages"] for o in p]
        assert len(ids) == len(set(ids))
        for a, b in zip(before["pages"], after["pages"]):
            assert [o["_id"] for o in a] == [o["_id"] for o in b]
        assert [p["title"] for p in after["lessonV4"]["pages"]][3:] == ["Сторінка 4", "Контрольна"]
        assert after["lessonV4"]["pages"][4]["access"] == "closed" and after["lessonV4"]["pages"][4]["blocks"]
        assert after["pages"][3][1]["iid"] in after["imgs"]
        pupil.wait_for_function("JSON.parse(mb311RoomBoard.read()).pages.length===5", timeout=10000)
        assert not held(pupil)["pages"][4] and held(pupil)["pages"][3]
        assert teacher.evaluate("mb311RoomBoard.cursorView().page") == 3
        print("PASS pages from a file on a shared board", flush=True)

        # A personal board: undo takes the added pages away; "replace" still replaces; a formula changes its size.
        ctx = browser.new_context(service_workers="block", locale="uk-UA", viewport={"width": 1366, "height": 768}, device_scale_factor=2 if SHOTS else 1)
        ctx.route("**/*", route)
        ctx.set_default_timeout(12000)
        own = ctx.new_page()
        own.on("pageerror", lambda e: errors.append(str(e)))
        own.goto(f"{base}/board.html", wait_until="domcontentloaded")
        own.wait_for_function("window.mb19?.selectTool&&window.mbBoardPages&&window.mb54Board")
        own.wait_for_timeout(1500)
        formula = {"_id": 7, "type": "formula", "color": "#172033", "size": 2, "a": {"x": 300, "y": 250}, "tree": [{"t": "f", "s": [[{"t": "c", "v": "1"}], [{"t": "c", "v": "2"}]]}, {"t": "c", "v": "+"}, {"t": "c", "v": "x"}]}
        open_lesson(own, {"pi": 0, "pages": [[formula]]})
        own.wait_for_function("JSON.parse(mb78CloudBoard.snapshot()).pages[0].length===1")
        assert not own.locator("#mb-action-dialog").count(), "an empty board is replaced without a question"
        open_lesson(own, more)
        own.locator("#mb-action-dialog").get_by_role("button", name="Додати в кінець").click()
        own.wait_for_function("JSON.parse(mb78CloudBoard.snapshot()).pages.length===3")
        assert held(own)["pages"][0][0]["type"] == "formula" and held(own)["pi"] == 1
        own.evaluate("document.activeElement?.blur()")
        own.keyboard.press("Control+z")
        own.wait_for_function("JSON.parse(mb78CloudBoard.snapshot()).pages.length===1")
        own.evaluate("mb19.selectTool('select')")
        at = own.evaluate("(()=>{const v=mb311RoomBoard.cursorView(),p=mb311RoomBoard.cursorProject({page:0,x:308,y:275});return [v.left+p.x,v.top+p.y]})()")
        own.mouse.click(*at)
        own.mouse.click(*at, button="right")
        own.get_by_role("menuitem", name="Властивості").or_(own.get_by_role("button", name="Властивості")).first.click()
        own.locator("#mb19-ctx-bar button", has_text="A+").click()
        own.wait_for_function("JSON.parse(mb78CloudBoard.snapshot()).pages[0][0].fs===32")
        own.locator("#object-inspector [data-prop=fs]").wait_for()
        shot(own, "formula")
        # The corner of the frame does the same as the buttons.
        corner = own.evaluate("(()=>{const v=mb311RoomBoard.cursorView(),p=mb311RoomBoard.cursorProject({page:0,x:300,y:250});return [v.left+p.x-6,v.top+p.y-6]})()")
        own.mouse.move(*corner)
        own.mouse.down()
        own.mouse.move(corner[0] - 40, corner[1] - 40, steps=8)
        own.mouse.up()
        own.wait_for_timeout(300)
        grown = held(own)["pages"][0][0]
        assert 40 <= grown["fs"] <= 96 and grown["a"]["x"] < 290, grown
        shot(own, "formula-velyka")
        open_lesson(own, more)
        own.locator("#mb-action-dialog").get_by_role("button", name="Замінити дошку").click()
        own.wait_for_function("JSON.parse(mb78CloudBoard.snapshot()).pages.length===2")
        # On a personal board a stage is prepared: its name leads to it and opens nothing.
        prepared = task(1, "Готую вдома") | {"lessonStage": "s1", "teacherOnly": "s1"}
        second = task(2, "Далі") | {"a": {"x": 80, "y": 400}, "lessonStage": "s2", "teacherOnly": "s2"}
        open_lesson(own, {"pi": 0, "pages": [[prepared, second]], "lessonV4": {"title": "Удома", "grade": "", "goal": "", "pages": [{"title": "Етапи", "notes": "", "blocks": [{"name": "Правило", "x": 0, "y": 0, "w": 300, "h": 120, "stage": "s1"}, {"name": "Практика", "x": 0, "y": 350, "w": 300, "h": 120, "stage": "s2", "minutes": 15}]}]}})
        own.locator("#mb-action-dialog").get_by_role("button", name="Замінити дошку").click()
        lone = own.locator("#mb-stages .list button")
        lone.first.wait_for()
        assert lone.all_inner_texts() == ["Правило", "Практика"], lone.all_inner_texts()
        # The running timer goes along to the stage, and the time of the one before stays with it.
        own.evaluate("mb169.toggleDock()")
        dock = own.locator("#mb169-dock")
        dock.locator("[data-toggle]").click()
        own.wait_for_timeout(1300)
        lone.last.click()
        own.wait_for_function("document.querySelector('#mb169-dock').textContent.includes('2 / 2 · Практика')")
        assert dock.locator("[data-clock]").inner_text().startswith(("15:00", "14:5")) and dock.locator("[data-toggle]").inner_text() == "Ⅱ"
        lone = lone.first
        lone.click()
        own.wait_for_function("document.querySelector('#mb169-dock').textContent.includes('1 / 2 · Правило')")
        assert dock.locator("[data-clock]").inner_text().startswith("4:")
        own.wait_for_timeout(300)
        assert held(own)["pages"][0][0].get("teacherOnly") and lone.get_attribute("data-closed") is not None
        print("PASS personal board: added pages, undo, replacing, formula size", flush=True)
        browser.close()
    assert not errors, errors
finally:
    api.kill()
    server.shutdown()
