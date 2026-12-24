"""Vector names, coordinates, draggable ends and the actions on one or two vectors."""
import json
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1] / "public"
ARROW = '.mb669-tool[aria-label="Вектор"]'


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}"


def wait_ready(page):
    page.wait_for_function("typeof window.mb311RoomBoard?.read==='function' && typeof window.mb19?.selectTool==='function' && !!window.mbRelease112")
    page.wait_for_timeout(2000)


def items(page):
    return json.loads(page.evaluate("window.mb311RoomBoard.read()"))["pages"][0]


def drag(page, start, end):
    page.mouse.move(*start)
    page.mouse.down()
    page.mouse.move((start[0] + end[0]) / 2, (start[1] + end[1]) / 2, steps=3)
    page.mouse.move(*end, steps=3)
    page.mouse.up()
    page.wait_for_timeout(150)


def vector(page, start, end):
    page.click(ARROW)
    drag(page, start, end)


def act(page, key):
    page.click(f'#mb-vector-bar [data-vec="{key}"]')
    page.wait_for_timeout(150)


def bar(page):
    if page.locator("#mb-vector-bar").is_hidden():
        return []
    return page.locator("#mb-vector-bar button").all_inner_texts()


def size(o):
    return round(o["b"]["x"] - o["a"]["x"]), round(o["b"]["y"] - o["a"]["y"])


def named(page, name):
    return next(o for o in items(page) if o.get("vecName") == name)


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(service_workers="block", viewport={"width": 1440, "height": 900})
        ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith(base + "/") else r.abort())
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(base + "/board.html", wait_until="domcontentloaded")
        wait_ready(page)

        # One vector: its coordinates and length are visible at once, one squared cell is one unit.
        vector(page, (400, 600), (560, 500))
        assert bar(page)[:2] == ["a (5; 3)", "|a| = √34 ≈ 5,83"], bar(page)
        # Two vectors drawn one after another can be added without selecting anything.
        vector(page, (400, 600), (460, 400))
        assert bar(page)[:4] == ["a + b", "a − b", "a · b = 28", "∠ 40,6°"], bar(page)
        act(page, "sum")
        assert size(named(page, "a + b")) == (210, -270)
        assert sum(bool(o.get("vecHelper")) for o in items(page)) == 2
        # A repeated action finds the ready result.
        count = len(items(page))
        page.mouse.click(1000, 250)
        assert bar(page) == []
        page.mouse.click(480, 536)
        page.mouse.click(430, 490)
        act(page, "sum")
        assert len(items(page)) == count

        # A vector is picked by its line, its end can be dragged, and results follow it.
        page.mouse.click(1000, 250)
        page.mouse.click(480, 536)
        assert bar(page)[0] == "a (5; 3)", bar(page)
        drag(page, (547, 495), (607, 495))
        assert size(named(page, "a")) == (210, -90) and size(named(page, "a + b")) == (270, -270)
        page.keyboard.press("Control+z")
        page.wait_for_timeout(200)
        assert size(named(page, "a")) == (150, -90) and size(named(page, "a + b")) == (210, -270)

        # The dashed helpers are deleted and restored together with the result.
        page.mouse.click(1000, 250)
        page.mouse.click(540, 401)
        assert bar(page)[0] == "a + b (7; 9)", bar(page)
        page.keyboard.press("Delete")
        page.wait_for_timeout(200)
        assert [o.get("vecName") for o in items(page)] == ["a", "b"]
        page.keyboard.press("Control+z")
        page.wait_for_timeout(200)
        assert len(items(page)) == count

        # Difference, scalar product and angle for vectors with different starting points.
        vector(page, (800, 600), (950, 600))
        vector(page, (1000, 400), (910, 250))
        act(page, "angle")
        angle = next(o for o in items(page) if o["type"] == "angle")
        assert (angle["p2"]["x"] - angle["v"]["x"], angle["p2"]["y"] - angle["v"]["y"]) == (-90, -150)
        page.mouse.click(1300, 700)
        page.mouse.click(880, 586)
        page.mouse.click(955, 325)
        act(page, "dot")
        assert items(page)[-1]["text"] == "c · d = 5 · (−3) + 0 · 5 = −15"
        page.mouse.click(1300, 700)
        page.mouse.click(880, 586)
        page.mouse.click(955, 325)
        act(page, "diff")
        assert size(named(page, "c − d")) == (240, 150)

        # Multiplication by a number and labels on the board.
        page.mouse.click(1300, 700)
        page.mouse.click(955, 325)
        page.fill("#mb-vector-bar input", "abc")
        page.keyboard.press("Enter")
        assert page.locator("#mb-vector-bar input[aria-invalid]").count() == 1
        page.fill("#mb-vector-bar input", "-0,5")
        page.keyboard.press("Enter")
        page.wait_for_timeout(150)
        assert size(named(page, "−0,5d")) == (45, 75)
        act(page, "coords")
        act(page, "length")
        saved = named(page, "−0,5d")
        assert saved["vecXY"] and saved["vecLen"]

        before = items(page)
        page.reload()
        wait_ready(page)
        assert [o.get("vecName") for o in items(page)] == [o.get("vecName") for o in before]

        assert not errors, errors
        browser.close()
finally:
    server.shutdown()
print("PASS vector names, coordinates, draggable ends and actions")
