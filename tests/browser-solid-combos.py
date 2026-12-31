"""Ready combinations of solids: true proportions, the window, turning, properties, saving and a pupil's board."""
import json
import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1] / "public"

# Every inscribed solid touches the outer one: checked for each base and several heights, without the picture.
TOUCH = """() => {
  const wrong = [], near = (a, b) => Math.abs(a - b) < 1e-9, A = mbSolidCombos;
  for (const q of A.combos) for (const m of q.base ? [3, 4, 5, 6, 7, 8] : [4]) for (const hh of [.3, 1, 2.5]) {
    const {outer: o, inner: i} = A.scene({combo: q.id, m, hh});
    const wall = o.kind === 'poly' ? o.r * Math.cos(Math.PI / o.n) : o.r;  // from the axis to the side of the base
    let ok;
    if (o.kind === 'ball') {
      const low = i.y - i.h / 2, high = i.y + i.h / 2;
      ok = near(Math.hypot(i.r, low), o.r) && near(Math.hypot(i.rt, high), o.r);
    } else if (i.kind === 'ball') {
      const low = i.y - i.r + o.h / 2, depth = i.y + o.h / 2;
      ok = near(low, 0) && (o.rt ? near(i.r, wall) && near(2 * i.r, o.h)
        : near((wall * (o.h - depth)) / Math.hypot(wall, o.h), i.r));
    } else if (q.id === 'cylinder-in-cone') {
      ok = near(i.y - i.h / 2, -o.h / 2) && near(i.r / o.r, 1 - i.h / o.h);
    } else ok = near(i.h, o.h) && near(i.y, o.y) && near(i.r, i.kind === 'poly' ? o.r : wall);
    if (!ok) wrong.push([q.id, m, hh]);
  }
  return wrong;
}"""


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}"


def items(page):
    return json.loads(page.evaluate("window.mb311RoomBoard.read()"))["pages"][0]


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(service_workers="block", viewport={"width": 1440, "height": 900})
        ctx.set_default_timeout(8000)
        ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith(base + "/") else r.abort())
        ctx.add_init_script("""(()=>{const f=CanvasRenderingContext2D.prototype.fillText;window.words=[];
            CanvasRenderingContext2D.prototype.fillText=function(t,...a){window.words.push(String(t));return f.call(this,t,...a)}})()""")
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(base + "/board.html")
        page.wait_for_function("typeof window.mb311RoomBoard?.read==='function' && typeof window.mb19?.selectTool==='function' && !!window.mbRelease112")
        page.wait_for_timeout(2000)

        assert page.evaluate(TOUCH) == []

        # From the list of solids to the board; the second one does not cover the first.
        page.click('#mb669-ribbon [aria-label="Фігури"]')
        page.click('[data-shape-picker="Просторові фігури"] >> visible=true')
        page.click(".mb-combos-open >> visible=true")
        assert page.locator("#mb-solid-combos [data-combo]").count() == 15
        page.click('#mb-solid-combos [data-combo="pyramid-in-cone"]')
        assert not page.locator("#mb-solid-combos").is_visible()
        page.click('#mb669-menu button[aria-label="Математика"]')
        page.click("text=Комбінації тіл >> visible=true")
        page.click('#mb-solid-combos [data-combo="ball-in-cylinder"]')
        first, second = items(page)
        assert [first["combo"], second["combo"]] == ["pyramid-in-cone", "ball-in-cylinder"]
        assert second["a"]["x"] > first["b"]["x"], "the second one stands beside the first"
        page.keyboard.press("Control+z")
        page.wait_for_timeout(200)
        assert len(items(page)) == 1, "one undo takes one combination away"

        # A press selects it, the round handle above it turns it.
        frame = page.locator("#c").bounding_box()
        x, y = frame["x"] + (first["a"]["x"] + first["b"]["x"]) / 2, frame["y"] + first["a"]["y"]
        page.mouse.click(x, y + 190)
        page.wait_for_timeout(200)
        page.mouse.move(x, y - 38)
        page.mouse.down()
        page.mouse.move(x + 60, y - 58, steps=6)
        page.mouse.up()
        page.wait_for_timeout(200)
        turned = items(page)[0]
        assert turned["yaw"] != first["yaw"] and turned["pit"] > first["pit"], turned
        assert turned["a"] == first["a"], "it turns in its place"

        # Properties: names, height and radii, the base and the colour of the inner solid.
        page.mouse.dblclick(x, y + 190)
        assert page.locator("#object-inspector .oi-title").inner_text() == "Піраміда в конусі"
        page.locator("#mb-figure-marks [data-mark=vl]").check()
        page.locator("#mb-figure-marks [data-mark=comboSizes]").check()
        page.select_option("[data-mb18-base]", "6")
        page.evaluate("()=>{window.words=[];mb18Names.setVisible(true)}")
        page.wait_for_timeout(200)
        assert {"S", "O", "A", "F", "H", "R"} <= set(page.evaluate("window.words"))
        page.click("details[data-section=inner] > summary")
        page.click('#mb-combo-inner [data-color="#1e8a4c"]')
        done = items(page)[0]
        assert (done["m"], done["vl"], done["comboSizes"], done["innerColor"]) == (6, True, True, "#1e8a4c")

        # It survives saving and opening; an unknown combination does not break the page.
        kept = page.evaluate("JSON.stringify(window.mb408Lesson.validate(window.mb311RoomBoard.read()))")
        assert '"combo":"pyramid-in-cone"' in kept
        page.evaluate("mbSolidCombos.draw(document.createElement('canvas').getContext('2d'),{combo:'constructor',a:{x:0,y:0},b:{x:9,y:9}})")
        assert not errors, errors
        if len(sys.argv) > 1:
            page.screenshot(path=sys.argv[1])
        browser.close()
    print("Combinations of solids: OK")
finally:
    server.shutdown()
