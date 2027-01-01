"""The map of progress of a pupil: lessons put away and on the board, topics, cards, and what is not known. The real Worker code runs in memory."""
import base64
import json
import os
import subprocess
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
import slash_check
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
files, sent, broken = [], [], set()


def exchange(data):
    api.stdin.write(json.dumps(data) + "\n")
    api.stdin.flush()
    return json.loads(api.stdout.readline())


def google(r):
    """The teacher's Drive with one file of pupils."""
    url, method = r.request.url, r.request.method
    cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*"}
    data = {}
    if "/about?" in url:
        data = {"user": {"permissionId": "teacher"}}
    elif "/upload/" in url and method == "POST" and "students-v1" in (r.request.post_data or ""):
        files.append(r.request.post_data.split("\r\n\r\n")[2].split("\r\n--")[0])
        data = {"id": "file0"}
    elif "/upload/" in url and method == "PATCH":
        files[0] = r.request.post_data
        data = {"id": "file0"}
    elif "alt=media" in url and files:
        return r.fulfill(status=200, headers=cors, body=files[0])
    elif "students-v1" in url:
        data = {"files": [{"id": "file0", "name": "x"}] if files else []}
    return r.fulfill(status=200, headers=cors, content_type="application/json", body=json.dumps(data))


def route(r):
    url = r.request.url
    if url.endswith("/rooms-config.js"):
        return r.fulfill(content_type="application/javascript", body="window.MB_ROOMS_CONFIG={endpoint:" + json.dumps(API) + "};")
    if url.startswith(API + "/api/rooms"):
        headers = {"Access-Control-Allow-Origin": base, "Access-Control-Allow-Methods": "POST,OPTIONS", "Access-Control-Allow-Headers": "content-type,x-requested-with", "Content-Type": "application/json"}
        if r.request.method == "OPTIONS":
            return r.fulfill(status=204, headers=headers, body="")
        sent.append(request_json(r.request))
        if sent[-1]["action"] in broken:
            return r.fulfill(status=503, headers=headers, body="{}")
        result = exchange(request_json(r.request))
        return r.fulfill(status=result["status"], headers=headers, body=json.dumps(result["body"]))
    if url.startswith("https://www.googleapis.com/"):
        return google(r)
    return r.continue_() if url.startswith((base, "blob:")) else r.abort()


def shot(page, name):
    if SHOTS:
        page.wait_for_timeout(300)
        page.screenshot(path=f"{SHOTS}/{name}.png")


READY = "document.documentElement.dataset.mbStartup==='ready'&&window.mb142&&window.mbStudents&&window.mbHomework"
TEACHER = "if(location.origin!=='null'&&!sessionStorage.fixtureOut)sessionStorage.setItem('mb-teacher-session-v1',JSON.stringify({endpoint:" + json.dumps(API) + ",teacherToken:'fixture',expires:Date.now()+3600000}))"
DRIVE = "window.mbUnifiedDrive.accept({accessToken:'x',subject:'teacher',expiresIn:3600})"


def ready(page):
    page.goto(base + "/board.html", wait_until="domcontentloaded")
    page.wait_for_function(READY, timeout=20000)
    page.wait_for_timeout(1000)


def drive(page):
    page.evaluate(DRIVE)
    page.wait_for_timeout(1200)


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        errors = []

        def context(width, height):
            ctx = browser.new_context(viewport={"width": width, "height": height}, has_touch=width < 500, is_mobile=width < 500, device_scale_factor=2 if SHOTS else 1, service_workers="block", locale="uk-UA", timezone_id="Europe/Kyiv")
            ctx.set_default_timeout(10000)
            ctx.route("**/*", route)
            ctx.on("weberror", lambda e: errors.append(str(e.error)))
            ctx.add_init_script(TEACHER)
            ctx.add_init_script(slash_check.WATCH)
            return ctx

        ctx = context(1366, 768)
        page = ctx.new_page()
        ready(page)
        page.evaluate("""()=>{const l=(id,sid,date)=>({id,t:1,sid,date,time:'10:00',min:60,price:0,topic:'',weekly:false,until:''}),p=(id,name,more={})=>({id,t:1,name,price:0,note:'мама 050',...more});
          localStorage.setItem('mathboard-students-v1:local',JSON.stringify({format:'MathBoard-students',version:1,students:[p('s1','Андрій'),p('s2','Софія'),p('g1','8-А',{board:true,members:[{sid:'s2',from:'2026-01-01'}]})],lessons:[l('l1','s1','2026-12-01'),l('l2','s1','2026-12-04')],payments:[]}))}""")
        ready(page)
        drive(page)
        box = page.locator("#mb-students")

        def card(target, name):
            target.evaluate("mbStudents.open()")
            win = target.locator("#mb-students")
            win.get_by_role("button", name="Учні та оплати").click()
            win.locator(".st-person", has_text=name).click()
            return win

        def show(target, name):
            win = card(target, name)
            win.get_by_role("button", name=f"Карта прогресу: {name}").click()
            win.locator(".pm-page").wait_for()
            return win

        def rows(win, section):
            return [t.replace("\n", " | ") for t in win.locator(f".pm-page section[aria-label='{section}'] li").all_inner_texts()]

        # Nothing has happened yet: the map praises nobody.
        show(page, "Андрій")
        text = box.locator(".pm-page").inner_text()
        assert "про теми судити рано" in text and "ще немає уроків" in text and "Засвоєно:" not in text.split("щонайменше")[0].rsplit("\n", 1)[0], text
        assert "050" not in text
        shot(page, "porozhnia")
        box.get_by_role("button", name="Назад").click()

        # Homework by topics; the results of Софія belong to her alone.
        page.evaluate("""async()=>{for(const [name,topics] of [['Андрій',{'Формули скороченого множення':[3,5],'Відсотки':[6,6]}],['Софія',{'Лінійні рівняння':[0,9]}]])await mbTeacher.call('homework-grade',{name,topics});
          const {key}=await mbTeacher.call('cards-link',{sid:'s1'});window.cardKey=key}""")
        ids = page.evaluate("mbFlashCards.decks.fractions.direct.slice(0,2).map(c=>c.id)")
        now = int(time.time() * 1000)
        synced = exchange({"action": "cards-sync", "key": page.evaluate("cardKey"), "cards": {ids[0]: [3, 1, now, 4, 0], ids[1]: [0, 1, now, 3, 2]}})
        assert synced["status"] == 200, synced

        box.get_by_role("button", name="Почати урок: Андрій").first.click()
        page.wait_for_url("**mbOnlineRoom=**")
        page.wait_for_function(READY, timeout=20000)
        page.wait_for_function("document.querySelector('#mb311-sync-badge')?.textContent.includes('Збережено')", timeout=20000)
        drive(page)
        room = json.loads(page.evaluate("sessionStorage.getItem('mb310-room-session')"))
        owner = {"room": room["room"], "token": room["token"]}
        text_at = lambda n, text, **more: {"_id": n, "type": "text", "a": {"x": 60, "y": 60 * (n % 100)}, "text": text, "fs": 26, "color": "#172033", **more}
        task = lambda n, reply: text_at(n, f"{n % 100}. 2 + 3 =", mbTask=n % 100, mbTaskKey=base64.b64encode(b"5").decode(), mbTaskRef="8|Раціональні дроби|0", mbTaskReply=reply)
        wrong = page.evaluate("(e=>[e.id,e.bad===1?2:1,e.skill])(mbFindError.exercises[0])")
        exercise = {"_id": 110, "type": "model", "kind": "find-error", "a": {"x": 900, "y": 100}, "b": {"x": 1300, "y": 400}, "errorTask": wrong[0], "errorPicks": [wrong[1]]}
        pages = [[text_at(101, "Правило"), task(102, "5"), task(103, "5"), exercise], [text_at(201, "Без записів")], [text_at(301, "Правило"), task(302, "5"), task(303, "6"), task(304, "")], [text_at(401, "Завдання")], [text_at(501, "Далі")]]
        titles = ["Раціональні дроби", "Дія a/b · c/d", "Скорочення дробів", "Додавання дробів", "Ділення дробів"]
        plan = [{"title": t, "notes": "", **({"access": "closed"} if i == 4 else {})} for i, t in enumerate(titles)]
        state = exchange({"action": "board-read", **owner})["body"]
        raw = json.dumps({"pi": 0, "pages": pages, "lessonV4": {"title": "", "grade": "", "goal": "", "pages": plan}})
        written = exchange({"action": "board-write", "base": state["revision"], "raw": raw, **owner})
        assert written["status"] == 200, written
        away = exchange({"action": "archive-put", "base": written["body"]["revision"], "pages": [0, 1], **owner})
        assert away["status"] == 200, away

        # Another window, so the board is read from the server. One lesson is put away with mistakes, one without any work.
        other = ctx.new_page()
        ready(other)
        drive(other)
        win = show(other, "Андрій")
        lessons, topics = rows(win, "Уроки"), rows(win, "Теми")
        print(*lessons, *topics, *rows(win, "Картки формул"), sep="\n")
        assert len(lessons) == 5 and "Пройдено, прибрано" in lessons[0] and "правильно 2 з 3" in lessons[0], lessons
        assert "записів учня немає" in lessons[1] and "правильно" not in lessons[1], lessons
        assert "Учень працює · правильно 1 з 2" in lessons[2] and "роботи учня ще немає" in lessons[3] and "Попереду" in lessons[4], lessons
        find = lambda title: next(t for t in topics if title in t)
        assert "3 з 4" in find("Раціональні дроби") or wrong[2] == "Раціональні дроби", topics
        assert "6 з 6" in find("Відсотки") and find("Відсотки").startswith("✓"), topics
        assert find("Формули скороченого множення").startswith("✗") and not any("Лінійні рівняння" in t for t in topics), topics
        assert "знає 1" in rows(win, "Картки формул")[0] and "плутає 1" in rows(win, "Картки формул")[0]
        assert win.locator(".pm-missing").count() == 0 and "050" not in win.locator(".pm-page").inner_text()
        assert not slash_check.slashes(other), slash_check.slashes(other)
        shot(other, "kompiuter")
        with other.expect_download() as saved:
            win.get_by_role("button", name="Зберегти картинку").click()
        file = Path(saved.value.path()).read_bytes()
        assert saved.value.suggested_filename.endswith(".png") and file[:4] == b"\x89PNG" and int.from_bytes(file[16:20], "big") == 1080
        assert not slash_check.slashes(other), slash_check.slashes(other)
        if SHOTS:
            Path(SHOTS, "kartynka.png").write_bytes(file)

        # Homework on the board: three right answers that the teacher has graded as well are three, not six.
        state = exchange({"action": "board-read", **owner})["body"]
        board = json.loads(state["raw"])
        sums = lambda n, reply: text_at(n, f"{n % 100}. 2 + 3 =", mbTask=n % 100, mbTaskKey=base64.b64encode(b"5").decode(), mbTaskRef="7|Лінійні рівняння|0", mbTaskReply=reply, lessonStage="h1")
        home = board["pages"][1]
        home += [sums(421, "5"), sums(422, "5"), {**sums(423, "5"), "mbTaskRef": "7|Степінь з натуральним показником|0"}]
        board["lessonV4"]["pages"][1]["blocks"] = [{"name": "Домашнє завдання", "stage": "h1", "x": 0, "y": 0, "w": 900, "h": 900}]
        written = exchange({"action": "board-write", "base": state["revision"], "raw": json.dumps(board), **owner})
        assert written["status"] == 200, written
        code = exchange({"action": "lasting-open", "teacherToken": "fixture", "sid": "s1"})["body"]["code"]
        pupil = exchange({"action": "lasting-join", "code": code, "person": {"name": "Андрій"}, "name": "Андрій"})["body"]
        members = exchange({"action": "status", **owner})["body"]["members"]
        asked = next(m for m in members if m["role"] == "pending")
        assert exchange({"action": "role-set", "id": asked["id"], "role": "editor", **owner})["status"] == 200
        me = {"room": pupil["room"], "token": pupil["token"]}

        def hand_in():
            done = exchange({"action": "work-submit", "key": "s:h1", **me})
            assert done["status"] == 200, done
            return other.evaluate("mbTeacher.call('lasting-handed',{}).then(d=>d.handed.at(-1).id)")

        def grade(work, result):
            other.evaluate("([work,topics])=>mbTeacher.call('homework-grade',{...(work?{work}:{}),name:'Андрій',topics})", [work, {"Лінійні рівняння": result}])
            win.get_by_role("button", name="Оновити").click()
            win.locator(".pm-page").wait_for()
            return next(t for t in rows(win, "Теми") if "Лінійні рівняння" in t), win.locator(".pm-page").inner_text()

        first = hand_in()
        row, text = grade(first, [2, 2])
        assert "2 з 2" in row and row.startswith("?") and "обережніший" not in text, row
        # Another topic of the same homework, which the grade does not name, still counts.
        assert any("Степінь з натуральним показником" in t and "1 з 1" in t for t in rows(win, "Теми")), rows(win, "Теми")
        # Changed and handed in again: the new grade replaces the old one.
        exchange({"action": "fixture-clock", "ms": 10000})
        state = exchange({"action": "board-read", **me})["body"]
        board = json.loads(state["raw"])
        board["pages"][1].append(text_at(430, "Виправлено", studentWork=True))
        written = exchange({"action": "board-write", "base": state["revision"], "raw": json.dumps(board), **me})
        assert written["status"] == 200, written
        second = hand_in()
        assert second != first
        row, text = grade(second, [1, 2])
        assert "1 з 2" in row and "обережніший" not in text, row
        # A grade that names no work may be about the same tasks: the map says so and takes the careful count.
        other.evaluate("mbTeacher.call('homework-grade',{name:'Андрій',topics:{'Степінь з натуральним показником':[4,4]}})")
        row, text = grade(second, [1, 2])
        assert "1 з 2" in row and any("Степінь з натуральним показником" in t and "4 з 4" in t for t in rows(win, "Теми")), rows(win, "Теми")
        assert "обережніший підрахунок: Степінь з натуральним показником" in text, text
        exchange({"action": "fixture-clock", "ms": 0})

        # What could not be loaded is named, on the picture too; the rest stays.
        broken.add("homework-list")
        win.get_by_role("button", name="Оновити").click()
        win.locator(".pm-missing").wait_for()
        assert "домашні роботи" in win.locator(".pm-missing").inner_text() and len(rows(win, "Уроки")) == 5
        broken.clear()

        # A pupil of a group: only own homework, and the map says what the board of a group cannot tell.
        win.get_by_role("button", name="Назад").click()
        win.locator(".st-person", has_text="8-А").click()
        assert win.get_by_role("button", name="Карта прогресу: 8-А").count() == 0
        win.locator(".st-person", has_text="Софія").click()
        win.get_by_role("button", name="Карта прогресу: Софія").click()
        win.locator(".pm-page").wait_for()
        text = win.locator(".pm-page").inner_text()
        assert "Лінійні рівняння" in text and "Відсотки" not in text and "З дошки групи враховано лише" in text and not win.locator(".pm-missing").count(), text
        other.close()

        phone = context(360, 740).new_page()
        ready(phone)
        drive(phone)
        win = show(phone, "Андрій")
        assert win.locator("[data-st-body]").evaluate("e=>e.scrollWidth<=e.clientWidth")
        shot(phone, "telefon")
        # Nothing was sent to anybody, and the map left nothing on the server.
        assert not [d["action"] for d in sent if d["action"].startswith("remind-") and d["action"] not in ("remind-read", "remind-plan")]
        assert not errors, errors
        browser.close()

finally:
    api.kill()
    server.shutdown()
