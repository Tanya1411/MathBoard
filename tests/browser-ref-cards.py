"""Reference cards on the board and the trigonometric circle: signs by quarters, tangent, angles to 360°."""
import json
import os
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1] / "public"
SHOTS = os.environ.get("MB_SHOTS")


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


def models(page, kind):
    return [o for o in items(page) if o.get("kind") == kind]


def press(page, x, y, to=None):
    """Press at a place of the board; the view of a new board is not moved or scaled."""
    box = page.locator("#c").bounding_box()
    page.mouse.move(box["x"] + x, box["y"] + y)
    page.mouse.down()
    if to:
        page.mouse.move(box["x"] + to[0], box["y"] + to[1], steps=5)
    page.mouse.up()
    page.wait_for_timeout(150)


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(service_workers="block", viewport={"width": 1366, "height": 768})
        ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith(base + "/") else r.abort())
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(base + "/board.html")
        wait_ready(page)

        # From the menu to the board: the second card does not cover the first one.
        for card in ("short-multiplication", "powers"):
            page.click('#mb669-menu button[aria-label="Математика"]')
            page.click("text=Довідкові картки >> visible=true")
            page.click(f'#mb-ref-cards [data-card="{card}"]')
            assert not page.locator("#mb-ref-cards").is_visible()
        first, second = models(page, "ref-card")
        assert [first["refCard"], second["refCard"]] == ["short-multiplication", "powers"]
        assert second["b"]["x"] < first["a"]["x"], "cards stand side by side"
        page.keyboard.press("Control+z")
        page.wait_for_timeout(200)
        assert len(models(page, "ref-card")) == 1, "one undo takes one card away"

        # The roots: a card of its own size, drawn with everything in its box.
        page.evaluate("window.mb19.addRefCard('roots')")
        roots = models(page, "ref-card")[-1]
        assert roots["refCard"] == "roots" and roots["b"]["x"] - roots["a"]["x"] > 300
        if SHOTS:
            page.wait_for_timeout(400)
            page.screenshot(path=f"{SHOTS}/na-doshtsi.png")
        page.keyboard.press("Control+z")
        page.wait_for_timeout(200)

        # The quadratic equations: wider than the roots, and the picture in the window is not empty.
        page.evaluate("window.mb19.addRefCard('quadratics')")
        quadratics = models(page, "ref-card")[-1]
        assert quadratics["refCard"] == "quadratics" and quadratics["b"]["x"] - quadratics["a"]["x"] > 300
        if SHOTS:
            page.wait_for_timeout(400)
            page.screenshot(path=f"{SHOTS}/kvadratni-na-doshtsi.png")
        page.keyboard.press("Control+z")
        page.wait_for_timeout(200)

        # A card survives saving and opening; an unknown card does not break the page.
        kept = page.evaluate("JSON.stringify(window.mb408Lesson.validate(window.mb311RoomBoard.read()))")
        assert '"refCard":"short-multiplication"' in kept
        assert page.evaluate("""() => { const c = document.createElement('canvas').getContext('2d');
            window.mbRefCards.draw(c, 'constructor', 0, 0, 200, 100, {}); return window.mbRefCards.size(c, 'constructor', {}); }""") is None

        # The circle: a tap on a function under it shows its signs, one more tap hides them.
        page.evaluate("window.mb19.addTrigCircle({x: 400, y: 260})")
        circle = models(page, "trig-circle")[0]
        x, y = circle["a"]["x"], circle["b"]["y"] - 20
        width = circle["b"]["x"] - circle["a"]["x"]
        for name, part in (("sin", 1), ("cos", 3), ("tg", 5)):
            press(page, x + width * part / 6, y)
            assert models(page, "trig-circle")[0]["trigShow"] == name
        press(page, x + width * 5 / 6, y)
        after = models(page, "trig-circle")[0]
        assert after["trigShow"] == "" and after["a"] == circle["a"], "the circle stays in its place"

        # The point is dragged to the third quarter and stops at 240°.
        height = circle["b"]["y"] - circle["a"]["y"]
        cx, cy = x + width / 2, circle["a"]["y"] + (height - 58) / 2 + 4
        radius = min(width, height - 66) * 0.38
        press(page, cx + radius * 0.866, cy - radius * 0.5, (cx - radius * 0.51, cy + radius * 0.86))
        assert models(page, "trig-circle")[0]["trigDeg"] == 240

        # A pupil on the teacher's board does not open the cards.
        page.evaluate("() => { window.mbPupil = true; window.mbRefCards.open(); }")
        assert page.locator("#mb-ref-cards[open]").count() == 0
        assert not errors, errors
        browser.close()
    print("Reference cards and the trigonometric circle: OK")
finally:
    server.shutdown()
