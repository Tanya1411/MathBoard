"""Only what can be used now is on the board: how much is on the screen, what appears with an object, and what a pupil sees."""
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1] / "public"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}"
SHOWN = """()=>[...document.querySelectorAll('button')].filter(b=>{const r=b.getBoundingClientRect();
  return r.width>3&&r.height>3&&r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth&&b.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})}).length"""
RIGHT = "[...document.querySelectorAll('.bar button,#mb1708-toolbar button,#view-controls button,#mb18-page-pill button')].filter(b=>b.checkVisibility()).every(b=>b.getBoundingClientRect().right<=innerWidth+1)"


def open_board(browser, width, height, touch=False, mobile=False):
    ctx = browser.new_context(service_workers="block", viewport={"width": width, "height": height}, has_touch=touch, is_mobile=mobile)
    ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith(base + "/") else r.abort())
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    ready(page, lambda: page.goto(base + "/board.html", wait_until="domcontentloaded"))
    return page


def ready(page, load):
    load()
    page.wait_for_function("typeof window.mb311RoomBoard?.read==='function' && typeof window.mb19?.selectTool==='function' && !!window.mbRelease112 && !!document.querySelector('#mb-phone-delete')")
    page.wait_for_timeout(1500)


def drag(page, a, b):
    page.mouse.move(*a)
    page.mouse.down()
    page.mouse.move(*b, steps=5)
    page.mouse.up()
    page.wait_for_timeout(200)


def objects(page):
    return page.evaluate("JSON.parse(mb311RoomBoard.read()).pages.flat().length")


errors = []
try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        # Few buttons at the start, none of them beyond the edge, and most of the screen is the board, below the row of tabs.
        # A wide screen also keeps the row of colours, as the teacher wants it always at hand.
        for width, height, touch, mobile, most, share in ((1440, 900, False, False, 45, .82), (1280, 720, False, False, 45, .78), (1024, 768, True, False, 45, .77),
                                                          (390, 664, True, True, 22, .8), (320, 568, True, True, 22, .78), (844, 390, True, True, 24, .8)):
            page = open_board(browser, width, height, touch, mobile)
            shown, board = page.evaluate(SHOWN) - page.locator("#mb-quick-colors button:visible").count(), page.locator("#c").bounding_box()
            assert shown <= most, (width, shown)
            assert board["height"] >= height * share, (width, board)
            assert page.evaluate(RIGHT), width
            page.context.close()

        page = open_board(browser, 1440, 900)
        tool = lambda name: page.locator(f'.mb669-tool[aria-label="{name}"]')
        place = tool("Моделі").bounding_box()
        # On a wide screen the colours are always there; choosing a tool moves neither them nor the tools.
        palette = page.locator("#mb-quick-colors").bounding_box()
        tool("Відрізок").click()
        assert page.locator("#mb-quick-colors").bounding_box() == palette and tool("Моделі").bounding_box() == place
        tool("Олівець").click()
        assert page.locator("#mb-quick-colors").bounding_box() == palette and tool("Моделі").bounding_box() == place
        drag(page, (300, 300), (500, 300))
        tool("Вибір").click()
        page.mouse.click(1000, 600)
        page.wait_for_timeout(200)
        assert not tool("Видалити").is_visible() and page.locator("#mb-quick-colors").bounding_box() == palette
        page.mouse.click(400, 300)
        tool("Дублювати").click()
        assert objects(page) == 2 and tool("Моделі").bounding_box() == place
        tool("Видалити").click()
        assert objects(page) == 1
        page.wait_for_function("!document.body.classList.contains('mb-has-selection')")

        # Rare commands are in «Вигляд».
        assert page.locator("#mb674-view-pop").get_by_role("button", name="Доступність", exact=True, include_hidden=True).count() == 1
        for name, panel in (("Доступність", "#mb159-lab"), ("Довідка", "#mb999-help")):
            page.click("#mb674-view-btn")
            page.locator("#mb674-view-pop .mb-view-quick").get_by_role("button", name=name, exact=True).click()
            page.locator(panel).wait_for()
            page.keyboard.press("Escape")
            page.locator(panel).wait_for(state="hidden")
        # The list of layers is where objects are worked with.
        page.mouse.click(900, 600, button="right")
        page.get_by_text("☰  Шари").click()
        page.locator("#mb142-lab").wait_for()
        page.keyboard.press("Escape")
        page.locator("#mb142-lab").wait_for(state="hidden")
        # The teacher's menu «М» is five rows; a way to open, save or export is one click.
        page.click("#mb18-board-btn")
        rows = page.evaluate("[...document.querySelector('#mb18-board-pop .mb18-pop-grid').children].filter(e=>e.getClientRects().length).map(e=>e.querySelector('span')?.textContent||e.textContent)")
        assert rows == ["Відкрити", "Зберегти", "Копії та архів", "Мої проєкти", "Експорт"], rows
        assert page.locator('[data-file-row="export"] button:visible').all_inner_texts() == ["PNG", "PDF"]
        page.click("#mb18-board-btn")
        # One place for the time of the lesson, and the show is a button like the others.
        page.click("#mb18-lesson-btn")
        lesson = page.locator("#mb18-lesson-pop")
        assert lesson.get_by_role("button", name="Показ на весь екран", exact=True).is_visible() and "Розпочати урок" not in lesson.inner_text()
        lesson.get_by_role("button", name="Етапи й таймер уроку", exact=True).click()
        page.locator("#mb169-lab").wait_for()
        page.keyboard.press("Escape")
        page.locator("#mb169-lab").wait_for(state="hidden")
        # A hidden toolbar can be brought back with one click.
        page.click("#mb674-view-btn")
        page.locator("#mb674-view-pop").get_by_role("button", name="Панель інструментів", exact=True).click()
        assert not tool("Олівець").is_visible()
        page.click("#mb18-ribbon-toggle")
        assert tool("Олівець").is_visible() and not page.locator("#mb18-ribbon-toggle").is_visible()

        # The boards have their own row between the tools and the canvas.
        assert page.evaluate("(r=>r.nextElementSibling?.id==='wrap'&&r.getBoundingClientRect().top>=document.querySelector('.bar').getBoundingClientRect().bottom-1)(document.getElementById('mb709-board-tabs'))")

        # Page arrows appear with the second page.
        ahead = page.locator("#mb18-page-pill [data-mb18-next]")
        assert not ahead.is_visible()
        page.click("#mb18-page-pill [data-mb18-add]")
        ahead.wait_for()

        # The lesson tools open beside the pointer, and the choice is kept.
        curtain, more = page.locator("#mb19-quick-dock [aria-label='Шторка']"), page.locator("#mb19-quick-dock > button")
        assert page.locator("#mb19-quick-dock [aria-label='Лазерна указка'],#mb19-quick-dock [data-dtool=laser]").first.is_visible() and not curtain.is_visible()
        more.click()
        assert curtain.is_visible()
        # The stamps come first: they are used the most.
        assert page.evaluate("[...document.querySelectorAll('#mb19-quick-dock button')].find(b=>b.checkVisibility()).getAttribute('aria-label')") == "Штампи"
        page.evaluate("window.onbeforeunload=null")
        ready(page, page.reload)
        assert curtain.is_visible()

        # A pupil on the teacher's board does not run the lesson.
        page.evaluate("window.mbPupil=true;window.dispatchEvent(new Event('mb-pages'))")
        page.wait_for_function("document.body.classList.contains('mb-pupil')")
        for hidden in (curtain, tool("Очистити дошку"), page.locator("#mb18-lesson-btn")):
            assert not hidden.is_visible()
        assert tool("Олівець").is_visible() and page.locator(".mb670-service").is_visible()
        page.context.close()

        # On touch screens, where buttons are larger, the toolbar stays in one row and the board does not jump.
        for width in (768, 1024, 1180, 1280, 1366):
            page = open_board(browser, width, 1000, True)
            tops = [page.locator("#c").bounding_box()["y"]]
            for step in ("pen", "draw", "select", "line", "eraser"):
                if step == "draw":
                    drag(page, (200, 400), (400, 400))
                    page.evaluate("mb19.selectTool('select')")
                    page.mouse.click(300, 400)
                else:
                    page.evaluate("t=>mb19.selectTool(t)", step)
                page.wait_for_timeout(200)
                tops.append(page.locator("#c").bounding_box()["y"])
            assert max(tops) - min(tops) < 1, (width, tops)
            page.context.close()

        # In the menu of a phone the tools are one row whatever the tool, the segment beside the point; the colour and the line size are one tap away in the toolbar.
        for width in (320, 360, 430):
            page = open_board(browser, width, 664, True, True)
            for name in ("Вибір", "Олівець", "Гумка"):
                page.click(f'#mb1708-toolbar [aria-label="{name}"]')
                page.click("#mb1708-toolbar [data-menu]")
                assert page.evaluate("[...document.querySelectorAll('#mb669-ribbon button')].filter(b=>b.checkVisibility()).slice(0,2).map(b=>b.getAttribute('aria-label'))") == ["Точка", "Відрізок"]
                row = page.evaluate("[...document.querySelectorAll('#mb669-ribbon button')].filter(b=>b.checkVisibility()).map(b=>{const r=b.getBoundingClientRect();return [r.top,r.left,r.right]})")
                assert len(row) == 7 and all(abs(r[0] - row[0][0]) < 1 for r in row), (width, name, row)
                assert all(a[2] <= b[1] for a, b in zip(row, row[1:])) and row[-1][2] <= width, (width, name, row)
                page.click("#mb1708-toolbar [data-menu]")
            page.click("#mb1708-toolbar>#mb18-style-btn")
            size = page.locator("#mb18-style-pop input[type=range]:visible").first
            size.fill("12")
            assert page.evaluate("Number(mb19.getState().size)") == 12, width
            page.locator("#mb18-style-pop button:visible").nth(1).click()
            page.click('#mb1708-toolbar [aria-label="Олівець"]')
            assert not page.locator("#mb18-style-pop").is_visible() and page.evaluate("mb19.getState().color") != "#1d2433", width
            # Turned to a wide screen, the button goes back beside the tools.
            page.set_viewport_size({"width": 1280, "height": 800})
            page.locator("#mb682-color-slot>#mb18-style-btn").wait_for()
            page.set_viewport_size({"width": width, "height": 664})
            page.locator("#mb1708-toolbar>#mb18-style-btn").wait_for()
            page.context.close()

        # On a phone the boards are in the menu until there are several; the bin stands on the board beside an object.
        page = open_board(browser, 390, 664, True, True)
        bin_, boards = page.locator("#mb-phone-delete"), page.locator("#mb709-board-tabs")
        assert not boards.is_visible() and not bin_.is_visible()
        page.click("#mb1708-toolbar [data-menu]")
        page.click('#mb669-ribbon [aria-label="Вектор"]')
        assert not page.evaluate("document.body.classList.contains('mb1708-open')"), "the menu closes after a tool is chosen"
        drag(page, (100, 300), (250, 300))
        assert objects(page) == 1
        page.click('#mb1708-toolbar [aria-label="Вибір"]')
        # The ends snap to the grid, so the middle is taken from the vector itself.
        page.mouse.click(*page.evaluate("""()=>{const o=JSON.parse(mb311RoomBoard.read()).pages[0][0],c=document.getElementById('c').getBoundingClientRect(),
            q=mb311RoomBoard.cursorProject({page:0,x:(o.a.x+o.b.x)/2,y:(o.a.y+o.b.y)/2});return [c.left+q.x,c.top+q.y]}"""))
        bin_.click()
        assert objects(page) == 0
        bin_.wait_for(state="hidden")
        page.click("#mb1708-toolbar [data-menu]")
        # One board or several, the row stands between the open menu and the canvas.
        page.wait_for_function("(r=>r.nextElementSibling?.id==='wrap'&&r.checkVisibility()&&r.getBoundingClientRect().top>=document.querySelector('#mb1708-drawer').getBoundingClientRect().bottom-1)(document.querySelector('#mb709-board-tabs'))")
        # The boards are on the left, «Учні» and «Запис» at the right edge.
        assert page.evaluate("(()=>{const r=document.querySelector('#mb709-board-tabs').getBoundingClientRect(),b=document.querySelector('#mb-recorder').getBoundingClientRect(),p=document.querySelector('#mb-students-open').getBoundingClientRect(),t=document.querySelector('.mb709-plus').getBoundingClientRect();return r.right-b.right<8&&b.left-p.right<12&&p.left-t.right>20})()")
        page.click("#mb1708-toolbar [data-menu]")
        boards.wait_for(state="hidden")
        page.click("#mb1708-toolbar [data-menu]")
        page.click("#mb709-board-tabs .mb709-plus")
        page.wait_for_function("!document.body.classList.contains('mb1708-open')")
        page.wait_for_function("document.querySelector('#mb709-board-tabs').nextElementSibling?.id==='wrap'")
        assert boards.is_visible() and page.locator(".mb709-tab").count() == 2
        assert not errors, errors
        browser.close()
    print("PASS: a calm board on a computer, a tablet and a phone, for the teacher and the pupil")
finally:
    server.shutdown()
