"""A test in variants: made by the teacher, written by two pupils, checked by the server; against the real Worker code in memory."""
import json
import os
import subprocess
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
from room_api import request_json
import slash_check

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


def exchange(data):
    api.stdin.write(json.dumps(data) + "\n")
    api.stdin.flush()
    return json.loads(api.stdout.readline())


def route(r):
    url = r.request.url
    if url.endswith("/rooms-config.js"):
        return r.fulfill(content_type="application/javascript", body="window.MB_ROOMS_CONFIG={endpoint:" + json.dumps(API) + "};")
    if url.startswith(API + "/api/rooms"):
        headers = {"Access-Control-Allow-Origin": base, "Access-Control-Allow-Methods": "POST,OPTIONS", "Access-Control-Allow-Headers": "content-type", "Content-Type": "application/json"}
        if r.request.method == "OPTIONS":
            return r.fulfill(status=204, headers=headers, body="")
        result = exchange(request_json(r.request))
        return r.fulfill(status=result["status"], headers=headers, body=json.dumps(result["body"]))
    return r.continue_() if url.startswith(base) else r.abort()


def shot(page, name):
    if SHOTS:
        page.wait_for_timeout(150)
        page.screenshot(path=f"{SHOTS}/{name}.png")


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        errors = []

        def context(width, height):
            ctx = browser.new_context(viewport={"width": width, "height": height}, has_touch=width < 500, is_mobile=width < 500, service_workers="block")
            ctx.set_default_timeout(8000)
            ctx.route("**/*", route)
            ctx.add_init_script(slash_check.WATCH)
            ctx.on("weberror", lambda e: errors.append(str(e.error)))
            return ctx

        teacher = context(1366, 850)
        teacher.add_init_script("if(location.origin!=='null')sessionStorage.setItem('mb-teacher-session-v1',JSON.stringify({endpoint:" + json.dumps(API) + ",teacherToken:'fixture',expires:Date.now()+3600000}))")
        board = teacher.new_page()
        board.goto(base + "/board.html", wait_until="domcontentloaded")
        board.wait_for_function("document.documentElement.dataset.mbStartup==='ready'&&window.mb142&&window.mbHomework", timeout=20000)
        board.wait_for_timeout(1000)
        board.click("#mb-topic-tasks-btn")
        board.click('#mb-topic-tasks [data-grade="8"]')
        board.select_option("#mb-topic-tasks [data-topic]", label="Теорема Піфагора")
        board.click(".mbtt-test")
        home = board.locator("#mb-homework")
        items = home.locator(".mbh-test li")
        items.first.wait_for()
        # The topic of the panel is offered first; a ready test replaces it, one more topic is added to it.
        assert items.count() == 5 and "Піфагора" in home.locator("[aria-label='Назва роботи']").input_value()
        home.get_by_label("Задачі контрольної").select_option(label="Алгебра 8, 1 семестр (урок 10)")
        assert items.count() == 12 and home.locator("[aria-label='Назва роботи']").input_value() == "Контрольна: Алгебра 8, 1 семестр"
        home.get_by_label("Додати ще тему").select_option(label="Теорема Вієта")
        assert items.count() == 15 and "до 15 задач" in home.inner_text()
        for _ in range(3):
            home.get_by_label("Прибрати задачу 13 з усіх варіантів").click()
        assert items.count() == 12
        home.get_by_label("Кількість варіантів").select_option("3")
        home.get_by_text("Варіант 1", exact=True).click()
        first = items.all_inner_texts()
        shot(board, "test-teacher")
        home.get_by_text("Варіант 2", exact=True).click()
        second = items.all_inner_texts()
        assert all(a != b for a, b in zip(first, second)), (first, second)
        assert not slash_check.slashes(board), slash_check.slashes(board)
        home.get_by_text("Інші числа").click()
        assert items.all_inner_texts() != second
        # One variant goes to the board without hints.
        home.get_by_text("Поставити варіант на дошку").click()
        home.wait_for(state="hidden")
        board.wait_for_timeout(600)
        assert board.evaluate("window.mbTaskBoard.view().tasks.length") == 12
        assert board.evaluate("window.mbTaskBoard.view().tasks.every(t=>t.answer&&!t.hint)")
        shot(board, "test-board")
        # Marked tasks are the other way to start a test.
        for i in range(2):
            board.locator('.mbtt-card [aria-label="Додому"]').nth(i).click()
        board.click(".mbtt-basket [data-test]")
        items.first.wait_for()
        assert items.count() == 2
        home.get_by_label("Задачі контрольної").select_option(label="Алгебра 8, квадратні рівняння (урок 29)")
        home.get_by_text("Отримати посилання").click()
        link = home.locator(".mbh-link input")
        link.wait_for()
        assert "по черзі" in home.inner_text()
        url = link.input_value()
        report = lambda: exchange({"action": "homework-report", "teacherToken": "fixture", "id": url.split("#")[1]})["body"]

        pupils = []
        for name in ("Оля", "Іван"):
            pupil = context(390, 844).new_page()
            pupil.goto(url)
            pupil.get_by_text("лише раз").wait_for()
            assert "рівняння" not in pupil.locator("main").inner_text()
            pupil.fill("form input", name)
            pupil.click("text=Почати")
            pupil.locator(".answer").first.wait_for()
            pupils.append(pupil)
        one, two = pupils
        assert "варіант 1" in one.locator("main").inner_text() and "варіант 2" in two.locator("main").inner_text()
        assert one.locator("main .text").all_inner_texts() != two.locator("main .text").all_inner_texts()
        assert one.get_by_text("Підказка").count() == 0 and not slash_check.slashes(one)
        assert one.evaluate("document.documentElement.scrollWidth<=innerWidth")
        keys = report()["variants"]
        # Plain answers are typed; a fraction needs its own button, so the fourth task stays empty.
        for page, key in ((one, keys[0]), (two, keys[0])):
            for i, task in enumerate(key):
                if "/" not in task["answer"]:
                    page.get_by_label(f"Відповідь до задачі {i + 1}", exact=True).first.fill(task["answer"])
            page.wait_for_timeout(100)
        shot(one, "test-pupil")
        submit = one.locator(".bottom button")
        submit.click()
        assert "без відповіді" in one.locator(".bottom").inner_text()
        assert "лише раз" in one.locator(".bottom").inner_text() and one.locator(".prize").count() == 0
        submit.click()
        one.locator(".prize").wait_for()
        assert "11 з 12" in one.locator(".prize").inner_text(), one.locator(".prize").inner_text()
        assert submit.is_hidden() and "здати ще раз" not in one.locator("main").inner_text()
        one.evaluate("scrollTo(0,0)")
        shot(one, "test-done")
        one.reload()
        one.locator(".prize").wait_for()
        assert one.locator("main .answer input:not([readonly])").count() == 0
        for _ in range(2):
            two.locator(".bottom button").click()
        two.locator(".prize").wait_for()
        assert "11 з 12" not in two.locator(".prize").inner_text()
        assert "✗ Неправильно" in two.locator("main").inner_text() and "Спробуйте ще раз" not in two.locator("main").inner_text()

        home.get_by_text("Усі роботи").click()
        assert "варіантів: 2" in home.locator(".mbh-open").first.inner_text()
        home.locator(".mbh-open").first.click()
        home.locator("tbody button", has_text="Іван, варіант 2").click()
        home.locator("h3", has_text="Іван, варіант 2").wait_for()
        answers = home.locator(".mbh-answer")
        assert answers.count() == 12 and keys[1][11]["text"] in answers.nth(11).inner_text()
        home.evaluate("e=>e.scrollTo(0,0)")
        shot(board, "test-report")
        home.locator("[data-close]").click()
        # The window fits a phone.
        board.set_viewport_size({"width": 390, "height": 844})
        board.evaluate("window.mbHomework.test()")
        items.first.wait_for()
        assert home.evaluate("e=>e.scrollWidth<=e.clientWidth")
        shot(board, "test-phone")
        assert not errors, errors
        browser.close()
        print("PASS: a test in variants, one link, one attempt, own key for every variant, report, board and phone")
finally:
    api.stdin.close()
    server.shutdown()
