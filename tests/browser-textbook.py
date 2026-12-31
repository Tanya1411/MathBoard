"""A textbook is kept in the browser, opens where the teacher stopped, and an exercise cut out of it stands on the board."""
import json
import os
import subprocess
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
from browser_pdf import sample_pdf

ROOT = Path(__file__).resolve().parents[1]
SHOTS = os.environ.get("MB_SHOTS")
if not (ROOT / "public/vendor/pdfjs-4.10.38/pdf.worker.js").exists():
    subprocess.run(["sh", "scripts/build-pdf.sh"], cwd=ROOT, check=True)


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(ROOT / "public")))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}"


def ready(page):
    page.goto(base + "/board.html")
    page.wait_for_function("window.mb54Import && window.mbTextbook && typeof window.mb311RoomBoard?.read==='function' && !!window.mbRelease112")
    page.wait_for_timeout(1500)


def board(page):
    return json.loads(page.evaluate("window.mb311RoomBoard.read()"))


def shown(dialog, number):
    dialog.page.wait_for_function("n=>{const d=document.querySelector('#mb-textbook');return d.querySelector('nav input').value===n&&!d.querySelector('nav input').disabled&&/Обведіть/.test(d.querySelector('footer p').textContent)}", arg=number)


def frame(page, dialog, x0, y0, x1, y1):
    box = dialog.locator(".mbtb-page").bounding_box()
    page.mouse.move(box["x"] + box["width"] * x0, box["y"] + box["height"] * y0)
    page.mouse.down()
    page.mouse.move(box["x"] + box["width"] * x1, box["y"] + box["height"] * y1, steps=4)
    page.mouse.up()


def shot(page, name):
    if SHOTS:
        page.screenshot(path=f"{SHOTS}/{name}.png")


def check(browser, phone, profile):
    options = dict(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True) if phone else dict(viewport={"width": 1366, "height": 768})
    # A private window only refers to the file on the disk; a usual profile keeps a copy of it.
    ctx = browser.launch_persistent_context(profile, service_workers="block", **options)
    ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith((base + "/", "blob:")) else r.abort())
    ctx.set_default_timeout(12000)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    ready(page)
    if phone:
        page.locator("#mb18-board-btn").click()
        page.locator("#mb18-board-pop .mb-textbook-open").click()
    else:
        page.click('#mb669-menu button[aria-label="Математика"]')
        page.click("text=Підручник >> visible=true")
    dialog = page.locator("#mb-textbook")
    choose = dialog.locator("input[type=file]")

    # A broken file is not kept.
    dialog.locator(".mbtb-empty").wait_for()
    choose.set_input_files(dict(name="Зламаний.pdf", mimeType="application/pdf", buffer=b"not a PDF"))
    page.wait_for_function("/пошкоджений/.test(document.querySelector('#mb-textbook footer p').textContent)")
    assert dialog.locator(".mbtb-empty").is_visible() and not dialog.locator("nav").is_visible()

    # A file above the usual 25 MB opens too. Empty space at the front moves no page; offsets are read from the header.
    book = sample_pdf(60)
    if not phone:
        book += b"%" + b" " * (27 * 1024 * 1024) + b"\n" + book[book.rindex(b"startxref"):]
        large = Path(profile) / "download"
        large.mkdir()
        (large / "Алгебра 8.pdf").write_bytes(book)
        choose.set_input_files(str(large / "Алгебра 8.pdf"))
    else:
        choose.set_input_files(dict(name="Алгебра 8.pdf", mimeType="application/pdf", buffer=book))
    shown(dialog, "1")
    if not phone:
        (large / "Алгебра 8.pdf").unlink()
        large.rmdir()
    assert dialog.evaluate("d=>d.scrollWidth<=d.clientWidth+1&&d.getBoundingClientRect().right<=innerWidth+1")

    # The number printed on the page: page 5 of the file is page 3 of the book.
    number = dialog.locator("nav input")
    number.fill("5")
    number.press("Enter")
    shown(dialog, "5")
    dialog.locator("text=Номер не збігається?").click()
    dialog.locator("form:has-text('надруковано') input").fill("3")
    dialog.locator("text=Зберегти").click()
    assert number.input_value() == "3" and "із 58" in dialog.locator("nav").inner_text()
    number.fill("59")
    number.press("Enter")
    assert "Остання має номер 58" in dialog.locator("footer p").inner_text()
    number.fill("40")
    number.press("Enter")
    shown(dialog, "40")

    # Two exercises stand side by side or one under another, never one over another.
    before = board(page)
    cut = dialog.locator("text=Вирізане на дошку")
    assert cut.is_disabled()
    frame(page, dialog, .02, .3, .6, .5)
    assert cut.is_enabled()
    shot(page, "phone" if phone else "computer")
    cut.click()
    page.wait_for_function("n=>JSON.parse(window.mb311RoomBoard.read()).pages[0].filter(o=>o.type==='img').length===n", arg=1)
    assert not dialog.is_visible()
    page.evaluate("window.mbTextbook.open()")
    shown(dialog, "40")
    frame(page, dialog, .02, .3, .6, .5)
    cut.click()
    page.wait_for_function("n=>JSON.parse(window.mb311RoomBoard.read()).pages[0].filter(o=>o.type==='img').length===n", arg=2)
    one, two = [o for o in board(page)["pages"][0] if o["type"] == "img"]
    apart = one["b"]["x"] <= two["a"]["x"] or one["b"]["y"] <= two["a"]["y"]
    assert apart, (one, two)
    assert len(board(page)["pages"]) == len(before["pages"])
    picture = page.evaluate("""async()=>{const d=JSON.parse(window.mb311RoomBoard.read()),o=d.pages[0].find(o=>o.type==='img'),i=new Image();i.src=d.imgs[o.iid];await i.decode();
      const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const g=c.getContext('2d');g.drawImage(i,0,0);const p=g.getImageData(0,0,c.width,c.height).data;let dark=0;for(let k=0;k<p.length;k+=4)if(p[k]<90)dark++;return {ratio:i.width/i.height,dark}}""")
    assert abs(picture["ratio"] - (.58 * 160) / (.2 * 220)) < .1 and picture["dark"] > 100, picture
    page.wait_for_timeout(500)
    shot(page, "board-phone" if phone else "board-computer")

    # The book and the place in it outlive the page; the whole page becomes a page of the board.
    ready(page)
    pages = len(board(page)["pages"])
    page.evaluate("window.mbTextbook.open()")
    shown(dialog, "40")
    dialog.locator("[title='Наступна сторінка']").click()
    shown(dialog, "41")
    dialog.locator("text=Уся сторінка").click()
    dialog.wait_for(state="hidden")
    after = board(page)
    assert len(after["pages"]) == pages + 1 and any(o["type"] == "img" for o in after["pages"][-1])

    # Taken away for good. A pupil has no textbooks.
    page.evaluate("window.mbTextbook.open()")
    shown(dialog, "41")
    dialog.locator("text=Прибрати").click()
    page.locator("dialog[open]:not(#mb-textbook) button[type=submit], dialog[open]:not(#mb-textbook) form button:last-child").last.click()
    dialog.locator(".mbtb-empty").wait_for()
    dialog.locator("[aria-label='Закрити']").click()
    page.evaluate("() => { window.mbPupil = true; window.mbTextbook.open(); }")
    assert not dialog.is_visible()
    assert not errors, errors
    ctx.close()


try:
    with sync_playwright() as pw:
        for phone in (False, True):
            with tempfile.TemporaryDirectory() as profile:
                check(pw.chromium, phone, profile)
    print("Textbook: OK")
finally:
    server.shutdown()
