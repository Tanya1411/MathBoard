#!/usr/bin/env python3
"""New figures have no names or marks; the properties panel offers only what suits the selected figure."""
import json, threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


FIGURES = {
    # tool: (title, options under «На рисунку»)
    "line": ("Відрізок", ["Назви кінців", "Довжина"]),
    "straight-line": ("Пряма", ["Назва прямої"]),
    "arrow": ("Вектор", ["Назва", "Координати", "Довжина"]),
    "circle": ("Коло", ["Назва центра"]),
    "ellipse": ("Еліпс", []),
    "scal": (None, ["Назви вершин", "Довжини сторін", "Градусні міри кутів"]),
    "rtri": ("Прямокутний трикутник", ["Назви вершин", "Довжини сторін", "Градусні міри кутів", "Прямі кути"]),
    "sq": (None, ["Назви вершин", "Довжини сторін", "Градусні міри кутів", "Рівні сторони", "Рівні кути", "Паралельні сторони", "Прямі кути"]),
    "pent": (None, ["Назви вершин", "Довжини сторін", "Градусні міри кутів", "Рівні сторони", "Рівні кути"]),
    "cube": ("Куб", ["Назви вершин"]),
    "cone": (None, ["Назви точок"]),
    "sph": (None, ["Назва центра"]),
}
SEGMENT_ONLY = "Серединний перпендикуляр"


def main():
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(ROOT / "public")))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}"
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(viewport={"width": 1440, "height": 900}, service_workers="block")
        context.set_default_timeout(8000)
        context.route("**/*", lambda route: route.continue_() if route.request.url.startswith(base + "/") else route.abort())
        # Every word written on the drawing goes through the canvas.
        context.add_init_script("""(()=>{const f=CanvasRenderingContext2D.prototype.fillText;window.words=[];
            CanvasRenderingContext2D.prototype.fillText=function(t,...a){window.words.push(String(t));return f.call(this,t,...a)}})()""")
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(base + "/board.html", wait_until="domcontentloaded")
        page.wait_for_function("typeof window.mb311RoomBoard?.read==='function' && typeof window.mb19?.selectTool==='function' && !!window.mbRelease112")
        page.wait_for_timeout(2000)

        def items():
            return page.evaluate("JSON.parse(mb311RoomBoard.read()).pages.flat()")

        def words():
            page.evaluate("()=>{window.words=[];mb18Names.setVisible(mb18Names.visible())}")
            page.wait_for_timeout(80)
            return set(page.evaluate("window.words"))

        def draw_figure(tool, start=(420, 227), end=(620, 387)):
            page.evaluate("t=>mb19.selectTool(t)", tool)
            page.mouse.move(*start)
            page.mouse.down()
            page.mouse.move((start[0] + end[0]) / 2, (start[1] + end[1]) / 2, steps=4)
            page.mouse.move(*end, steps=4)
            page.mouse.up()
            page.wait_for_timeout(150)

        def open_panel():
            page.evaluate("mb19.selectTool('select')")
            for spot in [(520, 307), (420, 387), (620, 307), (420, 307), (520, 387), (520, 227)]:
                page.mouse.dblclick(*spot)
                page.wait_for_timeout(120)
                if page.locator("#object-inspector.open").count():
                    return
            raise AssertionError("the properties panel did not open")

        def section(name):
            """Opens a named section; it stays open for the next figures, so an open one is left as it is."""
            head = page.locator(f"#object-inspector details[data-section={name}] > summary")
            if page.locator(f"#object-inspector details[data-section={name}]").get_attribute("open") is None:
                head.click()

        def sections():
            return page.locator("#object-inspector .oi-content > details > summary").all_inner_texts()

        def options():
            return page.locator("#mb-figure-marks label:has(input[type=checkbox]) span").all_inner_texts()

        def undo_all():
            while items():
                page.keyboard.press("Control+z")
                page.wait_for_timeout(60)

        plain = words() | {"↻"}
        for tool, (title, expected) in FIGURES.items():
            draw_figure(tool)
            assert len(items()) == 1, tool
            assert words() <= plain, (tool, words() - plain)
            open_panel()
            assert options() == expected, (tool, options())
            shown = page.locator("#object-inspector .oi-title").inner_text()
            assert shown == title if title else shown != "Геометричний об’єкт", (tool, shown)
            # The panel is short: everything rare waits in closed sections, without tips in between.
            if tool == "scal":
                assert not page.locator("#object-inspector details[open]").count()
                assert sections() == ["Побудови", "Вимірювання", "Рівні сторони, прямий кут", "Дослідження", "Показ у презентації"], sections()
                assert page.evaluate("(()=>{const d=document.getElementById('mb34-selection-dock');return d.scrollHeight<=d.clientHeight})()"), "the panel of a triangle fits without scrolling"
            panel = page.locator("#object-inspector").evaluate("e=>e.textContent")
            assert (SEGMENT_ONLY in panel) == (tool == "line" or tool in ("scal", "rtri", "sq", "pent")), tool
            for index in range(len(expected)):
                box = page.locator("#mb-figure-marks input[type=checkbox]").nth(index)
                before = json.dumps(items(), sort_keys=True)
                box.check()
                page.wait_for_timeout(60)
                assert json.dumps(items(), sort_keys=True) != before, (tool, expected[index])
            if expected:
                assert words() - plain, tool
                for index in range(len(expected)):
                    page.locator("#mb-figure-marks input[type=checkbox]").nth(index).uncheck()
                assert words() <= plain, (tool, words() - plain)
            undo_all()

        # The segment gets A and B only when they are asked for; a construction on it stays without names too.
        draw_figure("line")
        assert "mb18EndpointNames" not in items()[0]
        open_panel()
        section("build")
        page.locator(".mb961-context button", has_text=SEGMENT_ONLY).click()
        page.wait_for_timeout(100)
        for spot in ((420, 227), (620, 387)):
            page.mouse.click(*spot)
            page.wait_for_timeout(100)
        assert [o["type"] for o in items()] == ["line", "geo-construction"], items()
        assert words() <= plain, words() - plain
        page.keyboard.press("Control+z")
        open_panel()
        page.locator("#mb-figure-marks input").first.check()
        assert {"A", "B"} <= words()
        page.keyboard.press("Control+z")
        assert not {"A", "B"} & words()
        undo_all()

        # A triangle: one height is picked on the drawing, all three come and go with one button. The section stays open.
        draw_figure("scal")
        open_panel()
        assert page.locator("details[data-section=build][open]").count() == 1, "an opened section is remembered"
        row = page.locator(".mb961-row", has_text="Висота")
        stop = page.get_by_role("button", name="Скасувати вибір")
        assert not stop.count()
        row.get_by_text("Одна").click()
        stop.click()
        assert not stop.count() and len(items()) == 1
        row.get_by_text("Усі").click()
        page.wait_for_function("JSON.parse(mb311RoomBoard.read()).pages.flat().length===4")
        assert page.locator(".mb961-row", has_text="Висота").get_by_text("Усі").get_attribute("aria-pressed") == "true"
        page.locator(".mb961-row", has_text="Висота").get_by_text("Усі").click()
        page.wait_for_function("JSON.parse(mb311RoomBoard.read()).pages.flat().length===1")
        undo_all()

        # A cube: an edge or a face is chosen in the list or by a press on the figure, and gets its own colour.
        draw_figure("cube")
        open_panel()
        section("faces")
        paint = page.locator("[data-mb80-paint]")
        assert not paint.is_visible()
        page.get_by_label("Вибрати ребро").select_option(value="0_1")
        paint.locator("[data-color='#d92d20']").click()
        assert items()[0]["edgeColors"] == {"0_1": "#d92d20"}, items()
        page.get_by_label("Вибрати грань").select_option(index=2)
        assert page.get_by_label("Вибрати ребро").input_value() == ""
        paint.locator("[data-color='#1f5fd6']").click()
        assert items()[0]["faceColors"] == {"1": "#1f5fd6"}, items()
        page.get_by_role("button", name="Скинути вибір").click()
        assert not paint.is_visible()
        # The middle of the figure is a face; the nearest point of a visible edge is that edge.
        page.mouse.click(520, 330)
        assert page.get_by_label("Вибрати грань").input_value() != "" and page.get_by_label("Вибрати ребро").input_value() == ""
        # The press is tried along a line from the middle to the left until it meets an edge.
        edge = ""
        for x in range(516, 400, -4):
            page.mouse.click(x, 330)
            edge = page.get_by_label("Вибрати ребро").input_value()
            if edge:
                break
        assert edge and page.get_by_label("Вибрати грань").input_value() == ""
        paint.locator("[data-color='#1e8a4c']").click()
        assert items()[0]["edgeColors"][edge] == "#1e8a4c"
        paint.get_by_text("Прибрати колір").click()
        assert edge not in items()[0].get("edgeColors", {})
        page.keyboard.press("Control+z")
        assert items()[0]["edgeColors"][edge] == "#1e8a4c", "the colour is undone in one step"
        undo_all()

        # Coordinates of a vector can be typed in the panel.
        draw_figure("arrow")
        open_panel()
        page.locator("[data-vector-axis=x]").fill("3")
        page.locator("[data-vector-axis=x]").press("Enter")
        page.locator("[data-vector-axis=y]").fill("-4")
        page.locator("[data-vector-axis=y]").press("Enter")
        assert page.locator("[data-vector-length]").inner_text() == "Довжина вектора: 5"
        page.locator("[data-mark=vecXY]").check()
        assert any("(3; −4)" in w for w in words()), words() - plain
        undo_all()

        # Boards saved earlier keep their names.
        draw_figure("line")
        page.wait_for_timeout(900)
        changed = page.evaluate("""()=>{let n=0;for(const k of Object.keys(localStorage)){const v=localStorage.getItem(k);
            if(v.includes('"namesOff":true')){localStorage.setItem(k,v.replaceAll('"namesOff":true','"mb18EndpointNames":["K","L"]'));n++}}return n}""")
        assert changed, "the board was not saved in the browser"
        page.evaluate("window.onbeforeunload=null")
        page.reload(wait_until="domcontentloaded")
        page.wait_for_function("typeof window.mb311RoomBoard?.read==='function' && !!window.mbRelease112")
        page.wait_for_timeout(2000)
        assert items()[0].get("mb18EndpointNames") == ["K", "L"], items()
        assert {"K", "L"} <= words()
        # On a phone the options are in view at once, and the close button stays in reach.
        phone = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, service_workers="block")
        phone.route("**/*", lambda route: route.continue_() if route.request.url.startswith(base + "/") else route.abort())
        page = phone.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(base + "/board.html", wait_until="domcontentloaded")
        page.wait_for_function("typeof window.mb311RoomBoard?.read==='function' && typeof window.mb19?.selectTool==='function' && !!window.mbRelease112")
        page.wait_for_timeout(2000)
        draw_figure("line", (120, 420), (260, 340))
        page.evaluate("mb19.selectTool('select')")
        # The ends snap to the grid, so the middle is taken from the segment itself.
        middle = page.evaluate("""()=>{const o=JSON.parse(mb311RoomBoard.read()).pages[0][0],c=document.getElementById('c').getBoundingClientRect(),
            q=mb311RoomBoard.cursorProject({page:0,x:(o.a.x+o.b.x)/2,y:(o.a.y+o.b.y)/2});return [c.left+q.x,c.top+q.y]}""")
        page.touchscreen.tap(*middle)
        page.wait_for_timeout(90)
        page.touchscreen.tap(*middle)
        page.wait_for_timeout(400)
        dock = page.locator("#mb34-selection-dock").bounding_box()
        assert options() == ["Назви кінців", "Довжина"]
        for label in page.locator("#mb-figure-marks label").all():
            spot = label.bounding_box()
            assert spot["height"] >= 40 and spot["y"] + spot["height"] <= dock["y"] + dock["height"], (spot, dock)
            label.tap()
            page.wait_for_timeout(100)
        assert items()[0]["mb18EndpointNames"] == ["A", "B"] and items()[0]["measureCm"]
        page.locator("#mb34-selection-dock").evaluate("d=>{d.scrollTop=d.scrollHeight}")
        close = page.locator("#object-inspector .oi-close").bounding_box()
        assert close["y"] >= dock["y"] - 1 and close["y"] + close["height"] <= dock["y"] + dock["height"], (close, dock)
        page.locator("#object-inspector .oi-close").tap()
        assert not page.locator("#object-inspector").is_visible()
        assert not errors, errors
        browser.close()
    server.shutdown()
    print("PASS new figures are plain, and the panel shows only their own properties")


if __name__ == "__main__":
    main()
