"""A lesson on a lasting board is watched again: by the pupil on a phone and by the teacher, against the real Worker code."""
import json
import math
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
broken = []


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
        if data["action"] in broken:
            broken.remove(data["action"])
            return r.fulfill(status=503, headers=headers, body='{"error":"held by the test"}')
        result = exchange(data)
        return r.fulfill(status=result["status"], headers=headers, body=json.dumps(result["body"]))
    return r.continue_() if url.startswith((base, "blob:")) else r.abort()


def pack(points):
    out, x, y = [], 0, 0
    for px, py in points:
        nx, ny = round(px * 100), round(py * 100)
        out += [nx - x, ny - y]
        x, y = nx, ny
    return " ".join(map(str, out))


def wave(number, x, y, width=160, color="#1d4ed8", kind="pen"):
    return {"_id": number, "type": kind, "color": color, "size": 3, "pts": pack([(x + i * width / 40, y + 12 * math.sin(i / 2)) for i in range(41)])}


def text(number, x, y, words):
    return {"_id": number, "type": "text", "a": {"x": x, "y": y}, "text": words, "color": "#111827", "size": 2, "fs": 26, "ff": "px \"Segoe UI\",sans-serif"}


def shot(page, name):
    if SHOTS:
        page.screenshot(path=f"{SHOTS}/{name}.png")


INK = """()=>{const c=document.querySelector('#mb-replay canvas'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let blue=0,red=0,green=0;
 for(let i=0;i<d.length;i+=4){if(d[i+2]>d[i]+90)blue++;if(d[i]>d[i+2]+90&&d[i]>d[i+1]+90)red++;if(d[i+1]>d[i]+90&&d[i+1]>d[i+2]+60)green++}return {blue,red,green}}"""


COVERED = """()=>{const seen=s=>[...document.querySelectorAll(s)].filter(e=>e.checkVisibility()&&e.getBoundingClientRect().width>3);
 const floats=seen('#mb311-sync-badge,#mb-room-participant button,#mb-room-places,body>#mb-room-access'),bars=seen('#mb18-page-pill,#page-strip,#view-controls,#mb19-quick-dock');
 const hit=(a,b)=>{const x=a.getBoundingClientRect(),y=b.getBoundingClientRect();return Math.min(x.right,y.right)-Math.max(x.left,y.left)>1&&Math.min(x.bottom,y.bottom)-Math.max(x.top,y.top)>1};
 return floats.flatMap((a,i)=>[...bars,...floats.slice(i+1)].filter(b=>hit(a,b)).map(b=>[a.id||a.textContent,b.id||b.textContent]))}"""


def replay(page, menu):
    """The replay is in a menu: «Урок» for the teacher, the menu of the board for a pupil."""
    page.wait_for_selector("#mb-replay-open", state="attached", timeout=15000)
    assert not page.locator("#mb-replay-open").is_visible()
    if not page.locator(f"#mb18-{menu}-btn").is_visible():
        page.click("#mb1708-toolbar [data-menu]")
    page.click(f"#mb18-{menu}-btn")
    page.locator("#mb-replay-open").wait_for()


def seek(page, part):
    page.evaluate("p=>{const s=document.querySelector('#mb-replay input');s.value=s.max*p;s.dispatchEvent(new Event('input',{bubbles:true}))}", part)
    page.wait_for_timeout(700)


errors = []
try:
    with sync_playwright() as pw:
        path = "/opt/pw-browsers/chromium"
        browser = pw.chromium.launch(**({"executable_path": path} if os.environ.get("MB_SANDBOX") and os.path.exists(path) else {}))
        room = call(action="lasting-open", teacherToken="fixture", sid="pupil-1")
        owner = {"room": room["room"], "token": room["token"]}
        guest = call(action="lasting-join", code=room["code"], name="Оля")
        seat = {"room": guest["room"], "token": guest["token"]}
        call(action="role-set", id=[m for m in call(action="status", **owner)["members"] if m["role"] != "owner"][0]["id"], role="editor", **owner)

        def member(token, role, width, height):
            phone = width < 500
            ctx = browser.new_context(viewport={"width": width, "height": height}, has_touch=phone, is_mobile=phone, service_workers="block", locale="uk-UA", timezone_id="Europe/Kyiv", device_scale_factor=2 if SHOTS else 1)
            ctx.set_default_timeout(12000)
            session = {"room": room["room"], "token": token, "role": role, "expires": room["expires"], "endpoint": API, "permanent": True, "invite": room["invite"], "code": room["code"], "joinCode": room["code"], "label": "Оля"}
            ctx.add_init_script("if(location.origin!=='null'&&!sessionStorage.getItem('mb310-room-session'))sessionStorage.setItem('mb310-room-session'," + json.dumps(json.dumps(session)) + ");window.WebSocket=undefined")
            ctx.route("**/*", route)
            page = ctx.new_page()
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"{base}/board.html?mbWorkspace={room['room'][:32]}&mbOnlineRoom={room['room']}", wait_until="domcontentloaded")
            page.wait_for_function("window.mb19?.selectTool&&!document.documentElement.classList.contains('mb18v11-starting')&&document.querySelector('#mb311-sync-badge')?.textContent.includes('Збережено')", timeout=20000)
            page.wait_for_timeout(1300)
            return page

        # Nothing to watch yet, so there is no button.
        teacher = member(room["token"], "owner", 1366, 768)
        assert teacher.locator("#mb-replay-open").count() == 0

        # A lesson of 20 minutes with every kind of step: writing, a figure, a photo, erasing, a second page.
        board = {"pi": 0, "pages": [[]], "imgs": {}}
        state = {"revision": call(action="board-read", **owner)["revision"], "clock": 0}

        def save(who=owner, wait=2000):
            # Open pages ask the server all the time; here once a minute keeps both people on the board.
            until = state["clock"] + wait
            while state["clock"] < until:
                state["clock"] = min(until, state["clock"] + 60000)
                exchange({"action": "fixture-clock", "ms": state["clock"]})
                for member_seat in (owner, seat):
                    call(action="board-read", known=state["revision"], packed=True, **member_seat)
            state["revision"] = call(action="board-write", base=state["revision"], raw=json.dumps(board), packed=True, **who)["revision"]

        page1 = board["pages"][0]
        page1.append(text(1, 120, 90, "Площа трикутника"))
        save()
        page1.append({"_id": 2, "type": "tri", "color": "#15803d", "size": 3, "a": {"x": 140, "y": 170}, "b": {"x": 420, "y": 370}})
        save()
        for n in range(6):
            page1.append(wave(10 + n, 480, 180 + n * 45))
            save(seat if n % 2 else owner)
        page1.append(wave(30, 480, 500, 300, "#dc2626"))
        save(wait=600000)
        del page1[-1]
        save()
        page1.append(wave(31, 2400, 1500, 300, "#dc2626"))
        save()
        picture = teacher.evaluate("(()=>{const c=document.createElement('canvas');c.width=300;c.height=200;const g=c.getContext('2d');g.fillStyle='#16a34a';g.fillRect(0,0,300,200);return c.toDataURL()})()")
        board["pages"].append([{"_id": 40, "type": "img", "iid": "i40", "a": {"x": 100, "y": 100}, "b": {"x": 400, "y": 300}}])
        board["imgs"]["i40"] = picture
        save()
        board = json.loads(call(action="board-read", packed=True, **owner)["raw"])
        board["pages"][1].append(wave(41, 120, 360))
        save(wait=500000)

        # The pupil on a phone: the menu of the board, and the lesson plays.
        pupil = member(guest["token"], "editor", 390, 844)
        before = pupil.evaluate("mb311RoomBoard.read()")
        replay(pupil, "board")
        shot(pupil, "phone-button")
        pupil.locator("#mb-replay-open").click()
        pupil.locator("#mb-replay").get_by_label("Пауза").wait_for()
        assert pupil.locator("#mb-replay select option").count() == 1
        assert "хв" in pupil.locator("#mb-replay select").inner_text()
        assert not pupil.locator("#mb-replay").get_by_role("button", name="Видалити").is_visible()
        pupil.wait_for_function("(" + INK + ")().green>50")
        pupil.wait_for_timeout(2500)
        first = pupil.evaluate(INK)["blue"]
        pupil.wait_for_timeout(500)
        pupil.locator("#mb-replay").get_by_label("Пауза").click()
        pupil.wait_for_timeout(400)
        frozen = float(pupil.locator("#mb-replay input").input_value())
        shot(pupil, "phone")
        pupil.wait_for_timeout(400)
        assert float(pupil.locator("#mb-replay input").input_value()) == frozen, "pause holds the lesson"
        length = float(pupil.locator("#mb-replay input").get_attribute("max"))
        assert 10000 < length < 45000, ("pauses are cut", length)
        seek(pupil, 1)
        end = pupil.evaluate(INK)
        assert end["green"] > 5000 and end["blue"] > 200, ("second page with its photo", end)
        seek(pupil, 0)
        assert pupil.evaluate(INK)["blue"] == 0
        seek(pupil, .45)
        middle = pupil.evaluate(INK)
        assert middle["blue"] > first, (middle, first)
        cover = pupil.locator("#mb-replay").bounding_box()
        assert (cover["x"], cover["y"], cover["width"], cover["height"]) == (0, 0, 390, 844), cover
        for button in pupil.locator("#mb-replay button:visible").all():
            box = button.bounding_box()
            assert box["x"] >= 0 and box["x"] + box["width"] <= 390 and box["height"] >= 38, box

        # The board behind keeps receiving the lesson that is going on, and replay changes nothing on it.
        assert pupil.evaluate("mb311RoomBoard.read()") == before
        board["pages"][0].append(wave(60, 480, 460))
        save()
        pupil.wait_for_function("mb311RoomBoard.read().includes('\"_id\":60,')", timeout=15000)
        pupil.get_by_label("Закрити повтор").click()
        pupil.locator("#mb-replay").wait_for(state="detached")

        # The teacher: a failed connection offers another try; the red line far away is brought into view.
        teacher.wait_for_selector("#mb-replay-open", state="attached")
        shot(teacher, "desk-button")
        # The strip of pages below the board and the video panel beside it leave every floating button free.
        for who in (teacher, pupil):
            for step in ("[data-mb18-strip]", "#mb-livekit-open", "[data-mb18-strip]"):
                assert who.evaluate(COVERED) == [], who.evaluate(COVERED)
                who.evaluate("s=>[...document.querySelectorAll(s)].find(b=>b.checkVisibility())?.click()", step)
                who.wait_for_timeout(500)
            assert who.evaluate(COVERED) == [], who.evaluate(COVERED)
            who.evaluate("document.querySelector('#mb-livekit-panel [data-close]')?.click()")
        # The lesson on a shared board can be recorded: the teacher's button stands after «Учні» under the account button, as on their own board.
        record = teacher.locator("#mb-recorder")
        assert record.inner_text() == "Запис"
        people, left, tabs = [teacher.locator(x).bounding_box() for x in ("#mb-students-open", "#mb-recorder", "#mb709-board-tabs")]
        assert 0 <= left["x"] - people["x"] - people["width"] < 20 and left["y"] >= tabs["y"] and tabs["width"] - left["x"] - left["width"] < 20 and abs(left["y"] - people["y"]) < 3, (people, left, tabs)
        record.click()
        teacher.wait_for_function("document.querySelector('#mb-recorder').textContent.includes('Стоп 00:02')")
        with teacher.expect_download() as saved:
            record.click()
        assert os.path.getsize(saved.value.path()) > 10000
        assert not pupil.locator("#mb-recorder").is_visible()
        # A pupil who only watches finds the replay and the PDF in the same menu and nothing else there; a tap outside closes it.
        pupil_id = [m for m in call(action="status", **owner)["members"] if m["role"] != "owner"][0]["id"]
        call(action="role-set", id=pupil_id, role="viewer", **owner)
        watcher = member(guest["token"], "viewer", 1366, 768)
        replay(watcher, "board")
        assert watcher.locator("#mb18-board-pop button:visible").all_inner_texts() == ["Повтор уроку", "Експорт PDF"]
        shot(watcher, "watcher-menu")
        watcher.mouse.click(700, 500)
        assert not watcher.locator("#mb18-board-pop").is_visible()
        replay(watcher, "board")
        watcher.locator("#mb-replay-open").click()
        watcher.locator("#mb-replay").get_by_label("Пауза").wait_for()
        watcher.context.close()
        call(action="role-set", id=pupil_id, role="editor", **owner)
        replay(teacher, "lesson")
        shot(teacher, "desk-menu")
        broken.append("replay-read")
        teacher.locator("#mb-replay-open").click()
        teacher.locator("#mb-replay").get_by_role("button", name="Повторити").click()
        teacher.locator("#mb-replay").get_by_label("Пауза").click()
        red = 0
        for i in range(40, 90, 4):
            seek(teacher, i / 100)
            red = max(red, teacher.evaluate(INK)["red"])
            if red > 1300 and i > 60:
                break
        assert red > 1300, "writing outside of the view is followed"
        shot(teacher, "desk-follow")
        teacher.locator("#mb-replay").get_by_role("button", name="Уся сторінка").click()
        teacher.wait_for_timeout(900)
        shot(teacher, "desk-whole")
        seen = teacher.evaluate(INK)
        assert seen["red"] and seen["blue"], seen
        teacher.locator("#mb-replay").get_by_role("button", name="Уся сторінка").click()
        seek(teacher, .42)
        shot(teacher, "desk")
        teacher.keyboard.press("ArrowRight")
        moved = float(teacher.locator("#mb-replay input").input_value())
        teacher.wait_for_timeout(200)
        teacher.keyboard.press("ArrowRight")
        teacher.wait_for_timeout(200)
        assert float(teacher.locator("#mb-replay input").input_value()) > moved

        # A dark board is dark in the player too.
        teacher.evaluate("mb719ApplyTheme('dark')")
        seek(teacher, .45)
        assert "invert" in teacher.evaluate("document.querySelector('#mb-replay canvas').style.filter")
        shot(teacher, "desk-dark")
        teacher.evaluate("mb719ApplyTheme('light')")

        # Only the teacher deletes; without lessons the button goes away and the board stays.
        teacher.locator("#mb-replay").get_by_role("button", name="Видалити").click()
        teacher.locator("#mb-action-dialog").get_by_role("button", name="Підтвердити").or_(teacher.locator("#mb-action-dialog").get_by_role("button", name="Продовжити")).first.click()
        teacher.get_by_text("Збережених уроків ще немає.").wait_for()
        teacher.keyboard.press("Escape")
        teacher.wait_for_function("!document.querySelector('#mb-replay-open')", timeout=15000)
        assert teacher.evaluate("JSON.parse(mb311RoomBoard.read()).pages.flat().length") > 8

        # Lines written by hand with the real tools become a new lesson.
        teacher.evaluate("mb19.selectTool('pen')")
        box = teacher.locator("#c").bounding_box()
        teacher.mouse.move(box["x"] + 200, box["y"] + 430)
        teacher.mouse.down()
        teacher.mouse.move(box["x"] + 420, box["y"] + 450, steps=12)
        teacher.mouse.up()
        replay(teacher, "lesson")
        teacher.locator("#mb-replay-open").click()
        teacher.locator("#mb-replay").get_by_label("Відтворити").wait_for(timeout=15000)
        assert not errors, errors
        browser.close()
    print("A lesson is watched again on a phone and on a computer; the board behind goes on.")
finally:
    api.kill()
    server.shutdown()
