"""Flash cards: a formula is recalled, turned and marked; the progress stays for the next visit."""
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
errors = []


def shot(page, name):
    if SHOTS:
        page.wait_for_timeout(400)
        page.screenshot(path=f"{SHOTS}/{name}.png")


def turn(page, right):
    """Turn the card, mark the answer and return the name of the formula."""
    assert page.locator(".mbfc-back").count() == 0, "the answer is not on the page before the turn"
    page.click(".mbfc-card")
    name = page.inner_text(".mbfc-name")
    page.click(".mbfc-yes" if right(name) else ".mbfc-no")
    return name


def context(browser, **options):
    ctx = browser.new_context(service_workers="block", device_scale_factor=2 if SHOTS else 1, **options)
    ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith(base + "/") else r.abort())
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    return ctx, page


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()

        # The pupil's page on a phone, without a board.
        ctx, page = context(browser, viewport={"width": 360, "height": 640})
        page.goto(base + "/kartky.html")
        page.wait_for_selector(".mbfc-card")
        shot(page, "phone-question")
        page.click(".mbfc-card")
        shot(page, "phone-answer")
        page.click(".mbfc-yes")
        names = [turn(page, lambda name: name != "Квадрат різниці") for _ in range(11)]
        assert names[0] == names[3] == "Квадрат різниці", names
        assert page.locator(".mbfc-end li").count() == 1
        shot(page, "phone-result")
        page.reload()
        assert page.inner_text(".mbfc-count").startswith("Картка 1 з 12")
        assert json.loads(page.evaluate("localStorage.getItem('mb-flash-cards-v1')"))["turn"] == 12

        # The other side: the name would give the answer away, so it comes after the turn.
        page.click("[data-way=reverse]")
        seen = set()
        for _ in range(7):
            assert page.locator(".mbfc-name").count() == 0
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            seen.add(turn(page, lambda name: True))
        assert len(seen) == 7

        # Another topic: it opens by its own link, and its formulas fit a narrow phone.
        page.emulate_media(reduced_motion="reduce")
        page.goto(base + "/kartky.html#fractions")
        page.wait_for_selector("[data-topic=fractions][aria-pressed=true]")
        page.click("[data-way=direct]")
        for topic in ("fractions", "powers", "roots", "quadratics"):
            page.click(f"[data-topic={topic}]")
            for n in range(8):
                turn(page, lambda name: True) if n else page.click(".mbfc-card")
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                if not n:
                    shot(page, "phone-" + topic)
                    page.click(".mbfc-yes")
        # The bar of a root stands over its number, and the sign is as tall as a fraction under it.
        page.evaluate("document.body.append(Object.assign(mbFlashCards.formula('√{a|b}'), {id: 'tall'}), Object.assign(mbFlashCards.formula('√(a^2)=|a|'), {id: 'low', style: 'color: green'}))")
        tall, low = (page.locator(f"#{name} .mbfc-root svg").bounding_box()["height"] for name in ("tall", "low"))
        assert tall > 1.5 * low > 0, (tall, low)
        assert page.evaluate("[...document.querySelectorAll('.mbfc-root path')].every(e => getComputedStyle(e).stroke === getComputedStyle(e.closest('.mbfc-root')).color)")
        assert page.get_attribute("#tall", "aria-label") == "корінь із ((a)/(b))"
        assert page.get_attribute("#low", "aria-label") == "корінь із (a²) = модуль a"
        ctx.close()

        # The window on the board: for the teacher with a link, for a pupil without it.
        ctx, page = context(browser, viewport={"width": 1366, "height": 768})
        page.goto(base + "/board.html")
        page.wait_for_function("typeof window.mb19?.selectTool==='function' && !!window.mbRelease112")
        page.wait_for_timeout(2000)
        page.click('#mb669-menu button[aria-label="Математика"]')
        page.click("text=Картки для запам’ятовування >> visible=true")
        assert page.locator("#mb-flash-cards .mbfc-link").count() == 1
        page.keyboard.press("Enter")
        assert page.locator("#mb-flash-cards .mbfc-back").is_visible()
        shot(page, "board-window")
        page.keyboard.press("Escape")
        assert not page.locator("#mb-flash-cards").is_visible()
        page.evaluate("() => { window.mbPupil = true; window.mbFlashCards.open(); }")
        assert page.locator("#mb-flash-cards .mbfc-card").is_visible()
        assert page.locator("#mb-flash-cards .mbfc-link").count() == 0
        assert not errors, errors
        browser.close()
    print("Flash cards: OK")
finally:
    server.shutdown()
