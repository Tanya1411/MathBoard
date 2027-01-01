"""Open tools whose dialogs depend on state shared between script scopes."""
import math
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1] / "public"


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}"


def open_board(browser, **options):
    ctx = browser.new_context(service_workers="block", **options)
    ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith(base + "/") else r.abort())
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(base + "/board.html", wait_until="domcontentloaded")
    page.wait_for_function("typeof window.mb311RoomBoard?.read==='function' && typeof window.mb19?.selectTool==='function' && !!window.mbRelease112")
    page.wait_for_timeout(2000)
    return ctx, page, errors


def objects(page):
    return page.evaluate("JSON.parse(window.mb311RoomBoard.read()).pages.flat().length")


def painted(page):
    """Count dark or saturated canvas samples, ignoring the pale grid."""
    return page.evaluate("""()=>{const cv=document.querySelector('#c'),d=cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data;
      let n=0;for(let i=0;i<d.length;i+=4)if(d[i+3]>200&&(Math.abs(d[i]-d[i+2])>60||d[i]<120))n++;return n}""")


def press(page, name):
    """Click a toolbar command even when its ribbon section is collapsed."""
    page.evaluate("n=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===n).click()", name)
    page.wait_for_timeout(200)


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx, page, errors = open_board(browser, viewport={"width": 1440, "height": 900})

        # Tool search filters the list and hides commands removed from the workspace.
        page.click("#mb18-search-btn")
        found = page.locator("#mb139-lab .mb139-run")
        everything = found.count()
        assert everything > 100, everything
        assert page.locator("#mb139-lab .mb139-run.mb53-content-hidden").count() == 0
        page.fill("#mb139-lab [data-q]", "бісектриса")
        assert 0 < found.count() < 10, found.count()
        page.evaluate("document.querySelector('#mb139-lab').close()")

        # Header menus hold no copies of toolbar buttons, and colour and duplicate take one click.
        assert page.locator("#mb669-menu > button").all_inner_texts() == ["Вигляд", "Математика", "Урок", "Задачі", "Спільна робота"]
        # Only the standard layout is left, also for a browser that saved another one.
        page.evaluate("localStorage.setItem('mb141-workspace', JSON.stringify({profile:'focus',last:'compact'}))")
        page.reload()
        page.wait_for_function("typeof window.mb311RoomBoard?.read==='function' && typeof window.mb19?.selectTool==='function' && !!window.mbRelease112")
        page.wait_for_timeout(2000)
        assert page.evaluate("document.body.dataset.mb141Layout") == "standard"
        page.click("#mb674-view-btn")
        assert page.locator("#mb674-view-pop select:visible").count() == 2
        assert not page.locator("#mb141-settings").is_visible()
        page.click("#mb674-view-btn")
        # Colours are always at hand on a wide screen; copying and deleting appear when there is something to use them on.
        duplicate = page.locator('.mb669-tool[aria-label="Дублювати"]')
        assert page.locator("#mb-quick-colors").is_visible() and not duplicate.is_visible()
        page.click('.mb669-tool[aria-label="Олівець"]')
        page.click("#mb-quick-colors button:nth-child(2)")
        assert page.locator("#colors .sw.on").get_attribute("data-c") == "#d92d20"
        assert page.locator("#mb-quick-colors [aria-pressed=true]").count() == 1
        page.mouse.move(300, 300)
        page.mouse.down()
        page.mouse.move(390, 350, steps=5)
        page.mouse.up()
        page.click('.mb669-tool[aria-label="Вибір"]')
        page.mouse.click(345, 325)
        page.wait_for_timeout(300)
        duplicate.click()
        page.wait_for_function("JSON.parse(window.mb311RoomBoard.read()).pages.flat().length===2")
        assert page.locator("#mb18-board-pop .mb18-danger").evaluate("b=>getComputedStyle(b).display") == "none"
        page.click('.mb669-tool[aria-label="Очистити дошку"]')
        page.wait_for_function("JSON.parse(window.mb311RoomBoard.read()).pages.flat().length===0")
        # The toolbar with the palette and pen size stays in one row on a laptop.
        page.click('.mb669-tool[aria-label="Олівець"]')
        page.click("#mb-quick-colors button:nth-child(1)")
        for width in (1360, 1366, 1440):
            page.set_viewport_size({"width": width, "height": 900})
            page.wait_for_timeout(300)
            assert page.locator("#mb669-ribbon").bounding_box()["height"] < 60, width

        # Buttons, frames and sliders follow the board palette: no sky blue in either theme.
        for theme in ("dark", "light"):
            page.evaluate("t=>{document.documentElement.dataset.theme=t}", theme)
            page.evaluate("document.querySelector('.mb669-tool[aria-label=\"Функції\"]').click()")
            page.wait_for_timeout(300)
            blue = page.evaluate("""()=>{
              const sky=c=>{const m=c.match(/\\d+/g).slice(0,3).map(Number),x=Math.max(...m),n=Math.min(...m);
                if(x<190||(x-n)/x<.3||x!==m[2])return false;const h=60*(4+(m[0]-m[1])/(x-n));return h>=180&&h<=218};
              return [...document.querySelectorAll('button,input,select')].filter(e=>e.checkVisibility()&&!e.closest('#mb-quick-colors')).flatMap(e=>{
                const s=getComputedStyle(e);return [s.backgroundColor,s.borderTopColor,s.color].filter(sky).map(c=>(e.textContent||e.id)+' '+c)})}""")
            assert not blue, (theme, blue)
            page.evaluate("document.querySelector('.mb669-tool[aria-label=\"Функції\"]').click()")
        page.evaluate("document.documentElement.dataset.theme='dark'")

        # The LaTeX command opens the formula panel with its LaTeX field, under a single cross.
        press(page, "LaTeX / розв’язання")
        assert page.locator("#mb133-latex textarea").is_visible()
        assert page.locator("#fmp .mb664-close-x:visible").count() == 1
        page.locator("#fmp .mb664-close-x").click()
        assert not page.locator("#fmp").is_visible()

        # The label of the close button never shows through its cross.
        press(page, "Спільні параметри")
        cross = page.locator("#mb143-lab .mb664-close-x")
        assert cross.count() == 1 and cross.evaluate("e=>getComputedStyle(e).fontSize") == "0px"
        cross.click()

        # The matrix of a linear system is readable in the dark theme.
        press(page, "Системи прямих · Гаус")
        ink, paper = page.locator("#v86-matrix").evaluate("e=>[getComputedStyle(e).color,getComputedStyle(e).backgroundColor].map(c=>c.match(/\\d+/g).slice(0,3).reduce((a,b)=>a+ +b,0))")
        assert abs(ink - paper) > 400, (ink, paper)
        page.click("#v86-close")

        # Tasks stay beside a docked panel and leave the page controls free.
        page.click("#mb-topic-tasks-btn")
        page.click('.mb669-tool[aria-label="Моделі"]')
        page.wait_for_timeout(500)
        tasks, models = page.locator("#mb-topic-tasks").bounding_box(), page.locator(".model-dialog").bounding_box()
        assert tasks["x"] + tasks["width"] <= models["x"], (tasks, models)
        assert tasks["y"] + tasks["height"] <= page.locator("#mb18-page-pill").bounding_box()["y"], tasks
        page.click(".model-dialog .oi-close")
        page.click("#mb-topic-tasks [data-close]")

        # Formula and intersection models reach the canvas.
        for name, insert in (("Формули", "Вставити формулу"), ("Перетини", "Вставити модель")):
            before = objects(page)
            press(page, name)
            page.locator("dialog[open]").get_by_role("button", name=insert, exact=True).click()
            page.wait_for_function("n=>JSON.parse(window.mb311RoomBoard.read()).pages.flat().length===n+1", arg=before)

        # The table workshop can be closed and inserted programmatically.
        press(page, "Майстерня таблиць і діаграм")
        page.locator("#mb118-lab .mb664-close-x").click()
        # The dialog removes itself in its asynchronous close event.
        page.locator("#mb118-lab").wait_for(state="detached")
        before = objects(page)
        page.evaluate("window.mb118.insert({title:'Тест'})")
        assert objects(page) == before + 1

        # A linear system is drawn as one undoable step.
        before = objects(page)
        press(page, "Системи прямих · Гаус")
        page.click("#v86-transfer")
        assert not page.locator("#v86").is_visible(), page.locator("#v86-status").inner_text()
        assert objects(page) > before
        page.evaluate("document.activeElement.blur()")
        page.keyboard.press("Control+z")
        page.wait_for_function("n=>JSON.parse(window.mb311RoomBoard.read()).pages.flat().length===n", arg=before)

        # Models from separate labs are really drawn, not only stored.
        for name in ("Майстерня таблиць і діаграм", "Динамічний трикутник", "Конструктор графіків", "Дані та ймовірність · 5–9"):
            page.click("[data-mb18-add]:visible")
            page.wait_for_timeout(300)
            blank = painted(page)
            press(page, name)
            page.locator("dialog[open] button", has_text="полотн").first.click()
            page.wait_for_timeout(200)
            page.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())")
            page.wait_for_timeout(200)
            assert painted(page) > blank + 4000, (name, blank, painted(page))

        # Mixed text, lesson scenario and the lesson audit read live board state.
        before = objects(page)
        page.evaluate("window.mbRelease112.mixedText()")
        page.locator("dialog[open] input").first.fill("Площа $S=a^2$")
        page.locator("dialog[open]").get_by_role("button", name="Вставити на полотно").click()
        assert objects(page) == before + 1
        audit = page.evaluate("window.mb408Audit(JSON.parse(window.mb408Lesson.read()))")
        assert audit["total"] == before + 1 and audit["removed"] == 0, audit
        assert not errors, errors
        ctx.close()

        # Neat writing keeps aligning new text of any size, wherever it is written on the page.
        ctx, page, errors = open_board(browser, viewport={"width": 1440, "height": 900})
        page.click('.mb669-tool[aria-label="Охайне письмо"]')
        cell = 30
        wobble = [6, -7, 5, -6, 7, -5]

        def write(x, y, height, slope=0, pause=0):
            """Six uneven box-shaped signs; returns nothing, the board keeps the strokes."""
            for i, dy in enumerate(wobble):
                left, bottom = x + i * height, y + dy * height / 60 + slope * i * height
                tall, wide = height * (1 + (i % 3) * .06), height * .5
                corners = [(left, bottom - tall), (left, bottom), (left + wide, bottom), (left + wide, bottom - tall), (left, bottom - tall)]
                page.mouse.move(*corners[0])
                page.mouse.down()
                for corner in corners[1:]:
                    page.mouse.move(*corner, steps=6)
                page.mouse.up()
                if pause:
                    page.wait_for_timeout(pause)
            page.wait_for_timeout(1500)

        def last_line():
            boxes = page.evaluate("""()=>JSON.parse(window.mb311RoomBoard.read()).pages.flat().slice(-6).map(o=>{
              const y=o.pts.map(p=>p.y);const x=o.pts.map(p=>p.x);return [Math.max(...y),Math.max(...y)-Math.min(...y),(Math.max(...x)+Math.min(...x))/2]})""")
            return [b[0] for b in boxes], [b[1] for b in boxes], [b[2] for b in boxes]

        for x, y, height, slope, pause in ((60, 217, 40, 0, 0), (60, 387, 80, 0, 0), (800, 227, 45, 0, 0), (800, 387, 60, 0, 1300), (60, 607, 45, -.08, 0)):
            write(x, y, height, slope, pause)
            bottoms, heights, centres = last_line()
            assert max(bottoms) - min(bottoms) < 2, ((x, y, height, slope), bottoms)
            offset = min(bottoms) % cell
            assert min(offset, cell - offset) < 2, ((x, y, height, slope), bottoms)
            assert max(heights) - min(heights) < height * .06, ((x, y, height, slope), heights)
            # One sign per squared cell; large writing takes a block of whole cells.
            block = cell * max(1, round(max(heights) / (cell * .9)))
            assert abs(max(heights) - block * .9) < 3, ((x, y, height, slope), heights)
            steps = [b - a for a, b in zip(centres, centres[1:])]
            assert all(abs(step / block - round(step / block)) < .05 and step > block * .9 for step in steps), ((x, y, height, slope), centres)
            assert abs((centres[0] - block / 2 + 1) % cell - 1) < 1, ((x, y, height, slope), centres)

        # A 5 with a separate top bar stays one sign, a power stands beside its base and
        # plus, minus and equals stand at half the height of the digits.
        page.evaluate("window.mb19.selectTool('pen')")
        page.click('.mb669-tool[aria-label="Охайне письмо"]')

        def ink(*strokes):
            for stroke in strokes:
                page.mouse.move(*stroke[0])
                page.mouse.down()
                for spot in stroke[1:]:
                    page.mouse.move(*spot, steps=6)
                page.mouse.up()

        def boxes(count):
            return page.evaluate("""n=>JSON.parse(window.mb311RoomBoard.read()).pages.flat().slice(-n).map(o=>{
              const x=o.pts.map(p=>p.x),y=o.pts.map(p=>p.y);return {x:Math.min(...x),X:Math.max(...x),y:Math.min(...y),Y:Math.max(...y)}})""", count)

        def digit(x, y, h):
            return [(x, y - h), (x, y), (x + h * .5, y), (x + h * .5, y - h), (x, y - h)]

        x, y = 800, 527
        five = [(x + 40, y - 36), (x + 38, y - 20), (x + 54, y - 14), (x + 50, y), (x + 36, y - 2)]
        ink(digit(x, y, 38), five, [(x + 56, y - 38), (x + 70, y - 40)], digit(x + 78, y, 38))
        page.wait_for_timeout(1500)
        first, body, bar, last = boxes(4)
        assert bar["x"] - body["X"] < 5 and bar["Y"] < body["y"] + 5, (body, bar)
        assert bar["X"] < last["x"], (bar, last)

        x, y = 60, 747
        minus, upper, lower = [(x + 34, y - 8), (x + 52, y - 8)], [(x + 100, y - 14), (x + 118, y - 14)], [(x + 100, y - 6), (x + 118, y - 6)]
        plus = [(x + 164, y - 10), (x + 182, y - 10)], [(x + 173, y - 20), (x + 173, y - 1)]
        ink(digit(x, y, 36), minus, digit(x + 66, y, 36), upper, lower, digit(x + 132, y, 36), *plus, digit(x + 196, y, 36))
        page.wait_for_timeout(1500)
        one, minus, two, upper, lower, three, across, down, four = boxes(9)
        middle = (one["y"] + one["Y"]) / 2
        for sign in ([minus], [upper, lower], [across, down]):
            centre = (min(s["y"] for s in sign) + max(s["Y"] for s in sign)) / 2
            assert abs(centre - middle) < 2, (sign, one)

        # Division: the two dots of a colon stay one above the other between the digits.
        x, y = 860, 747
        ink(digit(x, y, 36), [(x + 34, y - 25), (x + 35, y - 24)], [(x + 37, y - 4), (x + 38, y - 3)], digit(x + 54, y, 36))
        page.wait_for_timeout(1500)
        left, top, bottom, right = boxes(4)
        assert abs(top["x"] - bottom["x"]) < 5 and top["Y"] < bottom["y"] - 8, (top, bottom)
        assert left["X"] < top["x"] - 3 and bottom["X"] < right["x"] - 3, (left, top, bottom, right)
        assert abs((top["y"] + bottom["Y"]) / 2 - (left["y"] + left["Y"]) / 2) < 2, (left, top, bottom)

        # The power is written after a pause, against the aligned digit.
        area = page.locator("#wrap canvas").first.bounding_box()
        x, y = area["x"] + four["X"] + 14, area["y"] + four["y"] + 8
        ink(digit(x, y, 18))
        page.wait_for_timeout(1500)
        power, = boxes(1)
        assert 0 < power["x"] - four["X"] < 9, (four, power)
        assert power["Y"] < (four["y"] + four["Y"]) / 2 + 2, (four, power)
        assert not errors, errors
        ctx.close()

        # Uneven gaps of ordinary handwriting leave no empty cells, with or without pauses,
        # while a gap left on purpose stays.
        minus = lambda x, y, h: [(x, y - h * .45), (x + h * .35, y - h * .47)]
        one = lambda x, y, h: [(x, y - h * .65), (x + h * .25, y - h), (x + h * .1, y)]
        signs = [digit, digit, minus, one, one, minus, digit, digit]
        for gaps, pauses, empty in (
            ([.5, .6, 1.1, .8, 1.1, .6, .5], (), 0),
            ([.5, .6, 1.1, .8, 1.1, .6, .5], (1, 2, 4), 0),
            ([.9, .9, .9, .9, .9, .9, .9], (2, 5), 0),
            ([.5, .5, .5, .5, 2.4, .5, .5], (), 1),
        ):
            ctx, page, errors = open_board(browser, viewport={"width": 1440, "height": 900})
            page.click('.mb669-tool[aria-label="Охайне письмо"]')
            x, h = 80, 34
            for i, sign in enumerate(signs):
                stroke = sign(x, 330, h)
                ink(stroke)
                x = max(spot[0] for spot in stroke) + (gaps[i] * h if i < len(gaps) else 0)
                if i in pauses:
                    page.wait_for_timeout(1400)
            page.wait_for_timeout(1500)
            columns = [int((b["x"] + b["X"]) / 2 // cell) for b in boxes(len(signs))]
            skipped = [b - a - 1 for a, b in zip(columns, columns[1:])]
            assert min(skipped) >= 0 and (sum(skipped) > 0) == bool(empty), (gaps, pauses, columns)
            assert not errors, errors
            ctx.close()

        # A power stays a power when it is written after a pause and low beside its digit,
        # wherever the hand's own line was between the lines of the grid.
        ctx, page, errors = open_board(browser, viewport={"width": 1440, "height": 900})
        area = page.locator("#wrap canvas").first.bounding_box()
        for shift in (0, 8, 15, 23):
            for size, lift in ((.5, .65), (.6, .45), (.5, .4)):
                page.evaluate("window.mb19.selectTool('pen')")
                page.click('.mb669-tool[aria-label="Охайне письмо"]')
                ink(digit(300, 400 + shift, 34))
                page.wait_for_timeout(1350)
                base_sign, = boxes(1)
                full = base_sign["Y"] - base_sign["y"]
                ink(digit(area["x"] + base_sign["X"] + 3, area["y"] + base_sign["Y"] - full * lift, full * size))
                page.wait_for_timeout(1350)
                power, = boxes(1)
                assert 0 < power["x"] - base_sign["X"] < 9, (shift, size, lift, base_sign, power)
                assert power["Y"] < base_sign["Y"] - full * .25, (shift, size, lift, base_sign, power)
                page.keyboard.press("Control+z")
                page.keyboard.press("Control+z")
        assert not errors, errors
        ctx.close()

        # Brackets keep to the signs they enclose and take no cell, with or without a pause after them.
        def bracket(x, y, h, side, low=.12):
            tall = h * (1.12 + low)
            bulge = [math.sin(math.pi * t / 8) for t in range(9)]
            return [(x + h * .3 * (1 - k if side < 0 else k), y + h * low - tall + tall * t / 8) for t, k in enumerate(bulge)]

        for pauses in ((), (1, 4), (0, 1, 2, 3, 4, 5)):
            ctx, page, errors = open_board(browser, viewport={"width": 1440, "height": 900})
            area = page.locator("#wrap canvas").first.bounding_box()
            page.click('.mb669-tool[aria-label="Охайне письмо"]')
            x, y, h = 80, area["y"] + 330, 30
            y -= (y - area["y"]) % cell
            signs = [digit, lambda *at: bracket(*at, -1), digit, minus, digit, lambda *at: bracket(*at, 1)]
            for i, sign in enumerate(signs):
                stroke = sign(x, y, h)
                ink(stroke)
                x = max(spot[0] for spot in stroke) + h * .28
                if i in pauses:
                    page.wait_for_timeout(1400)
                    x = area["x"] + boxes(1)[0]["X"] + h * .28
            page.wait_for_timeout(1500)
            five, opening, first, sign, second, closing = line = boxes(6)
            columns = [int((b["x"] + b["X"]) / 2 // cell) for b in (five, first, sign, second)]
            assert [c - columns[0] for c in columns] == [0, 1, 2, 3], (pauses, columns)
            for left, right in ((five, opening), (opening, first), (second, closing)):
                assert -2 < right["x"] - left["X"] < cell * .3, (pauses, line)
            assert abs((opening["y"] + opening["Y"]) / 2 - (first["y"] + first["Y"]) / 2) < 2, (pauses, line)

            # Brackets written into the finished expression stay under the pen, also when they hang low.
            for low, places in ((.12, ((first["x"] - 11, -1),)), (.8, ((first["X"] + 1, 1), (sign["x"] - 10, -1)))):
                strokes = [bracket(area["x"] + left, area["y"] + first["Y"], 27, side, low) for left, side in places]
                ink(*strokes)
                page.wait_for_timeout(1500)
                for stroke, box in zip(strokes, boxes(len(strokes))):
                    assert abs(box["x"] + area["x"] - min(q[0] for q in stroke)) < 2, (pauses, low, stroke, box)
                    assert abs(box["Y"] + area["y"] - stroke[-1][1]) < 2, (pauses, low, stroke, box)
            assert boxes(9)[:6] == line, (pauses, line)
            assert not errors, errors
            ctx.close()

        # On a phone Clear stays in the board menu instead of the toolbar.
        ctx, page, errors = open_board(browser, viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        page.click('[aria-label="Усі інструменти"]:visible')
        assert page.locator('.mb669-tool[aria-label="Вектор"]').is_visible()
        assert not page.locator('.mb669-tool[aria-label="Очистити дошку"]').is_visible()
        page.click("#mb18-board-btn")
        assert page.locator("#mb18-board-pop .mb18-danger").is_visible()
        assert not errors, errors
        ctx.close()

        # A task from a topic goes on the board in one click, below earlier work, as one undo step.
        for size in ({"width": 1366, "height": 850}, {"width": 390, "height": 844}):
            phone = size["width"] < 700
            ctx, page, errors = open_board(browser, viewport=size, has_touch=phone, is_mobile=phone)
            if phone:
                page.click("#mb1708-toolbar [data-menu]")
            page.click("#mb-topic-tasks-btn")
            # By subject: all classes together, or one topic of any class, remembered after switching.
            page.click('#mb-topic-tasks [data-tab="topic"]')
            topic = page.locator("#mb-topic-tasks [data-topic]")
            assert page.locator("#mb-topic-tasks .mbtt-classes").is_hidden()
            topic.select_option(label="Рівняння: усі класи")
            origins = page.locator(".mbtt-put i").all_inner_texts()
            classes = [int(t.split()[0]) for t in origins]
            assert len(set(classes)) > 1 and classes == sorted(classes), origins
            topic.select_option(label="Теорема Піфагора, 8 клас")
            assert page.locator(".mbtt-put i").count() == 0 and page.locator(".mbtt-card").count() == 5
            page.click('#mb-topic-tasks [data-tab="class"]')
            page.click('#mb-topic-tasks [data-tab="topic"]')
            assert topic.evaluate("s=>s.selectedOptions[0].label") == "Теорема Піфагора, 8 клас"
            page.click('#mb-topic-tasks [data-tab="class"]')
            page.click('#mb-topic-tasks [data-grade="8"]')
            page.select_option("#mb-topic-tasks [data-topic]", label="Квадратні рівняння")
            cards = page.locator(".mbtt-card")
            assert not cards.first.locator("em").is_visible()
            before = objects(page)
            for i in range(3):
                text = cards.nth(i).locator("span").inner_text()
                cards.nth(i).locator(".mbtt-put").click()
                placed = page.evaluate("JSON.parse(mb408Lesson.read()).pages[0].filter(o=>o.mbTask)")
                assert placed[-1]["text"] == f"{i + 1}. {text}", placed
            tops = [o["a"]["y"] for o in placed]
            assert objects(page) == before + 3 and all(b - a > 170 for a, b in zip(tops, tops[1:])), tops
            assert cards.nth(2).locator("small").inner_text() == "✓ На дошці, № 3"
            page.click("#mb-topic-tasks footer label")
            assert cards.first.locator("em").is_visible()
            # Search covers all classes; a starred task stays in the teacher's own list.
            page.fill("#mb-topic-tasks [type=search]", "конус")
            page.wait_for_function("/конус/i.test(document.querySelector('.mbtt-put span')?.textContent)")
            starred = cards.first.locator("span").inner_text()
            cards.first.locator('[aria-label="В обране"]').click()
            page.click('#mb-topic-tasks [data-tab="own"]')
            assert cards.all_inner_texts()[0].startswith(starred) and cards.count() == 1
            page.click("#mb-topic-tasks [data-close]")
            page.evaluate("document.activeElement.blur()")
            page.keyboard.press("Control+z")
            assert objects(page) == before + 2
            # The answer bar: a wrong and a right answer, a hint, more room, a similar task with a picture.
            page.locator("#mb-task-dots button").first.click()
            view = lambda: page.evaluate("mbTaskBoard.view().tasks")
            first, second = view()
            bar = page.locator(".mbta").filter(has=page.get_by_label("Відповідь до задачі 1"))
            field = bar.locator("input")
            for value, verdict in (("987654", "bad"), (first["answer"], "ok")):
                field.fill(value)
                field.press("Enter")
                page.wait_for_function("v=>document.querySelector('.mbta[data-verdict='+v+']')", arg=verdict)
            assert view()[0]["reply"] == first["answer"]
            bar.locator('[aria-label="Підказка"]').click()
            assert bar.locator("p").inner_text() == first["hint"]
            gap = view()[1]["y"] - view()[0]["y"]
            bar.locator('[aria-label^="Більше місця"]').click()
            assert view()[1]["y"] - view()[0]["y"] > gap + 100
            bar.locator('[aria-label="Схожа задача"]').click()
            tasks = view()
            assert [t["number"] for t in tasks] == [1, 3, 2] and tasks[1]["ref"] == first["ref"] and tasks[1]["text"] != first["text"], tasks
            # The numbers of the tasks suit a dark board and are shown only at the tasks.
            numbers = page.locator("#mb-task-dots")
            shade = lambda el: el.evaluate("e=>getComputedStyle(e).backgroundColor")
            theme = page.evaluate("document.documentElement.dataset.boardTheme")
            seen = {}
            for name in ("light", "dark", "green"):
                page.evaluate("v=>{document.documentElement.dataset.boardTheme=v}", name)
                page.wait_for_timeout(400)  # The buttons change their colour smoothly.
                seen[name] = shade(numbers), shade(numbers.locator("[aria-current]"))
            page.evaluate("v=>{document.documentElement.dataset.boardTheme=v}", theme)
            assert seen["light"] != seen["dark"] == seen["green"] and seen["dark"][0] == "rgba(23, 32, 51, 0.94)", seen
            page.evaluate("mb19.selectTool('hand')")
            box = page.locator("#c").bounding_box()
            x, top, low = box["x"] + box["width"] * .6, box["y"] + 90, box["y"] + box["height"] - 90

            def drag(start, end):
                page.mouse.move(x, start)
                page.mouse.down()
                page.mouse.move(x, end, steps=4)
                page.mouse.up()
                page.wait_for_timeout(200)

            for _ in range(4):
                drag(top, low)
            assert numbers.is_hidden()
            for _ in range(4):
                drag(low, top)
            assert numbers.is_visible()
            page.evaluate("document.body.classList.add('mb128-student-mode')")
            page.wait_for_timeout(50)
            assert page.locator("#mb-topic-tasks-btn").is_hidden()
            page.wait_for_function("![...document.querySelectorAll('.mbta [aria-label=\"Показати відповідь\"]')].some(b=>b.offsetParent)")
            assert not errors, errors
            ctx.close()

        # Landscape phone: the pen palette stays one row high and leaves room to draw.
        ctx, page, errors = open_board(browser, viewport={"width": 844, "height": 390}, has_touch=True, is_mobile=True)
        page.evaluate("window.mb19.selectTool('pen')")
        page.click("#mb19-quick-dock > button")
        page.wait_for_timeout(400)
        dock = page.locator("#mb19-quick-dock").bounding_box()
        assert dock["height"] < 60, dock
        assert not errors, errors
        ctx.close()
        browser.close()
        print("PASS: header menus, tool search, model dialogs, transfers, neat writing and landscape palette")
finally:
    server.shutdown()
