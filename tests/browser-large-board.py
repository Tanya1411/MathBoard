"""A shared board larger than the former 512 KB: photos, thousands of lines, an old copy and a full browser store."""
import base64
import hashlib
import json
import math
import os
import subprocess
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote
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
seen, during_photo, full = [], [], []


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
        seen.append((data["action"], len(r.request.post_data_buffer)))
        if data["action"] == "image-put" and during_photo:
            during_photo.pop()()
        if data["action"] == "board-write" and full:
            return r.fulfill(status=413, headers=headers, body=json.dumps({"error": "Lesson too large"}))
        result = exchange(data)
        return r.fulfill(status=result["status"], headers=headers, body=json.dumps(result["body"]))
    return r.continue_() if url.startswith((base, "blob:")) else r.abort()


SAVED = "document.querySelector('#mb311-sync-badge')?.textContent.includes('Збережено')"
PHOTOS = "JSON.parse(mb311RoomBoard.read()).pages.flat().filter(o=>o.type==='img').length"
COUNT = "JSON.parse(mb311RoomBoard.read()).pages.flat().length"


def wait(page, condition, timeout=20000):
    try:
        page.wait_for_function(condition, timeout=timeout)
    except Exception:
        print(page.evaluate("[document.querySelector('#mb311-sync-badge')?.title,document.querySelector('#msg')?.textContent,document.querySelector('#mb-action-dialog')?.textContent," + COUNT + "," + PHOTOS + "]"), seen[-8:], errors, flush=True)
        raise


def member(browser, room, token, role, before=""):
    ctx = browser.new_context(viewport={"width": 1180, "height": 820}, service_workers="block", locale="uk-UA", device_scale_factor=2 if SHOTS else 1)
    session = {"room": room["room"], "token": token, "role": role, "expires": room["expires"], "endpoint": API, **({"invite": room["invite"]} if role == "owner" else {})}
    ctx.add_init_script("if(location.origin!=='null'&&!sessionStorage.getItem('mb310-room-session')){sessionStorage.setItem('mb310-room-session'," + json.dumps(json.dumps(session)) + ");" + before + "}window.WebSocket=undefined")
    ctx.route("**/*", route)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    visit(page, room)
    return page


def visit(page, room):
    page.goto(f"{base}/board.html?mbWorkspace={room['room'][:32]}&mbOnlineRoom={room['room']}", wait_until="domcontentloaded")
    page.wait_for_function("window.mb19?.selectTool&&!document.documentElement.classList.contains('mb18v11-starting')&&" + SAVED, timeout=20000)
    page.wait_for_timeout(700)


def line(page, y):
    page.evaluate("mb19.selectTool('line')")
    box = page.locator("#c").bounding_box()
    page.mouse.move(box["x"] + 720, box["y"] + y)
    page.mouse.down()
    page.mouse.move(box["x"] + 820, box["y"] + y + 25, steps=4)
    page.mouse.up()


def pick(page, files):
    page.locator("#mb18-board-btn").click()
    with page.expect_file_chooser() as chooser:
        page.locator("#mb18-board-pop").locator("[data-file-row=open] button:visible").first.click()
    chooser.value.set_files(files)


def photo(page, seed, w=2000, h=1500):
    """A detailed picture: several megabytes as the camera would give it."""
    return base64.b64decode(page.evaluate("""([seed,w,h])=>{const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d'),d=g.createImageData(w,h);
      let s=seed;for(let i=0;i<d.data.length;i+=4){s=(s*1103515245+12345)&0x7fffffff;const n=s>>16&63;d.data[i]=seed*60%200+n;d.data[i+1]=(i/4%w)/w*190+n;d.data[i+2]=120+n;d.data[i+3]=255}
      g.putImageData(d,0,0);return c.toDataURL('image/jpeg',.95).split(',')[1]}""", [seed, w, h]))


def colour(page):
    return page.evaluate("""()=>{const o=JSON.parse(mb311RoomBoard.read()).pages[0].find(o=>o.type==='img'),q=mb311RoomBoard.cursorProject({page:0,x:(o.a.x+o.b.x)/2,y:(o.a.y+o.b.y)/2}),
      c=document.querySelector('#c'),k=c.width/c.getBoundingClientRect().width;return [...c.getContext('2d').getImageData(q.x*k,q.y*k,1,1).data]}""")


errors = []
try:
    with sync_playwright() as pw:
        path = "/opt/pw-browsers/chromium"
        browser = pw.chromium.launch(**({"executable_path": path} if os.environ.get("MB_SANDBOX") and os.path.exists(path) else {}))

        def new_room(raw):
            room = call(action="create", teacherToken="fixture")
            owner = {"room": room["room"], "token": room["token"]}
            call(action="board-write", **owner, base=0, raw=raw)
            guest = call(action="join", room=room["room"], token=room["invite"])
            pupil_id = next(m["id"] for m in call(action="status", **owner)["members"] if not m["me"])
            call(action="role-set", **owner, id=pupil_id, role="editor")
            return room, owner, guest

        blank = json.dumps({"pi": 0, "pages": [[]], "imgs": {}})
        room, owner, guest = new_room(blank)
        teacher, pupil = member(browser, room, room["token"], "owner"), member(browser, room, guest["token"], "editor")

        # 1. Photos far above the former limit. The pupil draws while the first one is on its way.
        shots = [{"name": f"Фото {i}.jpg", "mimeType": "image/jpeg", "buffer": photo(teacher, i)} for i in (1, 2, 3)]
        assert sum(len(s["buffer"]) for s in shots) > 3 * 1024 * 1024
        current = call(action="board-read", **owner)
        added = json.loads(current["raw"])
        added["pages"][0].append({"type": "line", "_id": 77, "a": {"x": 30, "y": 30}, "b": {"x": 90, "y": 40}, "color": "#111111", "size": 3})
        during_photo.append(lambda: call(action="board-write", room=room["room"], token=guest["token"], base=current["revision"], raw=json.dumps(added)))
        pick(teacher, shots)
        for page in (teacher, pupil):
            wait(page, PHOTOS + "===3&&" + COUNT + "===4", timeout=25000)
            wait(page, SAVED)
        assert not during_photo
        usage = call(action="fixture-usage", room=room["room"])
        assert usage["photos"] == 3 and usage["board"] < 5000, usage
        shared = pupil.evaluate("mb311RoomBoard.shared()")
        assert "data:image" not in shared and shared.count("mbimg:") == 3 and len(shared) < 5000
        wait(pupil, "mbRoomImages.refs(mb311RoomBoard.shared()).every(r=>mbRoomImages.peek(r))")
        pupil.wait_for_timeout(300)
        assert all(abs(a - b) < 12 for a, b in zip(colour(teacher), colour(pupil))) and colour(pupil)[:3] != [255, 255, 255], (colour(teacher), colour(pupil))
        if SHOTS:
            teacher.keyboard.press("Escape")
            pupil.screenshot(path=f"{SHOTS}/foto-na-spilnii-doshtsi.png")
        # The next line sends a small board, not the photos again.
        seen.clear()
        line(teacher, 560)
        wait(pupil, COUNT + "===5", timeout=9000)
        assert not [a for a, _ in seen if a.startswith("image")] and max(n for a, n in seen if a == "board-write") < 5000, seen
        # Undo and redo keep the photo; a saved file carries it inside.
        teacher.evaluate("document.querySelector('#undo').click()")
        wait(pupil, COUNT + "===4", timeout=9000)
        portable = teacher.evaluate("mb78CloudBoard.snapshot()")
        assert "mbimg:" not in portable and portable.count("data:image") == 3
        # A reload takes photos from this device.
        seen.clear()
        visit(pupil, room)
        wait(pupil, "mbRoomImages.refs(mb311RoomBoard.shared()).every(r=>mbRoomImages.peek(r))")
        assert not [a for a, _ in seen if a == "image-read"]
        print("PASS photos beside the board, a line drawn during the upload, undo, file and reload", flush=True)

        # 2. A browser without free space keeps the lesson going and opens cleanly next time.
        pupil.evaluate("""()=>{let part='x'.repeat(1<<20),i=0;while(part.length){try{localStorage.setItem('other-'+i++,part)}catch{part=part.slice(0,part.length>>1)}}}""")
        line(pupil, 520)
        wait(teacher, COUNT + "===5", timeout=9000)
        line(teacher, 480)
        wait(pupil, COUNT + "===6", timeout=9000)
        wait(pupil, SAVED)
        pupil.wait_for_timeout(500)
        visit(pupil, room)
        assert pupil.evaluate(COUNT) == 6
        print("PASS lesson goes on when the browser's own store is full", flush=True)
        teacher.context.close()
        pupil.context.close()

        # 3. Thousands of lines: eight times the former limit in the old form.
        strokes = [{"_id": i + 1, "type": "pen", "color": "#1d2433", "size": 2, "pts": [{"x": 60 + i % 60 * 17 + k * .377, "y": 40 + i // 60 * 9 + math.sin(k + i) * 3} for k in range(40)]} for i in range(3000)]
        old_form = json.dumps({"pi": 0, "pages": [strokes], "imgs": {}}, separators=(",", ":"))
        assert len(old_form) > 4 * 1024 * 1024
        room, owner, guest = new_room(blank)
        call(**{"action": "fixture-old-board"}, room=room["room"], revision=2, raw=old_form)
        teacher, pupil = member(browser, room, room["token"], "owner"), member(browser, room, guest["token"], "editor")
        assert teacher.evaluate(COUNT) == pupil.evaluate(COUNT) == 3000
        size = teacher.evaluate("mb311RoomBoard.shared().length")
        started = time.monotonic()
        line(teacher, 550)
        wait(pupil, COUNT + "===3001", timeout=15000)
        took = time.monotonic() - started
        wait(pupil, SAVED)
        sent = max(n for a, n in seen if a == "board-write")
        cost = teacher.evaluate("(()=>{const t=performance.now();for(let i=0;i<5;i++)mb311RoomBoard.shared();return (performance.now()-t)/5})()")
        print(f"PASS 3000 lines: {len(old_form) >> 10} KB before, {size >> 10} KB now, {sent >> 10} KB sent, shown to the pupil in {took:.1f} s, one reading {cost:.0f} ms", flush=True)
        assert size < 1536 * 1024 and sent < 1024 * 1024
        teacher.context.close()
        pupil.context.close()

        # 4. A board and a local copy left by the previous version open without a conflict.
        picture = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
        room, owner, guest = new_room(blank)
        content = {"pi": 0, "pages": [[{"type": "img", "iid": "i1", "a": {"x": 100, "y": 100}, "b": {"x": 200, "y": 200}, "_id": 1}, {"type": "pen", "color": "#111111", "size": 3, "pts": [{"x": 10.123456, "y": 20.5}, {"x": 90.98765, "y": 60}], "_id": 2}]],
                   "lessonV4": {"title": "Мій урок математики", "grade": "5–9 клас", "goal": "", "pages": [{"title": "Сторінка 1", "notes": ""}]}, "imgs": {"i1": picture}}
        raw = json.dumps(content, separators=(",", ":"), ensure_ascii=False)
        newer = json.loads(raw)
        newer["pages"][0].append({"type": "line", "a": {"x": 300, "y": 300}, "b": {"x": 400, "y": 330}, "color": "#111111", "size": 3, "_id": 3})
        call(**{"action": "fixture-old-board"}, room=room["room"], revision=4, raw=json.dumps(newer, separators=(",", ":"), ensure_ascii=False))
        copy = "localStorage.setItem('mathboard-v1:workspace:" + room["room"][:32] + "'," + json.dumps(raw) + ");sessionStorage.setItem('mb311-opened:" + room["room"] + "','3-" + hashlib.sha256(raw.encode()).hexdigest() + "');"
        pupil = member(browser, room, guest["token"], "editor", copy)
        assert pupil.evaluate(COUNT) == 3 and "mbimg:" in pupil.evaluate("mb311RoomBoard.shared()")
        line(pupil, 500)
        wait(pupil, COUNT + "===4&&" + SAVED)
        pupil.wait_for_timeout(800)
        assert len(json.loads(call(action="board-read", **owner)["raw"])["pages"][0]) == 4
        # An edited old copy still asks the person instead of losing the work.
        changed = raw.replace('"size":3', '"size":9')
        other = browser.new_context(viewport={"width": 1180, "height": 820}, service_workers="block", locale="uk-UA")
        other.route("**/*", route)
        session = {"room": room["room"], "token": guest["token"], "role": "editor", "expires": room["expires"], "endpoint": API}
        other.add_init_script("if(location.origin!=='null'){sessionStorage.setItem('mb310-room-session'," + json.dumps(json.dumps(session)) + ");" + copy.replace(json.dumps(raw), json.dumps(changed)) + "}window.WebSocket=undefined")
        page = other.new_page()
        page.goto(f"{base}/board.html?mbWorkspace={room['room'][:32]}&mbOnlineRoom={room['room']}")
        wait(page, "document.querySelector('#mb311-sync-badge')?.textContent.includes('Оновіть дошку')", timeout=15000)
        # It says in words that writing has stopped, does not take new writing, and one button leads to the teacher's board.
        stop = page.locator("#mb-room-stopped")
        stop.wait_for()
        assert "писати поки не можна" in stop.inner_text() and "Можна писати" not in page.inner_text("#mb311-sync-badge")
        count = page.evaluate(COUNT)
        line(page, 560)
        assert page.evaluate(COUNT) == count
        stop.get_by_role("button", name="Відкрити дошку вчителя").click()
        page.locator("#mb-action-dialog button[type=submit]").click()
        wait(page, "!document.querySelector('#mb-room-stopped')&&" + SAVED)
        assert page.evaluate(COUNT) == 4
        line(page, 560)
        wait(page, COUNT + "===5&&" + SAVED)
        print("PASS boards and local copies of the previous version", flush=True)
        # A full board says so on the board itself. The teacher can write to support, the pupil is sent to the teacher.
        room, owner, guest = new_room(blank)
        teacher = member(browser, room, room["token"], "owner")
        pupil = member(browser, room, guest["token"], "editor")
        full.append(True)
        for page, words, offers in ((teacher, "Дошка заповнена. Видаліть непотрібні сторінки", 1), (pupil, "Скажіть про це вчителю", 0)):
            line(page, 500)
            stop = page.locator("#mb-room-stopped[data-kind=full]")
            stop.wait_for()
            assert words in stop.inner_text() and stop.get_by_role("button", name="Написати в підтримку").count() == offers, stop.inner_text()
            if SHOTS:
                page.screenshot(path=f"{SHOTS}/povna-{offers}.png")
        teacher.locator("#mb-room-stopped button").click()
        assert "Дошка заповнена" in unquote(teacher.locator("#mb-action-dialog a").last.get_attribute("href"))
        teacher.locator("#mb-action-dialog .mb-action-close").click()
        # With room again the writing is saved and the message goes away.
        full.clear()
        line(teacher, 540)
        wait(teacher, "!document.querySelector('#mb-room-stopped')&&" + SAVED)
        print("PASS a full board says so and leads the teacher to support", flush=True)
        assert not errors, errors
        browser.close()
finally:
    api.kill()
    server.shutdown()
print("A shared board holds photos and thousands of lines.")
