"""Students, schedule and payments: clicks, privacy limits and the private Drive copy."""
import json
import re
import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1] / "public"
SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}"
# Synthetic Drive: account token -> list of student files.
drive = {}
sent = []


def google(route):
    req = route.request
    url = req.url
    files = drive.setdefault(req.headers.get("authorization", ""), [])
    cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*"}
    if req.method == "OPTIONS":
        return route.fulfill(status=204, headers=cors)
    data = {}
    if "/about?" in url:
        data = {"user": {"permissionId": req.headers["authorization"].split()[-1]}}
    elif "/upload/" in url and req.method == "POST" and "students-v1" in (req.post_data or ""):
        body = req.post_data.split("\r\n\r\n")[2].split("\r\n--")[0]
        files.append(body)
        data = {"id": f"file{len(files) - 1}"}
    elif "/upload/" in url and req.method == "PATCH":
        files[int(re.search(r"/file(\d+)\?", url)[1])] = req.post_data
        data = {"id": "file0"}
    elif "alt=media" in url:
        return route.fulfill(status=200, headers=cors, body=files[int(re.search(r"/file(\d+)\?", url)[1])])
    elif "students-v1" in url:
        data = {"files": [{"id": f"file{i}", "name": "x"} for i in range(len(files))]}
    route.fulfill(status=200, headers=cors, content_type="application/json", body=json.dumps(data))


def handle(route):
    url = route.request.url
    if url.startswith(base + "/"):
        return route.continue_()
    if url.startswith("https://www.googleapis.com/"):
        return google(route)
    sent.append(url + (route.request.post_data or ""))
    return route.abort()


def board(browser, path="/board.html", **options):
    ctx = browser.new_context(service_workers="block", locale="uk-UA", timezone_id="Europe/Kyiv", **options)
    ctx.route("**/*", handle)
    page = ctx.new_page()
    # Friday, so the visible week has both past and future days.
    page.clock.install(time="2026-12-18T17:00:00+02:00")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(base + path, wait_until="domcontentloaded")
    page.wait_for_function("typeof window.mb19?.selectTool==='function' && !!window.mbRelease112 && !!window.mbStudents")
    page.wait_for_timeout(1500)
    return ctx, page, errors


def shot(page, name):
    if SHOTS:
        page.screenshot(path=str(SHOTS / f"{name}.png"))


def sign_in(page, account):
    page.evaluate("a=>window.mbUnifiedDrive.accept({accessToken:a,subject:a,expiresIn:3600})", account)


def saved(page):
    page.wait_for_function("document.querySelector('[data-st-sync]').textContent.includes('Збережено у вашому Google Drive')")


def add_lesson(page, day, time, topic="", weekly=False):
    form = page.locator("#mb-students form")
    form.get_by_label("Дата").fill(day)
    form.get_by_label("Час").fill(time)
    form.get_by_label("Тема").fill(topic)
    if weekly:
        form.get_by_label("Повторювати щотижня").check()
    form.get_by_role("button", name="Зберегти", exact=True).click()


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx, page, errors = board(browser, viewport={"width": 1366, "height": 768}, device_scale_factor=2)
        box = page.locator("#mb-students")
        shot(page, "board")

        # One click opens the window; an empty list starts at adding a student.
        page.click("#mb-students-open")
        for name, price in (("Андрій", "500"), ("Данило", "400")):
            page.get_by_label("Ім’я учня").fill(name)
            page.get_by_label("Ціна заняття, ₴").fill(price)
            page.keyboard.press("Enter")
        assert box.locator(".st-person").count() == 2

        # A lesson takes the student's own price; a new name in the form creates the student.
        box.get_by_role("button", name="Розклад").click()
        box.get_by_role("button", name="+ Заняття").click()
        box.get_by_role("button", name="Андрій").click()
        assert box.get_by_label("Ціна, ₴").input_value() == "500"
        add_lesson(page, "2026-12-15", "17:00", "Тіла обертання", weekly=True)
        box.get_by_role("button", name="+ Заняття").click()
        box.get_by_role("button", name="Данило").click()
        add_lesson(page, "2026-12-17", "18:00", "Ознаки рівності трикутників")
        box.get_by_role("button", name="+ Заняття").click()
        box.get_by_label("Новий учень").fill("Софія")
        box.get_by_label("Ціна, ₴").fill("450")
        add_lesson(page, "2026-12-19", "11:00")
        assert box.locator(".st-lesson").count() == 3
        shot(page, "week")

        # One click marks a payment, and another one takes it back.
        first = box.locator(".st-lesson", has_text="Андрій")
        first.get_by_role("button", name="Оплачено").click()
        assert "✓ Оплачено" in first.inner_text()
        box.get_by_role("button", name="Учні та оплати").click()
        stats = [s.replace("\u00a0", " ") for s in box.locator(".st-stat strong").all_inner_texts()]
        assert stats == ["2", "900 ₴", "500 ₴", "400 ₴"], stats
        box.locator(".st-person", has_text="Данило").click()
        shot(page, "people")
        assert box.get_by_label("Сума оплати, ₴").input_value() == "400"
        box.get_by_label("Сума оплати, ₴").fill("1200")
        box.get_by_role("button", name="Записати оплату").click()
        assert "Аванс 800" in box.locator(".st-person", has_text="Данило").inner_text().replace("\u00a0", " ")

        # The weekly lesson continues; only later occurrences are removed.
        box.get_by_role("button", name="Розклад").click()
        box.get_by_role("button", name="Наступний тиждень").click()
        assert box.locator(".st-lesson").count() == 1
        box.locator(".st-open").click()
        shot(page, "form")
        box.get_by_role("button", name="Видалити це й наступні").click()
        page.locator("#mb-action-dialog").get_by_role("button", name="Підтвердити").click()
        page.wait_for_function("document.querySelectorAll('#mb-students .st-lesson').length===0")
        box.get_by_role("button", name="Попередній тиждень").click()
        assert box.locator(".st-lesson").count() == 3

        # A mini group: its pupils are chosen with taps, each one pays separately and an absent one does not.
        ctx4, group, errors4 = board(browser, viewport={"width": 1366, "height": 768}, device_scale_factor=2)
        room = group.locator("#mb-students")
        dialog = group.locator("#mb-action-dialog")
        group.click("#mb-students-open")
        for name, price in (("Група 9 клас", "800"), ("Оля", "500"), ("Марко", "500")):
            group.get_by_label("Ім’я учня").fill(name)
            group.get_by_label("Ціна заняття, ₴").fill(price)
            group.keyboard.press("Enter")
        room.get_by_role("button", name="Розклад").click()
        room.get_by_role("button", name="+ Заняття").click()
        room.get_by_role("button", name="Група 9 клас").click()
        add_lesson(group, "2026-12-18", "16:00", weekly=True)
        room.get_by_role("button", name="Учні та оплати").click()
        room.locator(".st-person", has_text="Група 9 клас").click()
        room.locator(".st-group summary").click()
        chips = room.get_by_role("group", name="Склад групи")
        chips.get_by_role("button", name="Оля").click()
        dialog.locator("input").fill("300")
        dialog.get_by_role("button", name="Застосувати").click()
        chips.get_by_role("button", name="Марко").click()
        room.get_by_label("Новий учень групи").fill("Ірина")
        room.get_by_role("button", name="Додати до групи").click()
        assert "3 учні · по 300 ₴" in room.locator(".st-person", has_text="Група 9 клас").inner_text().replace("\u00a0", " ")
        assert not room.locator(".st-person", has_text="Група 9 клас").inner_text().rstrip().endswith("0")
        shot(group, "group-people")
        room.get_by_role("button", name="Розклад").click()
        lesson = room.locator(".st-lesson")
        assert "300 ₴ × 3" in lesson.inner_text().replace("\u00a0", " "), "today's lesson has the new price too"
        room.get_by_role("button", name="Наступний тиждень").click()
        assert "300 ₴ × 3" in lesson.inner_text().replace("\u00a0", " "), lesson.inner_text()
        lesson.get_by_role("button", name="Оля").click()
        assert "✓ Оля" in lesson.inner_text() and "Марко?" in lesson.inner_text()
        shot(group, "group-week")
        lesson.locator(".st-open").click(position={"x": 8, "y": 8})
        room.get_by_role("group", name="Хто був").get_by_role("button", name="Марко").click()
        shot(group, "group-form")
        room.get_by_role("button", name="Зберегти лише це").click()
        assert "× 2" in lesson.inner_text() and "Марко" not in lesson.inner_text() and "✓ Оля" in lesson.inner_text()
        room.get_by_role("button", name="Наступний тиждень").click()
        assert "× 3" in lesson.inner_text()
        group.set_viewport_size({"width": 390, "height": 844})
        room.get_by_role("button", name="Учні та оплати").click()
        shot(group, "group-phone")
        assert group.evaluate("(()=>{const b=document.querySelector('[data-st-body]');return b.scrollWidth<=b.clientWidth})()")
        assert not errors4, errors4
        ctx4.close()

        # Without sign-in everything stays in the browser, outside board files.
        assert not drive
        assert "Андрій" not in page.evaluate("window.mb311RoomBoard.read()")
        sign_in(page, "teacherA")
        saved(page)
        assert len(drive["Bearer teacherA"]) == 1 and "Софія" in drive["Bearer teacherA"][0]

        # Another device of the same teacher gets the list, and its change returns.
        ctx2, phone, errors2 = board(browser, viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, device_scale_factor=2)
        sign_in(phone, "teacherA")
        phone.click("#mb1708-toolbar [data-menu]")
        phone.click("#mb-students-open")
        phone.wait_for_function("document.querySelectorAll('#mb-students .st-person').length===3")
        saved(phone)
        shot(phone, "phone-people")
        phone.locator("#mb-students").get_by_role("button", name="Розклад").click()
        shot(phone, "phone-week")
        assert phone.evaluate("(()=>{const b=document.querySelector('[data-st-body]');return b.scrollWidth<=b.clientWidth})()")
        phone.locator(".st-lesson", has_text="Софія").get_by_role("button", name="Оплачено").click()
        phone.wait_for_timeout(300)
        phone.clock.run_for(3000)
        saved(phone)
        box.get_by_role("button", name="Закрити").click()
        page.click("#mb-students-open")
        page.wait_for_function("[...document.querySelectorAll('.st-lesson')].find(e=>e.textContent.includes('Софія'))?.textContent.includes('✓ Оплачено')")

        # A different account on the same computer never sees or receives this list.
        saved(page)
        sign_in(page, "teacherB")
        page.clock.run_for(3000)
        page.wait_for_function("document.querySelectorAll('#mb-students .st-person,#mb-students .st-lesson').length===0")
        assert not drive.get("Bearer teacherB")

        # Pupils' copies, rooms and presentation mode have no entry to the list.
        page.locator("#mb-students").get_by_role("button", name="Закрити").click()
        page.evaluate("document.body.classList.add('lesson-presenting')")
        page.wait_for_function("document.querySelector('#mb-students-open').hidden")
        page.evaluate("window.mbStudents.open()")
        assert not page.locator("#mb-students").is_visible()
        ctx3, shared, errors3 = board(browser, "/board.html?mbSharedCopy=1&mbWorkspace=" + "a" * 32)
        assert not shared.locator("#mb-students-open").is_visible()

        # Names never leave for any address except the teacher's Drive.
        assert not [s for s in sent if "Андрій" in s or "Софія" in s]
        assert not errors + errors2 + errors3, errors + errors2 + errors3
        browser.close()
    print("Students, schedule, payments and their private Drive copy work.")
finally:
    server.shutdown()
