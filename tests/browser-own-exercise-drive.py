"""Exercises of the teacher on the computer and on the phone: those saved before, new ones, one taken off and put back. Synthetic Drive."""
import json
import os
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SHOTS = os.environ.get("MB_SHOTS")
FOLDER = "application/vnd.google-apps.folder"
TAG = "own-exercises-v1"
files, errors, broken = {}, [], []


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(ROOT / "public")))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}"


def google(r):
    req, url = r.request, urlparse(r.request.url)
    who = req.headers.get("authorization", "")[7:]
    cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization,content-type", "Access-Control-Allow-Methods": "*"}
    if req.method == "OPTIONS":
        return r.fulfill(status=204, headers=cors)
    done = lambda data, status=200: r.fulfill(status=status, headers=cors, json=data)
    if url.path.endswith("/about"):
        return done({"user": {"permissionId": who}})
    args = {k: v[0] for k, v in parse_qs(url.query).items()}
    fid = unquote(url.path.split("/files/")[1]) if "/files/" in url.path else ""
    plain = lambda f: {k: v for k, v in f.items() if k not in ("raw", "who")}
    if broken and TAG in args.get("q", ""):
        return done({"error": {"message": "unavailable"}}, 503)
    if req.method == "POST":
        raw = ""
        if args.get("uploadType") == "multipart":
            parts = req.post_data_buffer.decode().split("\r\n\r\n")
            meta, raw = json.loads(parts[1].split("\r\n--")[0]), parts[2].split("\r\n--")[0]
        else:
            meta = json.loads(req.post_data)
        fid = f"file-{len(files)}"
        files[fid] = {"trashed": False, "appProperties": {}, **meta, "id": fid, "raw": raw, "who": who}
        return done(plain(files[fid]))
    if not fid:
        q = args["q"]
        mine = [f for f in files.values() if f["who"] == who and not f["trashed"]]
        return done({"files": [plain(f) for f in mine if (f"value='{f['appProperties'].get('mmcoMathBoard')}'" in q) or FOLDER in q and f["mimeType"] == FOLDER]})
    if fid not in files or files[fid]["who"] != who:
        return done({}, 404)
    if args.get("alt"):
        return r.fulfill(status=200, headers=cors, body=files[fid]["raw"])
    if req.method == "PATCH" and args.get("uploadType") == "media":
        files[fid]["raw"] = req.post_data_buffer.decode()
    return done(plain(files[fid]))


def route(r):
    url = r.request.url
    if "googleapis.com/" in url and "/drive/v3/" in url:
        return google(r)
    return r.continue_() if url.startswith((base + "/", "blob:")) else r.abort()


def device(browser, old=None, **options):
    ctx = browser.new_context(service_workers="block", locale="uk-UA", device_scale_factor=2 if SHOTS else 1, **options)
    ctx.set_default_timeout(12000)
    ctx.route("**/*", route)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    load(page)
    if old:
        page.evaluate("v=>localStorage.setItem('mb-own-exercises-v1',JSON.stringify(v))", old)
        load(page)
    return page


def load(page):
    page.goto(base + "/board.html")
    page.wait_for_function("window.mbOwnExercise?.open&&window.mbOwnExerciseDrive&&window.mbUnifiedDrive&&window.mb19?.addOrderSteps&&!!window.mbRelease112")


def sign_in(page, teacher="teacher"):
    assert page.evaluate("t=>mbUnifiedDrive.accept({accessToken:t,expiresIn:3600,subject:t})", teacher)


def open_window(page):
    page.evaluate("mbOwnExercise.open()")
    window = page.locator("#mb-own-exercise")
    if window.locator("summary").is_visible() and window.locator("details[open]").count() == 0:
        window.locator("summary").click()
    return window


def close(page):
    page.locator("#mb-own-exercise [aria-label='Закрити']").click()


def names(page):
    return page.evaluate("[...document.querySelectorAll('#mb-own-exercise .mboe-mine>div>button:first-child')].map(b=>b.textContent.split(/Склади|Знайди/)[0].replace(/\\s/g,''))")


def sees(page, *wanted):
    until(page, lambda: names(page) == list(wanted))


def cloud(page, text):
    page.wait_for_function("t=>document.querySelector('#mb-own-exercise .mboe-cloud').textContent.includes(t)", arg=text)


def until(page, check):
    for _ in range(60):
        if check():
            return
        page.wait_for_timeout(200)
    raise AssertionError((names(page), files))


def shot(page, name):
    if SHOTS:
        page.screenshot(path=f"{SHOTS}/{name}.png")


def kept(who="teacher"):
    found = [f for f in files.values() if f["appProperties"].get("mmcoMathBoard") == TAG and f["who"] == who]
    assert len(found) <= 1, found
    return json.loads(found[0]["raw"])["items"] if found else []


def exercise(given, *rows):
    return {"kind": "order", "task": {"ask": "Обчислити", "given": given, "rows": list(rows), "why": "", "skill": ""}}


READY = "відкриються на всіх ваших пристроях"
try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        # Both devices already have exercises of the first version. Without Google they stay, and the window says how to have them everywhere.
        computer = device(browser, [exercise("2x+1=7", "2x=7-1", "2x=6", "x=3"), exercise("5+2·3", "=5+6", "=11", "=10+1")], viewport={"width": 1366, "height": 768})
        phone = device(browser, [exercise("(x^2-9)/(x-3)", "=((x-3)(x+3))/(x-3)", "=x+3", "=3+x")], viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        window = open_window(computer)
        sees(computer, "2x+1=7", "5+2·3")
        cloud(computer, "Увійдіть через Google")
        close(computer)
        assert not files and computer.evaluate("localStorage.getItem('mb-own-exercises-v1')") is None
        # A sign-in is enough, the window may stay closed.
        sign_in(computer)
        until(computer, lambda: len(kept()) == 2)
        mine = next(f for f in files.values() if f["appProperties"].get("mmcoMathBoard") == TAG)
        assert files[mine["parents"][0]]["name"] == "MathBoard" and mine["name"] == "MathBoard — власні вправи.json"
        there = open_window(phone)
        sign_in(phone)
        cloud(phone, READY)
        until(phone, lambda: len(names(phone)) == 3)
        assert {"2x+1=7", "5+2·3"} < set(names(phone)) and len(kept()) == 3
        assert there.evaluate("d=>d.scrollWidth<=d.clientWidth+1")
        phone.locator("#mb-own-exercise .mboe-cloud").scroll_into_view_if_needed()
        shot(phone, "phone")
        close(phone)
        print("PASS the exercises saved before meet on both devices", flush=True)

        # A new one from the computer, put on the board of the phone.
        window = open_window(computer)
        until(computer, lambda: len(names(computer)) == 3)
        computer.evaluate("document.querySelector('#mb-own-exercise .mboe-form .mbf-field input').focus()")
        computer.keyboard.type("7-3")
        for i, row in enumerate(["=4", "=2+2", "=1+3"]):
            window.locator("li .mbf-field input").nth(i).click()
            computer.keyboard.type(row)
        window.locator(".mboe-main").click()
        window.wait_for(state="hidden")
        until(computer, lambda: len(kept()) == 4)
        there = open_window(phone)
        until(phone, lambda: len(names(phone)) == 4)
        assert names(phone)[0].replace("−", "-") == "7-3", names(phone)
        there.locator(".mboe-mine>div>button").first.click()
        there.locator(".mboe-main").click()
        there.wait_for(state="hidden")
        assert phone.evaluate("JSON.parse(mb78CloudBoard.snapshot()).pages.flat().filter(o=>o.kind==='order-steps').length") == 1
        print("PASS a new exercise opens on the phone", flush=True)

        # Taken off on the phone it leaves the computer; «Повернути» brings it back there too.
        there = open_window(phone)
        cloud(phone, READY)
        there.locator(".mboe-mine .mboe-drop").nth(0).click()
        assert "на всіх ваших пристроях" in there.locator(".mboe-gone").inner_text()
        until(phone, lambda: sum(1 for v in kept() if v.get("del")) == 1)
        phone.locator("#mb-own-exercise .mboe-gone").scroll_into_view_if_needed()
        shot(phone, "phone-removed")
        open_window(computer)
        until(computer, lambda: len(names(computer)) == 3)
        cloud(computer, READY)
        shot(computer, "computer")
        close(computer)
        there.locator("text=Повернути").click()
        until(phone, lambda: not any(v.get("del") for v in kept()) and len(kept()) == 4)
        open_window(computer)
        until(computer, lambda: len(names(computer)) == 4)
        print("PASS an exercise taken off leaves every device and can be put back", flush=True)

        # No answer from the Drive: the change stays here and goes there later, also after a restart of the page.
        cloud(computer, READY)
        broken.append(1)
        computer.locator("#mb-own-exercise .mboe-drop").last.click()
        cloud(computer, "Ще раз")
        broken.clear()
        load(computer)
        assert len([v for v in kept() if not v.get("del")]) == 4
        sign_in(computer)
        until(computer, lambda: len([v for v in kept() if not v.get("del")]) == 3)
        # A damaged file is not replaced with what this device has.
        mine["raw"] = "{"
        open_window(computer)
        cloud(computer, "пошкоджено")
        assert mine["raw"] == "{" and len(names(computer)) == 3
        # Another teacher on the same computer has a separate list.
        close(computer)
        sign_in(computer, "colleague")
        computer.evaluate("mbOwnExercise.open()")
        until(computer, lambda: names(computer) == [])
        assert kept("colleague") == []
        assert not errors, errors
        browser.close()
    print("PASS a failed save waits, a damaged file stays, teachers do not share a list")
finally:
    server.shutdown()
