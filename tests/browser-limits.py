"""The teacher's plan: the window, a reached limit and the owner's tools, against the real Worker code in memory."""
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
            ctx.on("weberror", lambda e: errors.append(str(e.error)))
            return ctx

        def teacher(name, size=(1366, 850)):
            token = exchange({"action": "teacher-login", "credential": "fixture:" + name})["body"]["teacherToken"]
            ctx = context(*size)
            ctx.add_init_script("if(location.origin!=='null')sessionStorage.setItem('mb-teacher-session-v1',JSON.stringify({endpoint:" + json.dumps(API) + ",teacherToken:'" + token + "',expires:Date.now()+3600000}))")
            page = ctx.new_page()
            page.goto(base + "/board.html", wait_until="domcontentloaded")
            page.wait_for_function("document.documentElement.dataset.mbStartup==='ready'&&window.mb142&&window.mbLimits&&window.mbHomework", timeout=20000)
            return page, token

        def ask(action, token, **data):
            return exchange({"action": action, "teacherToken": token, **data})

        # An account from before the limits has no trial.
        page, token = teacher("anna")
        ask("homework-set-save", token, title="x", tasks=[{"text": "2+2", "answer": "4"}])
        for i in range(8):
            assert ask("homework-create", token, title="x", tasks=[{"text": "2+2", "answer": "4"}])["status"] == 201
        page.evaluate("mbTeacher.signIn()")
        page.click("[data-account-plan]")
        box = page.locator("#mb-limits")
        box.get_by_text("Безкоштовний план").wait_for()
        assert box.get_by_text("8 з 10").is_visible() and box.get_by_text("0 з 5").is_visible()
        assert box.locator(".mbl-owner").count() == 0
        shot(page, "plan")
        code = box.locator(".mbl-small b").inner_text()
        box.locator("[data-close]").click()

        # The mock exam of the month: the hint after the first one, the window instead of the second.
        page.click("#mb-topic-tasks-btn")
        for n in range(2):
            page.evaluate("document.querySelector('#mb-homework[open] [data-close]')?.click();mbHomework.open()")
            home = page.locator("#mb-homework")
            home.get_by_role("button", name="Пробний НМТ", exact=True).click()
            home.get_by_text("Отримати посилання").click()
            if n == 0:
                home.get_by_text("Пробних НМТ цього місяця залишилося: 0.").wait_for()
        box.get_by_text("Пробний НМТ цього місяця вже використано").wait_for()
        shot(page, "refused")
        assert code in box.inner_text()
        box.locator("[data-close]").click()

        # The sixth board is refused with the same window, and no second message covers it.
        for i in range(5):
            assert ask("lasting-open", token, sid="s" + str(i))["status"] == 200
        page.evaluate("void mbLasting.link('s9').catch(e=>window.failed=e.message)")
        box.get_by_text("Місця для нової дошки немає").wait_for()
        assert page.evaluate("failed") == "Місця для нової дошки немає"
        box.locator("[data-close]").click()

        # The owner finds the teacher by the code.
        phone, boss = teacher("owner", (390, 844))
        phone.evaluate("mbLimits.open()")
        box = phone.locator("#mb-limits")
        box.get_by_text("Пробний період").wait_for()
        own = box.locator(".mbl-small b").inner_text()
        exchange({"action": "fixture-owner", "code": own})
        phone.evaluate("mbLimits.open()")
        box.get_by_text("Керування вчителями").wait_for()
        box.locator(".mbl-owner input").fill(code.lower())
        box.get_by_role("button", name="Знайти").click()
        found = box.locator(".mbl-owner")
        found.get_by_text("5 з 5").wait_for()
        found.get_by_role("button", name="+5 дошок").click()
        found.get_by_text("5 з 10", exact=True).wait_for()
        found.get_by_role("button", name="Підписка +1 місяць").click()
        found.get_by_text("Підписка до").wait_for()
        shot(phone, "owner")
        assert phone.evaluate("document.querySelector('#mb-limits').scrollWidth<=document.querySelector('#mb-limits').clientWidth")
        found.get_by_role("button", name="Заблокувати").click()
        phone.locator("dialog[open]").last.get_by_role("button").last.click()
        found.get_by_text("Заблоковано.").wait_for()
        page.evaluate("void mbTeacher.call('homework-create',{title:'x',tasks:[{text:'1',answer:'1'}]}).catch(()=>0)")
        page.locator("#mb-limits").get_by_text("Нові спільні дошки").wait_for()
        assert ask("lasting-open", token, sid="s1")["status"] == 200

        # The home page names the same numbers.
        for size in ((1366, 850), (390, 844)):
            site = context(*size).new_page()
            site.goto(base + "/index.html")
            plan = site.locator(".home-plan")
            plan.scroll_into_view_if_needed()
            text = plan.inner_text()
            for part in ("5 постійних дошок", "10 домашніх", "1 пробний НМТ", "120 хвилин", "30 днів"):
                assert part in text
            assert site.evaluate("document.documentElement.scrollWidth<=innerWidth")
            shot(site, f"home-{size[0]}")
        assert not errors, errors
        browser.close()
finally:
    api.terminate()
    server.shutdown()
print("limits: passed")
