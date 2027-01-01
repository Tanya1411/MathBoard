"""The summary of a lesson for parents: proposed by the board, edited by the teacher, sent by the bot. The real Worker code runs in memory."""
import base64
import json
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
files, sent, opened = [], [], []


def exchange(data):
    api.stdin.write(json.dumps(data) + "\n")
    api.stdin.flush()
    return json.loads(api.stdout.readline())


def telegram(**data):
    return exchange({"action": "fixture-telegram", **data})["body"]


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
        result = exchange(request_json(r.request))
        return r.fulfill(status=result["status"], headers=headers, body=json.dumps(result["body"]))
    if url.startswith("https://www.googleapis.com/"):
        return google(r)
    if url.startswith("https://t.me/"):
        opened.append(url)
        return r.fulfill(content_type="text/html", body="Telegram")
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


def last(action):
    return [d for d in sent if d["action"] == action][-1]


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
            return ctx

        telegram()
        ctx = context(1366, 768)
        ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=base)
        page = ctx.new_page()
        ready(page)
        # A lesson that has begun a minute ago, whatever the clock says; the one before it was three days earlier.
        page.evaluate("""()=>{const pad=n=>String(n).padStart(2,'0'),d=new Date(Date.now()-60000),day=t=>t.getFullYear()+'-'+pad(t.getMonth()+1)+'-'+pad(t.getDate()),time=pad(d.getHours())+':'+pad(d.getMinutes());
          const l=(id,date)=>({id,t:1,sid:'s1',date,time,min:60,price:0,topic:'',weekly:false,until:''});
          localStorage.setItem('mathboard-students-v1:local',JSON.stringify({format:'MathBoard-students',version:1,students:[{id:'s1',t:1,name:'Андрій',price:0,note:''},{id:'s2',t:1,name:'Софія',price:0,note:''}],lessons:[l('l1',day(new Date(d-3*864e5))),l('l2',day(d))],payments:[]}))}""")
        ready(page)
        drive(page)

        # What the pupil has handed in since the last lesson. Софія's result must not get into the summary of Андрій.
        page.evaluate("""async()=>{for(const [name,topics] of [['Андрій',{'Формули скороченого множення':[3,5]}],['Софія',{'Відсотки':[0,9]}]])await mbTeacher.call('homework-grade',{name,topics})}""")
        page.click("#mb-students-open")
        box = page.locator("#mb-students")
        # On the pupil's own board the topic and the homework come from the open page.
        box.get_by_role("button", name="Почати урок: Андрій").first.click()
        page.wait_for_url("**mbOnlineRoom=**")
        page.wait_for_function(READY, timeout=20000)
        page.wait_for_function("document.querySelector('#mb311-sync-badge')?.textContent.includes('Збережено')", timeout=20000)
        drive(page)
        room = json.loads(page.evaluate("sessionStorage.getItem('mb310-room-session')"))
        owner = {"room": room["room"], "token": room["token"]}
        state = exchange({"action": "board-read", **owner})["body"]
        task = lambda n, reply: {"_id": n, "type": "text", "a": {"x": 60, "y": 100 * n}, "text": f"{n}. 2 + {n} =", "fs": 26, "color": "#172033", "mbTask": n, "mbTaskKey": base64.b64encode(str(2 + n).encode()).decode(), "mbTaskReply": reply}
        home = {"_id": 9, "type": "text", "a": {"x": 60, "y": 900}, "text": "№ 5", "fs": 26, "color": "#172033", "lessonStage": "h1"}
        # Three open stages, one still closed; a found mistake and one not found yet.
        stages = [{"_id": 10 + n, "type": "text", "a": {"x": 600, "y": 100 * n}, "text": "Етап", "fs": 26, "color": "#172033", "lessonStage": f"a{n}", **({"teacherOnly": "a4"} if n == 4 else {})} for n in range(1, 5)]
        mistakes = page.evaluate("mbFindError.exercises.slice(0,2).map((e,i)=>[e.id,i?[e.bad===1?2:1]:[e.bad]])")
        exercises = [{"_id": 20 + i, "type": "model", "kind": "find-error", "a": {"x": 1000, "y": 100 + 400 * i}, "b": {"x": 1400, "y": 400 + 400 * i}, "errorTask": k, "errorPicks": v} for i, (k, v) in enumerate(mistakes)]
        order = page.evaluate("(e=>[e.id,mbOrderSteps.answer(e.id)])(mbOrderSteps.exercises[0])")
        exercises.append({"_id": 25, "type": "model", "kind": "order-steps", "a": {"x": 1000, "y": 1000}, "b": {"x": 1400, "y": 1300}, "orderTask": order[0], "orderRows": order[1], "orderChecked": True})
        for i, rows in enumerate((["3(x-2)=2x+5", "3x-6=2x+5", "x=11"], ["2x=4", "x=3"])):
            exercises.append({"_id": 26 + i, "type": "model", "kind": "steps113", "a": {"x": 1500, "y": 100 + 400 * i}, "b": {"x": 1900, "y": 400 + 400 * i}, "steps113": {"rows": [{"expr": r} for r in rows]}})
        raw = {"pi": 0, "pages": [[task(1, "3"), task(2, "4"), task(3, "7"), home, *stages, *exercises], [{"_id": 30, "type": "text", "a": {"x": 60, "y": 100}, "text": "Наступний урок", "fs": 26, "color": "#172033"}]], "lessonV4": {"title": "", "grade": "", "goal": "", "pages": [{"title": "Різниця квадратів", "notes": "", "blocks": [{"name": "Розминка", "stage": "a1"}, {"name": "Разом 1", "stage": "a2"}, {"name": "Разом 2", "stage": "a3"}, {"name": "Самостійно", "stage": "a4"}, {"name": "Домашнє завдання", "stage": "h1", "x": 0, "y": 800, "w": 300, "h": 200}]}, {"title": "Квадрат суми", "notes": "", "access": "closed"}]}}
        written = exchange({"action": "board-write", "base": state["revision"], "raw": json.dumps(raw), **owner})
        assert written["status"] == 200, written
        page.wait_for_function("window.mbTaskBoard.view().tasks.length===3", timeout=20000)
        page.click("#mb-students-open")
        lesson = box.locator(".st-lesson", has_text="Андрій").last
        shot(page, "rozklad")
        lesson.get_by_role("button", name="Підсумок батькам").click()
        page.wait_for_function("document.querySelector('[data-part=well]')?.value.includes('3 з 5')")
        values = {k: box.locator(f"[data-part={k}]").input_value() for k in ("topic", "well", "repeat", "homework")}
        assert values == {"topic": "Різниця квадратів", "well": "На занятті: розминка, разом\nЗадачі на дошці: правильно 2 з 3\n«Знайди помилку»: знайдено 1 з 2\n«Склади розв’язок»: правильно 1 з 1\nРозв’язання по рядках: без помилок 1 з 2\nДомашнє: правильно 3 з 5", "repeat": "Формули скороченого множення", "homework": "На дошці: Різниця квадратів, Домашнє завдання"}, values

        # No parents yet: a link for them, and the text can be copied. Nothing is sent.
        box.get_by_text("Батьків ще не підключено").wait_for()
        assert box.get_by_role("button", name="Надіслати батькам").count() == 0
        shot(page, "batkiv-shche-nemaie")
        box.get_by_role("button", name="Скопіювати текст").click()
        box.get_by_role("button", name="Скопійовано").wait_for()
        assert "📘 Тема: Різниця квадратів" in page.evaluate("navigator.clipboard.readText()")
        box.get_by_role("button", name="Скопіювати посилання для батьків: Андрій").click()
        box.get_by_text("Посилання скопійовано").wait_for()
        link = page.evaluate("navigator.clipboard.readText()")
        assert link.startswith("https://t.me/fixture_bot?start="), link
        telegram(chat=20, text="/start " + link.split("=")[1])
        assert last("remind-link")["parent"] is True

        # The teacher's own words stay when the window learns that the parents have come.
        box.locator("[data-part=well]").fill("Сам розклав 4 вирази.\nПомиляється у знаках.")
        page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
        send = box.get_by_role("button", name="Надіслати батькам")
        send.wait_for()
        assert box.locator("[data-part=well]").input_value().startswith("Сам розклав")
        shot(page, "pidsumok")
        assert not telegram()["messages"]
        send.click()
        box.get_by_text("✓ Надіслано: 1").wait_for()
        got = telegram()
        assert [m["chat_id"] for m in got["messages"]] == [20], got["messages"]
        text = got["messages"][0]["text"]
        print(text)
        assert text.startswith("Підсумок заняття, ") and "\nАндрій\n\n📘 Тема: Різниця квадратів\n\n✅ Що вийшло:\nСам розклав 4 вирази.\nПомиляється у знаках.\n\n🔁 Що повторити: Формули" in text, text
        assert "Софія" not in text and "Відсотки" not in text
        assert "Сам розклав" not in got["stored"] and "Андрій" not in got["stored"]
        box.get_by_role("button", name="Назад").click()
        lesson.get_by_role("button", name="✓ Підсумок").wait_for()
        box.get_by_role("button", name="Нагадування", exact=True).click()
        box.get_by_role("button", name="Від’єднати батьків: Андрій").wait_for()
        shot(page, "nahaduvannia")
        box.get_by_role("button", name="Закрити").click()

        # After the lesson the teacher has left the pupil's board: the saved one tells the same.
        other = ctx.new_page()
        ready(other)
        drive(other)
        other.click("#mb-students-open")
        other.locator("#mb-students .st-lesson", has_text="Андрій").last.get_by_role("button", name="✓ Підсумок").click()
        other.wait_for_function("document.querySelector('[data-part=well]')?.value.includes('3 з 5')&&document.querySelector('[data-part=topic]').value")
        assert {k: other.locator(f"#mb-students [data-part={k}]").input_value() for k in values} == values
        other.close()

        # The lesson is put away from the board: the summary is still about it, on that board and away from it.
        state = exchange({"action": "board-read", **owner})["body"]
        gone = exchange({"action": "archive-put", "pages": [0], "base": state["revision"], "packed": False, **owner})
        assert gone["status"] == 200, gone
        away = ctx.new_page()
        ready(away)
        drive(away)
        ready(page)
        drive(page)
        for tab in (page, away):
            tab.click("#mb-students-open")
            tab.locator("#mb-students .st-lesson", has_text="Андрій").last.get_by_role("button", name="✓ Підсумок").click()
            tab.wait_for_function("document.querySelector('[data-part=well]')?.value.includes('3 з 5')&&document.querySelector('[data-part=topic]').value")
            assert {k: tab.locator(f"#mb-students [data-part={k}]").input_value() for k in values} == values
            pick = tab.locator("#mb-students [data-lesson] select")
            assert pick.evaluate("e=>[...e.querySelectorAll('optgroup')].map(g=>[g.label,...[...g.children].map(o=>o.textContent)])") == [["На дошці", "Квадрат суми"], ["Прибрані з дошки", "Різниця квадратів"]]
            assert pick.evaluate("e=>e.selectedOptions[0].textContent") == "Різниця квадратів"
        shot(page, "prybranyi-urok")

        # Another lesson is chosen by hand: its own words come, what the teacher has written stays. And back again.
        box.locator("[data-part=repeat]").fill("Моє")
        pick = box.locator("[data-lesson] select")
        pick.select_option(label="Квадрат суми")
        page.wait_for_function("document.querySelector('[data-part=topic]').value==='Квадрат суми'&&document.querySelector('[data-part=well]').value.includes('3 з 5')")
        assert [box.locator(f"[data-part={k}]").input_value() for k in ("well", "repeat", "homework")] == ["Домашнє: правильно 3 з 5", "Моє", ""]
        pick.select_option(label="Різниця квадратів")
        page.wait_for_function("document.querySelector('[data-part=topic]').value==='Різниця квадратів'&&document.querySelector('[data-part=well]').value.includes('3 з 5')")
        assert [box.locator(f"[data-part={k}]").input_value() for k in ("well", "repeat", "homework")] == [values["well"], "Моє", values["homework"]]
        away.close()

        # Which lesson it is: old ones put away on the same day do not take the place of the one on the board.
        found = page.evaluate("""()=>{
          const t=n=>({_id:n,type:'text',text:'x',a:{x:0,y:0}}),board=(ids,names,closed=[])=>JSON.stringify({pi:0,pages:ids.map(n=>[t(n)]),lessonV4:{pages:names.map((title,i)=>({title,...(closed.includes(i)?{access:'closed'}:{})}))}});
          const one=(id,n,title,after)=>({id,raw:board([n],[title]),after}),old=[one('o1',1,'Перший',[2,3,4]),one('o2',2,'Другий',[3,4])],today=one('o3',3,'Третій',[4]),rest=board([3,4],['Третій','Четвертий'],[1]);
          const name=(...a)=>mbLessonFacts(...a).title;
          return [name(rest,-1,{kept:old}),name(rest,0,{kept:old}),name(rest,1,{kept:old}),name(board([4],['Четвертий'],[0]),0,{kept:[...old,today]}),name(rest,0,{kept:old,past:true}),name(rest,0,{kept:old,pick:'ao1'}),name(rest,0),mbLessonFacts(board([4],['Четвертий'],[0])).key]}""")
        assert found == ["Третій", "Третій", "Третій", "Третій", "Другий", "Перший", "Третій", ""], found

        # Another device, a phone: it knows that the summary has been sent, and everything fits.
        phone = context(360, 740).new_page()
        ready(phone)
        drive(phone)
        phone.click("#mb1708-toolbar [data-menu]")
        phone.click("#mb-students-open")
        small = phone.locator("#mb-students")
        # A new device opens the list of pupils: the last lesson is there too.
        small.locator(".st-person", has_text="Андрій").click()
        small.get_by_role("button", name="✓ Підсумок").first.click()
        small.get_by_text("вже надіслано").wait_for()
        small.get_by_role("button", name="Надіслати ще раз").wait_for()
        shot(phone, "telefon")
        wide = phone.evaluate("[...document.querySelectorAll('#mb-students,#mb-students [data-st-body],#mb-students .st-form')].filter(e=>e.scrollWidth>e.clientWidth).map(e=>[e.className||e.id,e.scrollWidth,e.clientWidth])")
        assert not wide, wide
        assert not errors, errors
        browser.close()
    print("Summary for parents: proposed from the board and homework, edited, sent only to parents and not stored.")
finally:
    api.kill()
    server.shutdown()
