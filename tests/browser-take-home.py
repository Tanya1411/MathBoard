"""Examples nobody has written at go to the homework at the end of the lesson, each with its words, answer and writing."""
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
sockets, lines, keys, errors = {}, {}, itertools.count(1), []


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
        result = exchange(data)
        return r.fulfill(status=result["status"], headers=headers, body=json.dumps(result["body"]))
    return r.continue_() if url.startswith((base, "blob:")) else r.abort()


def member(browser, room, token, role, **options):
    ctx = browser.new_context(service_workers="block", locale="uk-UA", device_scale_factor=2 if SHOTS else 1, **options)
    session = {"room": room["room"], "token": token, "role": role, "expires": room["expires"], "endpoint": API}
    if role == "owner":
        session["invite"] = room["invite"]
    ctx.add_init_script("if(location.origin!=='null'&&!sessionStorage.getItem('mb310-room-session'))sessionStorage.setItem('mb310-room-session'," + json.dumps(json.dumps(session)) + ")")
    ctx.route("**/*", route)
    ctx.set_default_timeout(12000)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))

    def connect(ws):
        key = next(keys)
        sockets[key] = ws
        lines[page] = key

        def receive(data):
            exchange({"action": "fixture-socket", "key": key, **({"room": room["room"], "ticket": data} if data.startswith("ticket.") else {"data": data})})

        ws.on_message(receive)

    page.route_web_socket(re.compile(r"^wss://rooms\.fixture\.invalid/"), connect)
    # Playwright does not show the requested protocols to the mock; repeat the ticket as the first message.
    page.add_init_script("""{const Native=window.WebSocket;window.WebSocket=class extends Native{constructor(url,protocols){super(url);
      const ticket=[protocols].flat().find(p=>p?.startsWith('ticket.'));if(ticket)this.addEventListener('open',()=>super.send(ticket))}}}""")
    page.goto(f"{base}/board.html?mbWorkspace={room['room'][:32]}&mbOnlineRoom={room['room']}", wait_until="domcontentloaded")
    page.wait_for_function("window.mb19?.selectTool&&/Збережено|перегляд/.test(document.querySelector('#mb311-sync-badge')?.textContent)", timeout=20000)
    page.wait_for_timeout(700)
    return page


def shot(page, name):
    if SHOTS:
        page.wait_for_timeout(300)
        page.screenshot(path=f"{SHOTS}/{name}.png")


def text(n, x, y, words, **more):
    return {"_id": n, "type": "text", "a": {"x": x, "y": y}, "text": words, "fs": 26, "color": "#172033", **more}


def held(page):
    """The whole board as this browser holds it."""
    return page.evaluate("JSON.parse(mb78CloudBoard.snapshot())")


def stored(owner):
    return json.loads(call(action="board-read", **owner)["raw"])


def draw(page, tool, y, x0=100, x1=340):
    page.evaluate("t=>mb19.selectTool(t)", tool)
    a, b = page.evaluate("""([y,x0,x1])=>{const v=mb311RoomBoard.cursorView();return [x0,x1].map(x=>{const p=mb311RoomBoard.cursorProject({page:v.page,x,y});return [v.left+p.x,v.top+p.y]})}""", [y, x0, x1])
    page.mouse.move(*a)
    page.mouse.down()
    page.mouse.move((a[0] + b[0]) / 2, a[1], steps=6)
    page.mouse.move(*b, steps=6)
    page.mouse.up()
    page.wait_for_timeout(200)


def wait_for(check, page, seconds=10):
    for _ in range(int(seconds * 5)):
        if check():
            return
        page.wait_for_timeout(200)
    raise AssertionError("did not happen in time")


RED = {"color": "#17597a", "b": 1}


def styled(words):
    """Numbers are bold, as in the lessons of the course."""
    return [RED if ch.isdigit() or ch == "." else None for ch in words]


def lesson(home=True):
    """The numbers of two examples stand in one text, as in the lessons of the course."""
    numbers, things, blocks = itertools.count(1), [], []

    def stage(mark, name, y, height=520):
        blocks.append({"name": name, "x": 0, "y": y, "w": 1200, "h": height, "stage": mark})
        return {"lessonStage": mark, "teacherOnly": mark}

    def put(x, y, words, **more):
        things.append(text(next(numbers), x, y, words, **more))

    def line(x0, y0, x1, y1, **more):
        things.append({"_id": next(numbers), "type": "line", "a": {"x": x0, "y": y0}, "b": {"x": x1, "y": y1}, "color": "#999999", "size": 1, **more})

    mine = stage("s1", "Правило", 0)
    put(30, 0, "Правило", **mine)
    put(30, 60, "1. Перенеси число\n2. Поділи", **mine)
    for mark, name, y, first in (("s2", "Разом", 900, 1), ("s3", "Самостійно", 1800, 3)):
        mine = stage(mark, name, y)
        put(30, y, name, **mine)
        put(30, y + 60, "Правило\n1. Перенеси\n2. Поділи", **mine)
        words = f"{first}." + "\n" * 8 + f"Розв’яжіть\n\n{first + 1}."
        put(480, y + 60, words, fs=30, mb698Styles=styled(words), **mine)
        for k, top in enumerate((60, 360)):
            put(530, y + top, f"{first + k}x = {first + k}0", **mine)
            put(1000, y + top + 30, f"x = 10 ({first + k})", lessonStage=mark, teacherOnly=f"{mark}-{k}")
        line(480, y + 290, 1180, y + 290, **mine)
        line(1168, y + 520, 1180, y + 520, **mine)
    mine = stage("s4", "Міні-перевірка", 2700)
    put(30, 2700, "Міні-перевірка", **mine)
    put(30, 2760, "Обчисліть\n\n1.", fs=30, **mine)
    put(600, 2820, "2.", fs=30, **mine)
    put(80, 2820, "7 + 7", **mine)
    put(650, 2820, "8 + 8", **mine)
    line(1168, 3220, 1180, 3220, **mine)
    mine = stage("s5", "Додаткові приклади", 3600)
    put(30, 3600, "1. Запасний приклад", **mine)
    if home:
        mine = stage("s6", "Домашнє завдання", 4500)
        put(30, 4500, "Домашнє завдання", **mine)
        put(30, 4560, "1." + "\n" * 6 + "2.", fs=30, **mine)
        put(80, 4560, "вдома один", **mine)
        put(80, 4740, "вдома два", **mine)
        line(1168, 5020, 1180, 5020, **mine)
    return {"pi": 0, "pages": [things], "lessonV4": {"title": "Рівняння", "grade": "8", "goal": "", "pages": [{"title": "Урок 1", "notes": "", "studentLocked": True, "blocks": blocks}]}}


def start(browser, board, size):
    room = call(action="create", teacherToken="fixture")
    owner = {"room": room["room"], "token": room["token"]}
    call(action="board-write", base=0, raw=json.dumps(board), **owner)
    guest = call(action="join", room=room["room"], token=room["invite"])
    for m in call(action="status", **owner)["members"]:
        if m["role"] != "owner":
            call(action="role-set", id=m["id"], role="editor", **owner)
    return owner, member(browser, room, room["token"], "owner", viewport={"width": 1366, "height": 768}), member(browser, room, guest["token"], "editor", **size)


def things(owner):
    return {o["_id"]: o for o in stored(owner)["pages"][0]}


def shape(owner):
    """Everything that the way back must restore; numbers as they are seen."""
    board = stored(owner)
    look = lambda v: round(v, 1) if isinstance(v, (int, float)) and not isinstance(v, bool) else {k: look(x) for k, x in v.items()} if isinstance(v, dict) else [look(x) for x in v] if isinstance(v, list) else v
    return {o["_id"]: look(o) for o in board["pages"][0]}, [{k: v for k, v in b.items() if k not in "xywh"} for b in board["lessonV4"]["pages"][0]["blocks"]]


def one(owner, words):
    found = [o for o in things(owner).values() if o.get("text") == words]
    assert len(found) == 1, (words, found)
    return found[0]


try:
    with sync_playwright() as pw:
        path = "/opt/pw-browsers/chromium"
        browser = pw.chromium.launch(**({"executable_path": path} if os.environ.get("MB_SANDBOX") and os.path.exists(path) else {}))
        owner, teacher, pupil = start(browser, lesson(), {"viewport": {"width": 1200, "height": 768}})
        stage = lambda name: teacher.locator("#mb-stages .list button", has_text=name).first
        carry, again, panel = teacher.locator("#mb-stages .carry"), teacher.locator("#mb-stages .again"), teacher.locator("#mb-carry")
        pick = lambda name: panel.locator(f".pick[aria-label^='{name}']")
        sees = lambda words: any(o.get("text") == words for o in held(pupil)["pages"][0])

        # The pupil writes at the first example alone, and begins the fourth.
        stage("Разом").click()
        wait_for(lambda: sees("1x = 10"), pupil)
        assert not carry.is_visible(), "only at the homework"
        pupil.wait_for_timeout(800)
        draw(pupil, "pen", 1040, 560, 760)
        wait_for(lambda: sum(o["type"] == "pen" for o in things(owner).values()) == 1, pupil)
        stage("Самостійно").click()
        wait_for(lambda: sees("4x = 40"), pupil)
        pupil.wait_for_timeout(800)
        draw(pupil, "pen", 2230, 560, 760)
        draw(pupil, "eraser", 2230, 600, 640)
        wait_for(lambda: sum(o["type"] in ("pen", "eraser") for o in things(owner).values()) == 3, pupil)

        # At the homework the button is there. What has writing is not chosen, and neither are the spare examples.
        stage("Домашнє").click()
        carry.wait_for()
        pupil.wait_for_timeout(600)
        before = shape(owner)
        carry.click()
        panel.wait_for()
        assert panel.locator(".part > span").all_inner_texts()[:3] == ["Разом", "Самостійно", "Міні-перевірка"], "no rule among the examples"
        state = {b.get_attribute("aria-label"): b.get_attribute("aria-pressed") for b in panel.locator(".pick").all()}
        assert state == {"Разом, № 1, уже є записи": "false", "Разом, № 2": "true", "Самостійно, № 3": "true", "Самостійно, № 4, уже є записи": "false",
                         "Міні-перевірка, № 1": "true", "Міні-перевірка, № 2": "true", "Додаткові приклади, № 1": "false"}, state
        shot(teacher, "nevykonane-vikno")
        main = panel.locator(".main")
        assert main.inner_text() == "Перенести 4 приклади"
        # The teacher also takes the example that was only begun, and leaves one of the last two.
        pick("Самостійно, № 4").click()
        pick("Міні-перевірка, № 2").click()
        assert main.inner_text() == "Перенести 4 приклади"
        main.click()
        panel.wait_for(state="detached")
        wait_for(lambda: sees("Не встигли на уроці"), pupil)
        after = things(owner)
        old = before[0]
        moved = lambda o: (round(after[o]["a"]["x"] - old[o]["a"]["x"]), round(after[o]["a"]["y"] - old[o]["a"]["y"]))
        by = {o.get("text"): i for i, o in old.items() if o.get("text")}
        for task, answer, number in (("2x = 20", "x = 10 (2)", "Розв’яжіть\n\n3."), ("3x = 30", "x = 10 (3)", "4."), ("4x = 40", "x = 10 (4)", "Розв’яжіть\n\n5."), ("7 + 7", None, "6.")):
            i, label = by[task], one(owner, number)
            assert after[i]["lessonStage"] == "s6" and "teacherOnly" not in after[i], after[i]
            assert after[i]["a"]["x"] > 1200 and moved(i)[1] > 1000, "to the right of the homework"
            # The number stands where it stood beside the example.
            deep = number.count("\n")
            assert abs(after[i]["a"]["x"] - label["a"]["x"] - 50) <= 1 and abs(after[i]["a"]["y"] - label["a"]["y"] - 30 * deep) <= 1, (after[i], label)
            if answer:
                assert moved(by[answer]) == moved(i) and after[by[answer]]["teacherOnly"] == old[by[answer]]["teacherOnly"], "the answer stays hidden"
                assert not sees(answer)
        assert one(owner, "Розв’яжіть\n\n3.")["mb698Styles"][-2:] == [RED, RED]
        # Writing goes with its example: with the erasing of the fourth, and not at all for the first.
        marks = [i for i, o in old.items() if o["type"] in ("pen", "eraser")]
        way = lambda i: (round(after[i]["pts"][0]["x"] - old[i]["pts"][0]["x"]), round(after[i]["pts"][0]["y"] - old[i]["pts"][0]["y"]))
        assert [way(i) for i in marks] == [(0, 0), moved(by["4x = 40"]), moved(by["4x = 40"])], [way(i) for i in marks]
        assert all(after[i].get("studentWork") for i in marks)
        # The first example and the words above both of the last ones are where they were.
        assert moved(by["1x = 10"]) == (0, 0) and after[by["1." + "\n" * 8 + "Розв’яжіть\n\n2."]]["text"].rstrip() == "1."
        rest = after[by["Обчисліть\n\n1."]]
        assert rest["text"].split("\n")[0] == "Обчисліть" and "1." not in rest["text"]
        assert sum(o.get("text") == "Обчисліть" for o in after.values()) == 1, "the words are repeated at the homework"
        wait_for(lambda: teacher.evaluate("mbBoardPages.list()[0].blocks.at(-1)").get("w", 0) > 1900, teacher)
        assert len(stored(owner)["lessonV4"]["pages"][0]["blocks"]) == 6, "still one homework"
        shot(teacher, "nevykonane-vchytel")
        shot(pupil, "nevykonane-uchen")

        # One tap brings everything back, with what the pupil has written at the new place.
        spot = after[by["3x = 30"]]["a"]
        pupil.evaluate("([x,y])=>mbBoardPages.showBlock({x:x-50,y:y-50,w:600,h:300})", [spot["x"], spot["y"]])
        pupil.wait_for_timeout(300)
        draw(pupil, "pen", spot["y"] + 90, spot["x"] + 20, spot["x"] + 200)
        wait_for(lambda: len(things(owner)) == len(after) + 1, pupil)
        new = next(o for i, o in things(owner).items() if i not in after)
        teacher.wait_for_timeout(800)
        assert again.inner_text() == "Повернути в урок"
        again.click()
        wait_for(lambda: not sees("Не встигли на уроці"), pupil)
        back = shape(owner)
        late = back[0].pop(new["_id"])
        assert back == before, [(back[0].get(i), o) for i, o in before[0].items() if back[0].get(i) != o]
        assert abs(late["pts"][0]["x"] - new["pts"][0]["x"] + moved(by["3x = 30"])[0]) <= 1

        # Everything goes: the stages keep their headings and offer nothing more.
        carry.wait_for()
        carry.click()
        for name in ("Разом, № 1", "Самостійно, № 3", "Самостійно, № 4"):
            pick(name).click()
        main.click()
        wait_for(lambda: sees("Не встигли на уроці"), pupil)
        carry.wait_for(state="hidden")
        assert one(owner, "Самостійно")["a"]["y"] == 1800
        assert [g["name"] for g in teacher.evaluate("mbBoardPages.unfinished().map(g=>({name:g.name}))")] == ["Додаткові приклади"]

        # Without a homework stage one is made under everything, from the menu of the page. A phone shows it in parts.
        owner, teacher, phone = start(browser, lesson(False), {"viewport": {"width": 390, "height": 780}, "has_touch": True, "is_mobile": True})
        teacher.click("#mb-page-blocks")
        teacher.locator("#mb-page-menu [data-carry]").click()
        shot(teacher, "nevykonane-bez-domashnoho")
        teacher.locator("#mb-carry .main").click()
        home = phone.locator("#mb-homework-go")
        home.wait_for()
        home.tap()
        phone.wait_for_timeout(800)
        assert "3x = 30" in [o.get("text") for o in held(phone)["pages"][0]]
        shot(phone, "nevykonane-telefon")
        made = stored(owner)["lessonV4"]["pages"][0]["blocks"][-1]
        assert made["name"] == "Домашнє завдання" and one(owner, "Домашнє завдання")["a"]["y"] > 3600
        assert not phone.locator("#mb-carry").count() and not phone.evaluate("mbBoardPages.unfinished().length"), "only the teacher has it"

        # Into a homework that is still closed nothing is shown too early.
        owner, teacher, pupil = start(browser, lesson(), {"viewport": {"width": 1200, "height": 768}})
        teacher.locator("#mb-stages .list button", has_text="Самостійно").first.click()
        wait_for(lambda: any(o.get("text") == "3x = 30" for o in held(pupil)["pages"][0]), pupil)
        teacher.click("#mb-page-blocks")
        teacher.locator("#mb-page-menu [data-carry]").click()
        teacher.locator("#mb-carry .main").click()
        wait_for(lambda: one(owner, "3x = 30")["lessonStage"] == "s6", teacher)
        wait_for(lambda: not any(o.get("text") == "3x = 30" for o in held(pupil)["pages"][0]), pupil)
        teacher.locator("#mb-stages .list button", has_text="Домашнє").first.click()
        wait_for(lambda: any(o.get("text") == "3x = 30" for o in held(pupil)["pages"][0]), pupil)
        browser.close()
    assert not errors, errors
finally:
    api.kill()
    server.shutdown()
print("PASS unfinished examples go to the homework and come back")
