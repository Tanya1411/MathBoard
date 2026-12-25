"""A figure drawn by hand becomes a live one: hold the pen still, or press the button beside a closed figure."""
import json
import math
import os
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1] / "public"
SHOTS = os.environ.get("MB_SHOTS")
CHIP = "#mb-sketch-chip"
UNTIDY = [[[61, 35], [61, 25], [65, 17], [75, 16], [83, 13], [92, 15], [100, 16], [108, 17], [114, 20], [120, 21], [126, 22], [133, 20], [139, 19], [146, 19], [153, 20], [161, 20], [172, 18], [181, 21], [184, 30], [186, 38], [186, 47], [185, 55], [185, 62], [185, 69], [185, 76], [185, 82], [184, 89], [183, 95], [182, 102], [181, 109], [180, 117], [180, 126], [178, 136], [171, 141], [156, 133], [147, 130], [141, 130], [135, 132], [129, 134], [124, 134], [117, 134], [111, 136], [104, 139], [96, 140], [88, 139], [80, 138], [72, 136], [63, 134], [61, 124], [60, 115], [59, 107], [58, 100], [58, 93], [58, 86], [58, 79], [58, 72], [58, 65], [59, 58], [59, 51], [60, 44]], [[64, 163], [71, 159], [79, 156], [87, 154], [95, 154], [102, 154], [110, 155], [116, 156], [124, 156], [130, 157], [137, 159], [144, 160], [151, 161], [158, 163], [167, 164], [174, 167], [176, 176], [178, 184], [179, 192], [179, 199], [180, 206], [182, 212], [184, 219], [185, 226], [185, 233], [185, 240], [184, 248], [183, 256], [182, 264], [177, 271], [171, 276], [163, 279], [156, 281], [147, 281], [140, 282], [133, 283], [127, 283], [120, 284], [113, 284], [107, 284], [99, 285], [91, 287], [82, 287], [73, 287], [64, 284], [59, 277], [57, 268], [56, 258], [56, 250], [56, 242], [56, 235], [56, 229], [56, 222], [56, 216], [56, 209], [55, 202], [54, 194], [52, 184], [53, 175], [54, 166]]]


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}"


def shaky(corners):
    """The way a hand goes through the corners: the sides bend a little."""
    out = [corners[0]]
    for a, b in zip(corners, corners[1:]):
        n = max(4, int(math.dist(a, b) / 9))
        for i in range(1, n + 1):
            t = i / n
            bend = math.sin(t * math.pi) * 2.5 + math.sin(t * 23) * .8
            length = math.dist(a, b)
            out.append((a[0] + (b[0] - a[0]) * t - (b[1] - a[1]) / length * bend, a[1] + (b[1] - a[1]) * t + (b[0] - a[0]) / length * bend))
    return out


def oval(x, y, rx, ry, k=.02):
    return [(x + rx * (1 + k * math.cos(2 * t)) * math.cos(t), y + ry * (1 + k * math.cos(2 * t)) * math.sin(t)) for t in [i * 6.4 / 60 - 1 for i in range(61)]]


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(service_workers="block", locale="uk-UA", viewport={"width": 1440, "height": 900}, device_scale_factor=2 if SHOTS else 1)
        ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith((base + "/", "blob:")) else r.abort())
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(base + "/board.html", wait_until="domcontentloaded")
        page.wait_for_function("typeof window.mb311RoomBoard?.read==='function' && typeof window.mb19?.selectTool==='function' && !!window.mbRelease112")
        page.wait_for_timeout(2000)

        def items():
            return json.loads(page.evaluate("window.mb311RoomBoard.read()"))["pages"][0]

        def types():
            return [o["type"] for o in items()]

        def tool(name=None):
            if name:
                page.evaluate("t=>mb19.selectTool(t)", name)
            return page.evaluate("mb19.getState().tool")

        def stroke(points, hold=False, up=True):
            page.mouse.move(*points[0])
            page.mouse.down()
            for p in points[1:]:
                page.mouse.move(*p)
            if hold:
                page.wait_for_timeout(850)
            if up:
                page.mouse.up()
                page.wait_for_timeout(200)

        def shot(name):
            if SHOTS:
                page.screenshot(path=os.path.join(SHOTS, name + ".png"))

        def clear():
            page.evaluate("mb19.selectTool('pen')")
            for _ in range(40):
                if not items():
                    return
                page.keyboard.press("Control+z")
                page.wait_for_timeout(40)
            raise AssertionError(types())

        tool("pen")
        triangle = [(330, 520), (640, 522), (520, 330), (333, 516)]

        # Holding the pen shows the figure at once; the pen stays in the hand.
        stroke(shaky(triangle), hold=True, up=False)
        shot("trymannia")
        page.mouse.up()
        page.wait_for_timeout(200)
        assert types() == ["scal"], types()
        figure = items()[0]
        assert figure["namesOff"] if "namesOff" in figure else not figure.get("showMarks"), figure
        assert all(abs(v / 30 - round(v / 30)) < 1e-6 for p in figure["vertices"] for v in (p["x"], p["y"])), figure
        assert tool() == "pen"
        assert page.locator(CHIP).inner_text() == "Властивості"
        shot("hotova-fihura")
        # One press opens its own panel, and a corner can be dragged like on any figure.
        page.click(CHIP)
        page.locator("#object-inspector.open").wait_for()
        assert page.locator("#object-inspector .oi-title").inner_text() == "Різносторонній трикутник"
        shot("vlastyvosti")
        box = page.locator("#c").bounding_box()
        top = min(figure["vertices"], key=lambda p: p["y"])
        x, y = top["x"] + box["x"], top["y"] + box["y"]
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + 30, y - 30, steps=5)
        page.mouse.up()
        page.wait_for_timeout(200)
        assert min(p["y"] for p in items()[0]["vertices"]) < top["y"] - 20
        page.keyboard.press("Control+z")
        page.wait_for_timeout(100)
        # One step back returns the handwriting, the next one removes it.
        page.keyboard.press("Control+z")
        page.wait_for_timeout(100)
        assert types() == ["pen"], types()
        clear()
        print("PASS hold: live figure on the squares, panel, undo returns the drawing", flush=True)

        # Without holding nothing changes by itself: a button offers it.
        stroke(shaky([(330, 300), (650, 303), (648, 480), (331, 478), (333, 304)]))
        assert types() == ["pen"]
        assert page.locator(CHIP).inner_text() == "Зробити фігурою"
        shot("knopka")
        page.click(CHIP)
        page.wait_for_timeout(150)
        assert types() == ["rect"], types()
        # The next line removes the button.
        stroke(shaky([(800, 300), (900, 340)]))
        assert page.locator(CHIP).is_hidden() and types() == ["rect", "pen"]
        clear()
        # Sides drawn one by one, in any direction.
        for side in ([(330, 520), (640, 520)], [(640, 518), (332, 262)], [(330, 260), (330, 522)]):
            stroke(shaky(side))
        assert types() == ["pen"] * 3
        page.click(CHIP)
        page.wait_for_timeout(150)
        assert types() == ["rtri"], types()
        clear()
        # Two untidy squares from a real lesson: wavy sides, rounded corners, a gap at the corner.
        for hold, points in ((True, UNTIDY[0]), (False, UNTIDY[1])):
            stroke([(x * 1.2 + 380, y * 1.2 + 200) for x, y in points], hold=hold)
            if not hold:
                shot("nedbalyi")
                page.click(CHIP)
                page.wait_for_timeout(150)
            assert types() == ["sq"], types()
            clear()
        print("PASS button for a closed figure and for separate sides", flush=True)

        for want, points in {
            "circle": oval(500, 420, 120, 120),
            "ellipse": oval(500, 420, 180, 100),
            "sq": shaky([(400, 300), (602, 303), (598, 502), (402, 498), (401, 304)]),
            "rhomb": shaky([(350, 420), (500, 330), (650, 420), (500, 510), (353, 422)]),
            "trap": shaky([(330, 510), (660, 510), (570, 360), (420, 360), (333, 505)]),
            "par": shaky([(330, 510), (570, 510), (660, 360), (420, 360), (333, 505)]),
            "line": shaky([(330, 420), (640, 430)]),
            "arrow": shaky([(330, 500), (640, 350), (600, 345), (640, 350), (622, 388)]),
        }.items():
            stroke(points, hold=True)
            got = items()
            assert [o["type"] for o in got] == [want], (want, got)
            clear()
        print("PASS circle, ellipse, quadrilaterals, segment, vector", flush=True)

        # Writing stays writing: small signs, unknown figures, moving on after the hold, other tools.
        stroke(oval(400, 400, 13, 19), hold=True)
        stroke(shaky([(500, 400), (530, 400)]), hold=True)
        stroke(shaky([(600, 300), (700, 500), (800, 300), (900, 500)]), hold=True)
        assert types() == ["pen"] * 3 and page.locator(CHIP).is_hidden(), types()
        clear()
        page.wait_for_timeout(100)
        points = shaky(triangle)
        page.mouse.move(*points[0])
        page.mouse.down()
        for p in points[1:]:
            page.mouse.move(*p)
        page.wait_for_timeout(850)
        page.mouse.move(420, 600, steps=5)
        page.mouse.up()
        page.wait_for_timeout(200)
        assert types() == ["pen"], types()
        clear()
        for name in ("smartwrite", "marker"):
            tool(name)
            stroke(shaky(triangle), hold=True)
            tool("pen")
            page.wait_for_timeout(300)
            assert not {"scal", "tri", "rtri"} & set(types()) and page.locator(CHIP).is_hidden(), (name, types())
            clear()
        print("PASS writing, the marker and neat writing are left alone", flush=True)

        # The figure is an ordinary object after a reload.
        stroke(shaky(triangle), hold=True)
        page.wait_for_timeout(600)
        page.reload(wait_until="domcontentloaded")
        page.wait_for_function("typeof window.mb311RoomBoard?.read==='function' && typeof window.mb19?.selectTool==='function'")
        page.wait_for_timeout(1500)
        assert types() == ["scal"], types()
        assert not errors, errors
        ctx.close()

        # A finger on a phone.
        ctx = browser.new_context(service_workers="block", locale="uk-UA", viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, device_scale_factor=2)
        ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith((base + "/", "blob:")) else r.abort())
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(base + "/board.html", wait_until="domcontentloaded")
        page.wait_for_function("typeof window.mb311RoomBoard?.read==='function' && typeof window.mb19?.selectTool==='function' && !!document.querySelector('#mb18-page-pill')")
        page.wait_for_timeout(1500)
        page.evaluate("mb19.selectTool('pen')")
        cdp = ctx.new_cdp_session(page)

        def touch(kind, *p):
            cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": p[0], "y": p[1]}] if p else []})

        points = shaky([(90, 480), (300, 482), (298, 340), (92, 338), (91, 474)])
        touch("touchStart", *points[0])
        for p in points[1:]:
            touch("touchMove", *p)
        page.wait_for_timeout(850)
        touch("touchEnd")
        page.wait_for_timeout(250)
        assert types() == ["rect"], types()
        place = page.locator(CHIP).bounding_box()
        assert place["x"] >= 0 and place["x"] + place["width"] <= 390, place
        shot("telefon")

        # A stylus trembles while it is held.
        def pen(kind, p):
            cdp.send("Input.dispatchMouseEvent", {"type": kind, "x": p[0], "y": p[1], "button": "left", "buttons": 0 if kind == "mouseReleased" else 1, "clickCount": 1, "pointerType": "pen"})

        ring = oval(195, 620, 70, 70)
        pen("mousePressed", ring[0])
        for p in ring[1:]:
            pen("mouseMoved", p)
        for i in range(18):
            pen("mouseMoved", (ring[-1][0] + i % 2 * 1.5, ring[-1][1] + i % 3))
            page.wait_for_timeout(50)
        pen("mouseReleased", ring[-1])
        page.wait_for_timeout(250)
        assert types() == ["rect", "circle"], types()
        page.locator(CHIP).tap()
        page.locator("#object-inspector.open").wait_for()
        assert not errors, errors
        print("PASS a finger and a stylus on a phone", flush=True)
        browser.close()


main()
