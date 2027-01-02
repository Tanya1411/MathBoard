"""Telegram reminders from the teacher's window to the bot, against the real Worker code in memory."""
import hashlib
import json
import os
import re
import subprocess
import threading
from datetime import datetime, timedelta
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
    return r.continue_() if url.startswith(base) else r.abort()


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


def plans():
    return [d for d in sent if d["action"] == "remind-plan"]


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        errors = []

        def context(width, height, signed=True):
            ctx = browser.new_context(viewport={"width": width, "height": height}, has_touch=width < 500, is_mobile=width < 500, device_scale_factor=2, service_workers="block", locale="uk-UA", timezone_id="Europe/Kyiv")
            ctx.set_default_timeout(8000)
            ctx.route("**/*", route)
            ctx.on("weberror", lambda e: errors.append(str(e.error)))
            if signed:
                ctx.add_init_script(TEACHER)
            return ctx

        # Until the owner has connected a bot, the window looks as before.
        ctx = context(1366, 768)
        ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=base)
        page = ctx.new_page()
        ready(page)
        page.evaluate(DRIVE)
        page.click("#mb-students-open")
        box = page.locator("#mb-students")
        for name in ("Андрій", "Софія"):
            page.get_by_label("Ім’я учня").fill(name)
            page.get_by_label("Ціна заняття, ₴").fill("500")
            page.keyboard.press("Enter")
        page.wait_for_timeout(1500)
        assert not box.get_by_role("button", name="Нагадування", exact=True).is_visible()
        assert not plans(), "nothing about lessons is sent before reminders are connected"

        telegram()
        ready(page)
        page.evaluate(DRIVE)
        page.click("#mb-students-open")
        box.get_by_role("button", name="Нагадування", exact=True).click()
        box.get_by_text("Мої нагадування").wait_for()
        assert box.get_by_text("Не підключено").count() == 2
        shot(page, "do-pidkliuchennia")

        # The teacher connects in one click, and the tab notices it on return.
        with ctx.expect_page() as popup:
            box.get_by_role("button", name="Підключити мій Telegram").click()
        popup.value.wait_for_url("https://t.me/**")
        start = re.search(r"start=([a-f0-9]{64})$", opened[-1])[1]
        telegram(chat=9, text="/start " + start)
        popup.value.close()
        box.get_by_role("button", name="Оновити").click()
        box.get_by_text("Telegram підключено").wait_for()

        # A pupil gets a personal link.
        box.get_by_role("button", name="Скопіювати посилання: Андрій").click()
        box.get_by_text("Скопійовано").wait_for()
        link = page.evaluate("navigator.clipboard.readText()")
        assert link.startswith("https://t.me/fixture_bot?start="), link
        telegram(chat=1, text="/start " + link.split("=")[1])
        box.get_by_role("button", name="Оновити").click()
        box.get_by_text("✓ Підключено: 1").wait_for()
        shot(page, "nahaduvannia")

        # A lesson saved in the schedule reaches the server as a time only.
        box.get_by_role("button", name="Розклад").click()
        box.get_by_role("button", name="+ Заняття").click()
        box.get_by_role("button", name="Андрій").click()
        tomorrow = (datetime.now() + timedelta(days=2)).strftime("%Y-%m-%d")
        box.get_by_label("Дата").fill(tomorrow)
        box.get_by_label("Час").fill("16:00")
        count = len(plans())
        box.get_by_role("button", name="Зберегти", exact=True).click()
        for _ in range(40):
            if len(plans()) > count:
                break
            page.wait_for_timeout(200)
        plan = plans()[-1]
        assert len(plan["lessons"]) == 1 and "names" not in plan, plan
        local = page.evaluate("d=>new Date(d+'T16:00').getTime()/60000", tomorrow)
        assert plan["lessons"][0][1:] == [local, 60]
        assert "Андрій" not in json.dumps(sent, ensure_ascii=False) and "Андрій" not in telegram()["stored"]

        # The pupil asks to move the lesson; the teacher sees it on the board and agrees in one click.
        minute = "([d,t])=>new Date(d+'T'+t).getTime()/60000"

        def ask(hour, days=3):
            moved = (datetime.now() + timedelta(days=days)).strftime("%Y-%m-%d")
            step = telegram(chat=1, press="a:" + mark + ":" + str(current))["reply"]
            day = next(k for row in step["reply_markup"]["inline_keyboard"] for k in row if k["callback_data"].endswith(moved))
            step = telegram(chat=1, press=day["callback_data"])["reply"]
            told = telegram(chat=1, press=next(k for row in step["reply_markup"]["inline_keyboard"] for k in row if k["text"] == hour)["callback_data"])
            return page.evaluate(minute, [moved, hour]), told["messages"]

        def look_again():
            page.wait_for_timeout(1500)
            box.get_by_role("button", name="Закрити").click()
            page.click("#mb-students-open")

        plan_ids = plan["sids"]
        subject = next(row[0] for row in json.loads(telegram()["stored"]) if row[0].startswith("reminders:")).split(":", 1)[1]
        mark = hashlib.sha256(f"mathboard-move-v1:{subject}:{plan_ids[plan['lessons'][0][0]]}".encode()).hexdigest()[:12]
        current = local
        wanted, _ = ask("18:00")
        look_again()
        row = box.get_by_label("Прохання перенести: Андрій")
        row.wait_for()
        assert "18:00" in row.inner_text() and "16:00" in row.inner_text(), row.inner_text()
        assert page.locator("#mb-students-open").inner_text() == "Учні · 1"
        shot(page, "perenesty")
        telegram()
        row.get_by_role("button", name="Погодитись").click()
        row.wait_for(state="detached")
        for _ in range(50):
            if any(d["action"] == "remind-moved" for d in sent):
                break
            page.wait_for_timeout(200)
        assert any(d["action"] == "remind-moved" for d in sent), "the server is told that the schedule has the new time"
        assert plans()[-1]["lessons"][0][1] == wanted
        saved = json.loads(files[0])["lessons"]
        assert [x["time"] for x in saved] == ["18:00"], saved
        assert page.locator("#mb-students-open").inner_text() == "Учні"
        assert "перенесено" in telegram()["messages"][0]["text"]

        # Refused: nothing in the schedule changes.
        current = wanted
        ask("10:00", 4)
        look_again()
        row.get_by_role("button", name="Не можу").click()
        row.wait_for(state="detached")
        assert "не може" in telegram()["messages"][-1]["text"]
        assert [x["time"] for x in json.loads(files[0])["lessons"]] == ["18:00"]

        # Agreed in Telegram while the board is open: the schedule follows by itself on the next look.
        current, told = ask("16:00", 2)
        yes = told[-1]["reply_markup"]["inline_keyboard"][0][0]["callback_data"]
        telegram(chat=9, press=yes)
        look_again()
        for _ in range(50):
            if [x["time"] for x in json.loads(files[0])["lessons"]] == ["16:00"]:
                break
            page.wait_for_timeout(200)
        assert [x["time"] for x in json.loads(files[0])["lessons"]] == ["16:00"]
        page.wait_for_timeout(1500)

        # Times are switched with one click; the last one cannot be removed.
        box.get_by_role("button", name="Нагадування", exact=True).click()
        box.get_by_role("button", name="За день").click()
        page.wait_for_function("document.querySelector('#mb-students .st-chips button').getAttribute('aria-pressed')==='false'")
        box.get_by_role("button", name="За годину").click()
        page.locator("#mb-action-dialog").get_by_text("Залиште хоча б один").wait_for()
        page.locator("#mb-action-dialog").get_by_role("button").last.click()

        # Flash cards every day: off at first, then at an hour of the teacher's choice.
        cards = box.get_by_label("Картки щодня")
        assert not cards.is_checked() and box.get_by_label("О котрій надсилати картки").count() == 0
        cards.check()
        hour = box.get_by_label("О котрій надсилати картки")
        hour.wait_for()
        assert hour.input_value() == "16"
        hour.select_option("18")
        for _ in range(40):
            if '"daily":18' in telegram()["stored"]:
                break
            page.wait_for_timeout(200)
        assert '"daily":18' in telegram()["stored"]
        page.wait_for_timeout(1000)
        assert hour.input_value() == "18"
        assert "false" not in box.inner_text()
        shot(page, "kartky-shchodnia")

        # Names are sent after an explicit choice and disappear with it.
        names = box.get_by_label("Писати мені імена учнів")
        names.check()
        for _ in range(40):
            if "Андрій" in telegram()["stored"]:
                break
            page.wait_for_timeout(200)
        assert "Андрій" in telegram()["stored"]
        page.wait_for_function("!document.querySelector('#mb-students .st-check input').disabled")
        names.uncheck()
        for _ in range(40):
            if "Андрій" not in telegram()["stored"]:
                break
            page.wait_for_timeout(200)
        assert "Андрій" not in telegram()["stored"]

        # A debt: the button appears only for a connected pupil and asks before sending.
        box.get_by_role("button", name="Розклад").click()
        box.get_by_role("button", name="+ Заняття").click()
        box.get_by_role("button", name="Андрій").click()
        # An exact past day: the shown week may already be the next one if the test runs on a weekend.
        box.get_by_label("Дата").fill((datetime.now() - timedelta(days=3)).strftime("%Y-%m-%d"))
        box.get_by_role("button", name="Зберегти", exact=True).click()
        box.get_by_role("button", name="Учні та оплати").click()
        box.locator(".st-person", has_text="Андрій").click()
        box.get_by_role("button", name="Нагадати про оплату: Андрій").click()
        page.locator("#mb-action-dialog").locator("[type=submit]").click()
        box.get_by_text("Надіслано").wait_for()
        shot(page, "oplata")
        messages = telegram()["messages"]
        assert len(messages) == 1 and messages[0]["chat_id"] == 1 and "500 ₴" in messages[0]["text"], messages
        box.get_by_role("button", name="Закрити").click()

        # Homework goes to the connected pupil in one tap.
        page.evaluate("mbHomework.create([{text:'2+2',answer:'4',topic:'Додавання'}])")
        work = page.locator("#mb-homework")
        work.get_by_role("button", name="Отримати посилання").click()
        work.get_by_text("Надіслати через бота:").wait_for()
        assert work.get_by_role("button", name="Софія").count() == 0
        work.get_by_role("button", name="Андрій").click()
        work.get_by_role("button", name="✓ Андрій").wait_for()
        shot(page, "domashnie")
        messages = telegram()["messages"]
        assert "«Додавання»" in messages[0]["text"] and re.search(r"/homework\.html\?u=[a-f0-9]{12}#[a-f0-9]{64}$", messages[0]["text"]), messages
        work.get_by_role("button", name="Закрити").click()

        # Mistakes come back: the pupil opens the link of the bot, makes a mistake and gets similar tasks days later.
        page.evaluate("mbHomework.create([0,1,2].map(i=>mbTopicTasks.similar('7|Формули скороченого множення|'+i)))")
        work.get_by_role("button", name="Отримати посилання").click()
        work.get_by_role("button", name="Андрій").click()
        work.get_by_role("button", name="✓ Андрій").wait_for()
        work.get_by_role("button", name="Закрити").click()

        def bot_link(text):
            return base + re.search(r"/homework\.html\?u=[a-f0-9]{12}#[a-f0-9]{64}", text)[0]

        def hand_in(link, name):
            pupil = context(390, 844, signed=False).new_page()
            pupil.goto(link)
            pupil.get_by_label("Ваше ім’я").fill(name)
            pupil.get_by_role("button", name="Почати").click()
            fields = pupil.get_by_label("Відповідь до задачі")
            fields.first.wait_for()
            for i in range(fields.count()):
                fields.nth(i).fill("1")
            shot(pupil, "uchen-" + name)
            pupil.get_by_role("button", name="Здати", exact=True).click()
            pupil.get_by_text("Правильно 0 з").wait_for()
            return fields.count()

        waiting = lambda: next(dict(row[1:]) for row in json.loads(telegram()["stored"]) if row[0].startswith("reminders:"))["remind-again"]
        assert hand_in(bot_link(telegram()["messages"][0]["text"]), "А1") == 3
        assert len(waiting()) == 1 and len(waiting()[0]["miss"]) == 3, waiting()
        exchange({"action": "fixture-clock", "ms": 4 * 86400000})
        returned = [m for m in telegram(alarm=True)["messages"] if "Час повторити: 3 задачі" in m["text"]]
        assert len(returned) == 1 and returned[0]["chat_id"] == 1, returned
        exchange({"action": "fixture-clock", "ms": 0})
        assert waiting() == []
        assert hand_in(bot_link(returned[0]["text"]), "А2") == 3

        # A graded work returns too: the pupil is known by the name from the list, and the teacher is told when.
        page.evaluate("mbHomework.grade({name:'андрій'})")
        work.get_by_label("Тема").select_option("Раціональні дроби")
        work.get_by_label("Правильно").fill("1")
        work.get_by_label("Усього задач").fill("4")
        work.get_by_role("button", name="Зберегти", exact=True).click()
        work.get_by_text("Схожі задачі бот надішле учневі").wait_for()
        shot(page, "otsineno")
        work.get_by_role("button", name="Закрити").click()
        assert [x["miss"] for x in waiting()][-1] == ["Раціональні дроби"]
        page.click("#mb-students-open")
        box.get_by_role("button", name="Нагадування", exact=True).click()
        back = box.get_by_label("Повертати помилки")
        # The tab is drawn again once the server has answered.
        page.wait_for_timeout(1000)
        assert back.is_checked()
        shot(page, "povertaty-pomylky")

        # A group opens one link of the bot, and everybody gets back their own mistakes in their own chat.
        hint = box.get_by_text("Щоб учень групи отримував задачі")
        assert hint.count() == 0
        box.get_by_role("button", name="Учні та оплати").click()
        box.get_by_label("Ім’я учня або назва групи").fill("Група 8-А")
        box.locator("form.st-new").first.locator("[type=submit]").click()
        person = box.locator(".st-person", has_text="Група 8-А")
        person.wait_for()
        if person.get_attribute("aria-expanded") != "true":
            person.click()
        box.get_by_text("Це група, де кожен платить окремо").click()
        box.locator("details.st-group").get_by_role("button", name="Софія").click()
        page.locator("#mb-action-dialog").get_by_role("button", name="Застосувати").click()
        box.get_by_text("Склад групи: 1 учень").wait_for()
        box.get_by_role("button", name="Нагадування", exact=True).click()
        hint.wait_for()
        # The tab is drawn again once the server has answered.
        page.wait_for_timeout(1000)
        box.get_by_role("button", name="Скопіювати посилання: Група 8-А").click()
        for _ in range(40):
            group = [row for row in json.loads(telegram()["stored"]) if row[0].startswith("reminders:")][0][1:]
            tokens = [v["token"] for k, v in group if k.startswith("link:") and not v["chats"]]
            if tokens:
                break
            page.wait_for_timeout(200)
        for chat in (31, 32):
            telegram(chat=chat, text="/start " + tokens[-1])
        telegram()
        page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
        box.get_by_text("✓ Підключено: 2").wait_for()
        shot(page, "hrupa")
        box.get_by_role("button", name="Закрити").click()
        page.evaluate("mbHomework.create([0,1].map(i=>mbTopicTasks.similar('7|Формули скороченого множення|'+i)))")
        work.get_by_role("button", name="Отримати посилання").click()
        work.get_by_role("button", name="Група 8-А").click()
        work.get_by_role("button", name="✓ Група 8-А").wait_for()
        links = {m["chat_id"]: m["text"] for m in telegram()["messages"]}
        assert set(links) == {31, 32} and links[31] != links[32], links
        before = len(waiting())
        assert hand_in(base + re.search(r"/homework\.html\?u=g[a-f0-9]{12}#[a-f0-9]{64}", links[32])[0], "Софія") == 2
        assert [x.get("chat") for x in waiting()[before:]] == [32], waiting()
        # The works that the bot has made stay folded below the teacher's own.
        page.evaluate("mbHomework.open('works')")
        folded = work.get_by_text("Повторення помилок від бота: 1 · здали: 1")
        folded.wait_for()
        assert not work.locator(".mbh-again article").first.is_visible()
        folded.click()
        work.locator(".mbh-again article").first.get_by_text("Повторення: ").wait_for()
        shot(page, "roboty-bota")
        work.get_by_role("button", name="Закрити").click()
        page.click("#mb-students-open")
        box.get_by_role("button", name="Нагадування", exact=True).click()
        page.wait_for_timeout(1000)
        back.uncheck()
        for _ in range(40):
            if "remind-again" not in telegram()["stored"]:
                break
            page.wait_for_timeout(200)
        assert "remind-again" not in telegram()["stored"], "switched off, nothing waits"
        box.get_by_role("button", name="Закрити").click()

        # Another device of the teacher, a phone: same state; deleting the pupil disconnects the chat.
        phone = context(390, 844).new_page()
        ready(phone)
        phone.evaluate(DRIVE)
        phone.click("#mb1708-toolbar [data-menu]")
        phone.click("#mb-students-open")
        small = phone.locator("#mb-students")
        small.get_by_role("button", name="Нагадування", exact=True).click()
        small.get_by_text("✓ Підключено: 1").wait_for()
        # The list is drawn again when the answer of the server comes, so the field is found anew and scrolled at once.
        small.get_by_label("О котрій надсилати картки").evaluate("e=>e.scrollIntoView({block:'nearest'})")
        shot(phone, "telefon")
        ask("19:00", 5)
        small.get_by_role("button", name="Розклад").click()
        small.get_by_role("button", name="Закрити").click()
        phone.click("#mb1708-toolbar [data-menu]")
        phone.click("#mb-students-open")
        asked = small.get_by_label("Прохання перенести: Андрій")
        asked.wait_for()
        # The phone keeps this button in the menu, but a waiting request brings it onto the board.
        phone.wait_for_function("(b=>b.checkVisibility()&&b.textContent==='Учні · 1'&&!b.closest('.top'))(document.querySelector('#mb-students-open'))")
        assert all(b["height"] >= 40 for b in [asked.get_by_role("button").nth(i).bounding_box() for i in range(2)])
        shot(phone, "perenesty-telefon")
        # System fonts differ between devices, so a narrow phone with wide letters has to fit too.
        phone.set_viewport_size({"width": 360, "height": 740})
        phone.add_style_tag(content="#mb-students,#mb-students *{font-family:'DejaVu Sans',Verdana,sans-serif!important}")
        wide = phone.evaluate("[document.querySelector('#mb-students'),document.querySelector('#mb-students .st-head'),document.querySelector('[data-st-body]')].filter(e=>e.scrollWidth>e.clientWidth).map(e=>[e.className||e.id,e.scrollWidth,e.clientWidth])")
        shot(phone, "telefon-vuzkyi")
        assert not wide, wide
        small.get_by_role("button", name="Учні та оплати").click()
        small.locator(".st-person", has_text="Андрій").click()
        small.get_by_role("button", name="Видалити: Андрій").click()
        phone.locator("#mb-action-dialog").locator("[type=submit]").click()
        for _ in range(40):
            if any(d["action"] == "remind-unlink" for d in sent):
                break
            phone.wait_for_timeout(200)
        phone.wait_for_timeout(300)
        assert '"chats":[1]' not in telegram()["stored"]

        # Turning everything off leaves nothing on the server.
        small.get_by_role("button", name="Нагадування", exact=True).click()
        small.get_by_role("button", name="Вимкнути всі нагадування").click()
        phone.locator("#mb-action-dialog").locator("[type=submit]").click()
        small.get_by_role("button", name="Підключити мій Telegram").wait_for()
        assert all(len(row) == 1 for row in json.loads(telegram()["stored"])), telegram()["stored"]

        # Signed out, the tab explains what it is for.
        guest = context(1366, 768, signed=False).new_page()
        ready(guest)
        guest.click("#mb-students-open")
        guest.locator("#mb-students").get_by_role("button", name="Нагадування", exact=True).click()
        guest.locator("#mb-students").get_by_role("button", name="Увійти через Google").wait_for()
        assert not errors, errors
        browser.close()
    print("Telegram reminders: connecting, schedule, payment, homework and switching off work in the browser.")
finally:
    api.kill()
    server.shutdown()
