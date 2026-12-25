"""Stylus and fingers: palm protection turns on by itself, and a finger can be allowed to draw again."""
import json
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


class Tablet:
    """Real browser input: touches with a contact size, and a pen."""

    def __init__(self, browser, stored=None):
        self.ctx = browser.new_context(service_workers="block", locale="uk-UA", has_touch=True,
                                       viewport={"width": 1180, "height": 820})
        self.ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith((base + "/", "blob:")) else r.abort())
        self.page = p = self.ctx.new_page()
        self.errors = []
        p.on("pageerror", lambda e: self.errors.append(str(e)))
        p.goto(base + "/board.html", wait_until="domcontentloaded")
        if stored is not None:
            p.evaluate("v=>localStorage.setItem('mb159-access',JSON.stringify(v))", stored)
        self.load()

    def load(self):
        self.page.reload(wait_until="domcontentloaded")
        self.page.wait_for_function("typeof window.mb19?.selectTool==='function' && !!window.mb311RoomBoard && !!document.querySelector('#mb18-page-pill')")
        self.page.wait_for_timeout(700)
        self.cdp = self.ctx.new_cdp_session(self.page)
        box = self.page.locator("#c").bounding_box()
        self.x, self.y = box["x"] + box["width"] * .4, box["y"] + box["height"] * .4
        self.tool("pen")

    def tool(self, name):
        self.page.evaluate("t=>window.mb19.selectTool(t)", name)

    def touch(self, kind, *points, radius=12):
        self.cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [
            {"x": self.x + x, "y": self.y + y, "id": i, "radiusX": radius, "radiusY": radius} for i, (x, y) in enumerate(points)]})

    def finger(self, dx=90, dy=60, radius=12):
        self.touch("touchStart", (0, 0), radius=radius)
        for i in range(1, 7):
            self.touch("touchMove", (dx * i / 6, dy * i / 6), radius=radius)
        self.touch("touchEnd")

    def pen(self, kind, x, y):
        self.cdp.send("Input.dispatchMouseEvent", {"type": kind, "x": self.x + x, "y": self.y + y, "button": "left",
                      "buttons": 0 if kind == "mouseReleased" else 1, "clickCount": 1, "pointerType": "pen"})

    def stroke(self, y=0):
        self.pen("mousePressed", 0, y)
        for i in range(1, 7):
            self.pen("mouseMoved", i * 15, y + i * 5)
        self.pen("mouseReleased", 90, y + 30)

    def rest(self):
        self.page.wait_for_timeout(620)

    def objects(self):
        return len(json.loads(self.page.evaluate("window.mb311RoomBoard.read()"))["pages"][0])

    def view(self):
        return self.page.evaluate("window.mb311RoomBoard.presentationView()")

    def prefs(self):
        return self.page.evaluate("window.mb159.get()")

    def close(self):
        assert not self.errors, self.errors
        self.ctx.close()


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        # "draw" was written by older versions for everybody, so it is not a choice.
        t = Tablet(browser, {"touch": "draw", "quality": "sharp"})
        note = t.page.locator("#mb159-stylus")
        t.finger()
        assert t.objects() == 1, "a finger draws until a stylus is used"
        assert t.prefs()["touch"] == "auto" and not t.prefs()["pen"]
        t.stroke(80)
        assert t.objects() == 2 and t.prefs()["pen"], "the first stylus stroke is drawn and turns protection on"
        note.wait_for(state="visible")
        if SHOTS:
            t.page.screenshot(path=str(SHOTS / "stylus.png"))
        print("PASS first stylus stroke turns palm protection on", flush=True)

        start = t.view()
        t.finger()
        assert t.objects() == 2 and t.view() == start, "a palm right after a stroke does nothing"
        t.rest()
        t.finger(radius=60)
        t.finger(6, 4)
        assert t.objects() == 2 and t.view() == start, "a wide or a resting contact does nothing"
        t.touch("touchStart", (0, 0))
        t.stroke(140)
        t.touch("touchEnd")
        assert t.objects() == 3 and t.view() == start, "the stylus writes while the hand rests on the board"
        t.rest()
        for name in ("eraser", "rect"):
            t.tool(name)
            at = t.view()
            t.finger()
            assert t.objects() == 3 and t.view()["x"] < at["x"] - 20, name + ": a finger moves the board"
        t.touch("touchStart", (0, 0))
        t.touch("touchStart", (0, 0), (100, 0))
        width = t.view()["w"]
        for i in range(1, 6):
            t.touch("touchMove", (-i * 12, 0), (100 + i * 12, 0))
        t.touch("touchEnd")
        assert t.view()["w"] < width * .8, "two fingers still zoom"
        print("PASS palm leaves no marks; fingers move and zoom the board", flush=True)

        t.load()
        assert t.prefs()["pen"]
        count = t.objects()
        t.finger()
        assert t.objects() == count, "protection survives a reload"
        note.wait_for(state="visible")
        note.get_by_role("button", name="Малювати й пальцем").click()
        note.wait_for(state="detached")
        t.finger()
        assert t.objects() == count + 1, "one tap lets a finger draw again"
        t.stroke(200)
        t.rest()
        t.finger(40, 90)
        assert t.objects() == count + 3 and not note.count(), "the choice is kept"
        t.load()
        assert t.prefs()["touch"] == "draw"
        print("PASS one tap returns drawing with a finger, and the choice is kept", flush=True)
        t.close()
        browser.close()
    server.shutdown()


main()
