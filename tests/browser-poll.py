"""A vote А–Г during a lesson: teacher's computer, a pupil's phone that may only watch, and a second pupil, against the real Worker code."""
import itertools
import json
import os
import re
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
sockets, keys, actions, errors = {}, itertools.count(1), [], []


def exchange(data):
    api.stdin.write(json.dumps(data) + "\n")
    api.stdin.flush()
    result = json.loads(api.stdout.readline())
    for item in result.get("sockets", []):
        ws = sockets.get(item["socket"])
        if ws and item.get("closed"):
            sockets.pop(item["socket"])
            ws.close()
        elif ws:
            ws.send(item["data"])
    return result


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
        actions.append(data["action"])
        result = exchange(data)
        return r.fulfill(status=result["status"], headers=headers, body=json.dumps(result["body"]))
    return r.continue_() if url.startswith((base, "blob:")) else r.abort()


def member(browser, room, token, role, live=True, **options):
    ctx = browser.new_context(service_workers="block", locale="uk-UA", device_scale_factor=2 if SHOTS else 1, **options)
    session = {"room": room["room"], "token": token, "role": role, "expires": room["expires"], "endpoint": API}
    if role == "owner":
        session["invite"] = room["invite"]
    ctx.add_init_script("if(location.origin!=='null'&&!sessionStorage.getItem('mb310-room-session'))sessionStorage.setItem('mb310-room-session'," + json.dumps(json.dumps(session)) + ")")
    ctx.route("**/*", route)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))

    def connect(ws):
        key = next(keys)
        sockets[key] = ws

        def receive(data):
            exchange({"action": "fixture-socket", "key": key, **({"room": room["room"], "ticket": data} if data.startswith("ticket.") else {"data": data})})

        def gone(*_):
            if sockets.pop(key, None):
                exchange({"action": "fixture-socket", "key": key, "closed": True})

        ws.on_message(receive)
        ws.on_close(gone)

    if live:
        page.route_web_socket(re.compile(r"^wss://rooms\.fixture\.invalid/"), connect)
        # Playwright does not show the requested protocols to the mock; repeat the ticket as the first message.
        page.add_init_script("""{const Native=window.WebSocket;window.WebSocket=class extends Native{constructor(url,protocols){super(url);
          const ticket=[protocols].flat().find(p=>p?.startsWith('ticket.'));if(ticket)this.addEventListener('open',()=>super.send(ticket))}}}""")
    else:
        page.add_init_script("window.WebSocket=undefined")
    page.goto(f"{base}/board.html?mbWorkspace={room['room'][:32]}&mbOnlineRoom={room['room']}", wait_until="domcontentloaded")
    page.wait_for_function("window.mb19?.selectTool&&/Збережено|перегляд/.test(document.querySelector('#mb311-sync-badge')?.textContent)", timeout=20000)
    page.wait_for_timeout(700)
    return page


def text(page, part, timeout=6000):
    page.wait_for_function("t=>document.querySelector('#mb-room-poll')?.innerText.includes(t)", arg=part, timeout=timeout)


def shot(page, name):
    if SHOTS:
        page.wait_for_timeout(200)
        page.screenshot(path=f"{SHOTS}/{name}.png")


def inside(page):
    """The vote is on the screen as a whole and its buttons are not covered."""
    assert page.evaluate("""(()=>{const box=document.querySelector('#mb-room-poll'),r=box.getBoundingClientRect();
      return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&box.scrollWidth<=box.clientWidth&&
       [...box.querySelectorAll('button')].every(b=>{const q=b.getBoundingClientRect();return b.contains(document.elementFromPoint(q.left+q.width/2,q.top+q.height/2))})})()""")


try:
    with sync_playwright() as pw:
        path = "/opt/pw-browsers/chromium"
        browser = pw.chromium.launch(**({"executable_path": path} if os.environ.get("MB_SANDBOX") and os.path.exists(path) else {}))
        room = call(action="create", teacherToken="fixture")
        owner = {"room": room["room"], "token": room["token"]}
        call(action="board-write", base=0, raw=json.dumps({"pi": 0, "pages": [[{"_id": 1, "type": "text", "a": {"x": 60, "y": 70}, "text": "Скільки коренів має рівняння x² − 5x + 6 = 0?", "fs": 26, "color": "#172033"}]]}), **owner)
        guests = []
        for alias in ("Оля", "Марко"):
            guest = call(action="join", room=room["room"], token=room["invite"])
            call(action="alias-set", room=room["room"], token=guest["token"], alias=alias)
            guests.append(guest)
        teacher = member(browser, room, room["token"], "owner", viewport={"width": 1366, "height": 768})
        phone = member(browser, room, guests[0]["token"], "viewer", viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        # The second pupil has no live connection and learns about the vote from the usual polling.
        slow = member(browser, room, guests[1]["token"], "viewer", live=False, viewport={"width": 1100, "height": 720})
        assert not teacher.locator("#mb-room-poll").count() and not phone.locator("#mb-room-poll").count()

        teacher.click("#mb669-menu .mb670-service")
        shot(teacher, "button")
        teacher.locator("#mb-room-panel [data-poll]").click()
        text(teacher, "Відповіли 0 з 2")
        for page in (phone, slow):
            text(page, "Оберіть відповідь")
            assert page.locator("#mb-room-poll [data-letter]").count() == 4
            inside(page)
        shot(phone, "phone")
        actions.clear()

        # One tap answers, although this pupil may only watch the board; the answer can be changed.
        phone.locator("#mb-room-poll [data-letter='А']").tap()
        text(teacher, "Відповіли 1 з 2")
        phone.locator("#mb-room-poll [data-letter='Б']").tap()
        text(phone, "Її можна змінити")
        slow.locator("#mb-room-poll [data-letter='В']").click()
        text(teacher, "Відповіли 2 з 2")
        teacher.wait_for_function("[...document.querySelectorAll('#mb-room-poll [data-tally]')].map(e=>e.textContent).join()==='0,1,1,0'")
        assert teacher.locator("#mb-room-poll [data-names]").all_inner_texts() == ["Оля", "Марко"]
        assert actions.count("poll-vote") == 3
        for page in (phone, slow):
            assert not page.evaluate("/Оля|Марко/.test(document.querySelector('#mb-room-poll').innerText)")
        inside(teacher)
        shot(teacher, "teacher-open")

        # While the screen is shown, neither names nor the course of the vote can be seen.
        teacher.evaluate("document.body.insertAdjacentHTML('beforeend','<div id=mb-livekit-panel data-starting-share></div>')")
        assert not teacher.locator("#mb-room-poll [data-names]").first.is_visible()
        assert not teacher.locator("#mb-room-poll [data-tally]").first.is_visible()
        teacher.evaluate("document.querySelector('#mb-livekit-panel').remove()")

        # Five letters for НМТ, on the way.
        teacher.get_by_role("button", name="Додати Д").click()
        phone.wait_for_function("document.querySelectorAll('#mb-room-poll [data-letter]').length===5")
        inside(phone)
        assert phone.locator("#mb-room-poll [aria-pressed=true]").inner_text() == "Б"

        # The right letter ends the vote with one click and shows it to everybody.
        teacher.locator("#mb-room-poll [data-letter='Б']").click()
        text(teacher, "Завершено")
        text(phone, "Правильно! Відповідь: Б")
        text(slow, "Правильна відповідь: Б. Ваша: В")
        assert phone.locator("#mb-room-poll [data-letter='А']").is_disabled()
        shot(teacher, "teacher-result")
        shot(phone, "phone-result")
        shot(slow, "pupil-result")
        phone.locator("#mb-room-poll").get_by_role("button", name="Закрити").tap()
        assert not phone.locator("#mb-room-poll").count()

        # The next vote opens again for everybody and remembers the number of letters.
        teacher.get_by_role("button", name="Нове голосування").click()
        text(phone, "Оберіть відповідь")
        assert phone.locator("#mb-room-poll [data-letter]").count() == 5
        # A late answer is refused in plain words.
        slow_id = call(action="status", **owner)["poll"]["id"]
        call(action="poll-finish", id=slow_id, **owner)
        text(phone, "Голосування завершено")
        teacher.locator("#mb-room-poll").get_by_role("button", name="Закрити").click()
        for page in (teacher, phone, slow):
            page.wait_for_function("!document.querySelector('#mb-room-poll')")

        # The board itself is untouched, and a teacher's phone has room for the vote too.
        assert teacher.evaluate("JSON.parse(mb311RoomBoard.read()).pages[0].length") == 1
        teacher.set_viewport_size({"width": 390, "height": 844})
        teacher.evaluate("document.querySelector('#mb-room-panel [data-close]')?.click()")
        call(action="poll-start", size=4, **owner)
        text(teacher, "Відповіли 0")
        inside(teacher)
        shot(teacher, "teacher-phone")
        assert not errors, errors
        browser.close()
    print("A vote works on a phone and a computer, with and without a live connection.")
finally:
    api.kill()
    server.shutdown()
