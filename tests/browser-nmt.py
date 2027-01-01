"""Mock НМТ from the teacher's board to the pupil's phone and back, against the real Worker code in memory."""
import json
import os
import subprocess
import threading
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
        board.click('#mb-topic-tasks [data-tab="НМТ"]')
        shot(board, "nmt-panel")
        board.click(".mbtt-exam")
        home = board.locator("#mb-homework")
        home.locator("summary").click()
        assert home.locator("ol li").count() == 22
        assert not slash_check.slashes(board), slash_check.slashes(board)[:8]
        first = home.locator("ol").inner_text()
        home.get_by_text("Інший варіант").click()
        assert home.locator("ol").inner_text() != first
        shot(board, "nmt-create")
        home.get_by_text("Отримати посилання").click()
        link = home.locator(".mbh-link input")
        link.wait_for()
        url = link.input_value()
        assert "60 хвилин" in home.inner_text()

        phone = context(390, 844)
        pupil = phone.new_page()
        pupil.goto(url)
        pupil.fill("form input", "Оля К.")
        shot(pupil, "nmt-start")
        pupil.click("form button")
        pupil.locator(".time").wait_for()
        assert pupil.locator(".time").inner_text().startswith(("60:00", "59:5"))
        work = url.split("#")[1]
        tasks = exchange({"action": "homework-report", "teacherToken": "fixture", "id": work})["body"]["tasks"]
        cards = pupil.locator("main > section.card")
        assert cards.count() == 22
        pupil.evaluate("document.querySelector('.reference').open=true")
        assert pupil.locator(".reference mb-frac").count() > 15
        assert not slash_check.slashes(pupil), slash_check.slashes(pupil)[:8]
        shot(pupil, "nmt-reference")
        pupil.evaluate("document.querySelector('.reference').open=false")
        assert pupil.evaluate("document.documentElement.scrollWidth<=innerWidth")
        shot(pupil, "nmt-pupil")

        def fill(i, letters):
            card = cards.nth(i)
            task = tasks[i]
            if task["kind"] == "choice":
                card.locator(f'input[value="{letters}"]').check()
            elif task["kind"] == "match":
                for row, letter in enumerate(letters):
                    button = card.locator(".letters").nth(row).get_by_text(letter, exact=True)
                    if button.get_attribute("aria-pressed") != "true":
                        button.click()
            else:
                card.locator("input").fill(letters)

        for i, task in enumerate(tasks[:20]):
            fill(i, task["answer"])
        # A letter chosen in another row moves there, as only one mark per column is allowed.
        taken = tasks[15]["answer"][0]
        cards.nth(15).locator(".letters").nth(1).get_by_text(taken, exact=True).click()
        assert cards.nth(15).locator('[aria-pressed="true"]').count() == 2
        cards.nth(15).scroll_into_view_if_needed()
        shot(pupil, "nmt-match")
        fill(15, tasks[15]["answer"])
        cards.nth(20).locator("input").fill("1/2")
        assert "десятковий дріб" in cards.nth(20).inner_text()
        cards.nth(20).locator("input").fill("99999")
        pupil.get_by_text("Збережено").wait_for()
        assert pupil.locator(".jumps .done").count() == 21
        pupil.reload()
        pupil.locator(".time").wait_for()
        assert pupil.locator(".jumps .done").count() == 21
        pupil.click(".bottom .main")
        assert "Без повної відповіді: 1" in pupil.locator(".bottom").inner_text()
        shot(pupil, "nmt-finish")
        pupil.click(".bottom .main")
        pupil.locator(".score").wait_for()
        assert pupil.locator(".score").inner_text() == "180" and "28 з 32" in pupil.locator(".prize").inner_text()
        assert pupil.locator('[data-mark="ok"]').count() == 20
        assert pupil.evaluate("document.documentElement.scrollWidth<=innerWidth")
        shot(pupil, "nmt-result")
        pupil.click("text=Потренуватися на схожих")
        assert pupil.locator(".answer .main").count() == 2
        pupil.click("text=Повернутися до роботи")
        pupil.locator(".score").wait_for()

        # Another pupil runs out of time: the page hands the paper in by itself.
        late = context(1100, 800)
        slow = late.new_page()
        slow.clock.install()
        slow.goto(url)
        slow.fill("form input", "Назар")
        slow.click("form button")
        slow.locator(".time").wait_for()
        shot(slow, "nmt-desktop")
        slow.locator(f'input[name="q0"][value="{tasks[0]["answer"]}"]').check()
        slow.clock.run_for(3000)
        slow.get_by_text("Збережено").wait_for()
        exchange({"action": "fixture-clock", "ms": 3600000})
        slow.clock.fast_forward(3601000)
        slow.locator(".score").wait_for()
        assert "1 з 32" in slow.locator(".prize").inner_text() and "Не складено" in slow.locator(".score").inner_text()

        home.get_by_text("Усі роботи").click()
        home.locator(".mbh-open").first.click()
        assert "28 з 32 · 180" in home.locator("tbody").inner_text() and "1 з 32 · не складено" in home.locator("tbody").inner_text()
        home.locator("tbody button", has_text="Оля").click()
        assert home.locator(".mbh-answers > .mbh-answer").count() == 2
        shot(board, "nmt-report")
        home.get_by_text("На дошку").first.click()
        assert "на дошці" in home.locator(".mbh-note").inner_text()
        home.locator("[data-close]").click()
        board.click("#mb-topic-tasks [data-close]")
        shot(board, "nmt-board")
        assert not errors, errors
        browser.close()
        print("PASS: mock НМТ link, timer, answers, points, automatic hand-in, report and review on the board")
finally:
    api.stdin.close()
    server.shutdown()
