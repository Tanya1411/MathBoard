"""«Написати в підтримку»: on the site, on the board, on a phone and after a message about a limit; a pupil does not see it."""
import os
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1] / "public"
SHOTS = os.environ.get("MB_SHOTS")


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}"
errors = []


def show(browser, path, **kw):
    ctx = browser.new_context(service_workers="block", locale="uk-UA", device_scale_factor=2 if SHOTS else 1, **kw)
    ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith(base + "/") else r.abort())
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(base + path, wait_until="domcontentloaded")
    if "board" in path:
        page.wait_for_function("typeof window.mb19?.selectTool==='function' && !!window.mbRelease112 && !!document.querySelector('#mb-phone-delete')")
        page.wait_for_timeout(1500)
    return page


def shot(page, name):
    if SHOTS:
        page.wait_for_timeout(400)
        page.screenshot(path=f"{SHOTS}/{name}.png")


def window(page, phone=False):
    """The open window has the address and links that leave the page where it is."""
    box = page.locator("#mb-action-dialog")
    box.wait_for()
    email = page.evaluate("mbSupport.email")
    assert box.locator("h2").inner_text() == "Написати в підтримку" and email in box.inner_text()
    links = box.locator("a").evaluate_all("a=>a.map(x=>[x.href,x.target])")
    assert len(links) == (1 if phone else 2) and all(t == "_blank" for _, t in links), links
    assert links[-1][0].startswith("mailto:" + email + "?subject="), links
    if not phone:
        query = parse_qs(urlparse(links[0][0]).query)
        assert query["to"] == [email] and "Що сталося" in query["body"][0], query
    r = box.bounding_box()
    assert r["x"] >= 0 and r["x"] + r["width"] <= page.viewport_size["width"] and r["y"] + r["height"] <= page.viewport_size["height"], r
    return unquote(links[-1][0])


def close(page):
    page.locator("#mb-action-dialog .mb-action-close").click()
    page.locator("#mb-action-dialog").wait_for(state="detached")


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        site = show(browser, "/index.html", viewport={"width": 1280, "height": 800})
        site.locator(".footer [data-support]").click()
        window(site)
        shot(site, "sait")
        close(site)
        site.locator("#menu-toggle").click()
        site.locator("#site-menu [data-support]").click()
        window(site)
        close(site)
        assert site.locator("#site-menu").is_hidden()
        # The other public pages lead to the same place.
        site.goto(base + "/doshka-dlia-repetytora.html")
        assert site.get_by_role("link", name="Написати в підтримку").get_attribute("href") == "./#support"
        site.goto(base + "/index.html#support")
        site.locator("#support button[data-support]").click()
        window(site)
        close(site)
        shot(site, "dopomoha")

        board = show(browser, "/board.html", viewport={"width": 1366, "height": 768})
        board.locator("#mb674-view-btn").click()
        shot(board, "vyhliad")
        board.locator("#mb674-view-pop .mb-support-row").click()
        window(board)
        shot(board, "doshka")
        board.context.grant_permissions(["clipboard-read", "clipboard-write"])
        board.get_by_role("button", name="Скопіювати", exact=True).click()
        board.get_by_role("button", name="Скопійовано").wait_for()
        assert board.evaluate("navigator.clipboard.readText()") == board.evaluate("mbSupport.email")
        close(board)
        # The help window has it too, and the letter opens above it.
        board.locator("#mb674-view-btn").click()
        board.locator("#mb674-view-pop").get_by_role("button", name="Довідка", exact=True).click()
        board.locator("#mb999-help [data-page=release]").click()
        board.locator("#mb999-help [data-support]").click()
        window(board)
        close(board)
        board.locator("#mb999-help [data-close]").click()
        # A message about a limit leads to the letter, and the letter repeats the message.
        board.evaluate("void mbDialogs.alert('Досягнуто ліміту постійних дошок.',{support:true})")
        shot(board, "limit")
        board.locator("#mb-action-dialog").get_by_role("button", name="Написати в підтримку").click()
        board.locator("#mb-action-dialog .mb-action-mail").wait_for()
        assert "Досягнуто ліміту постійних дошок." in window(board)
        close(board)
        # An ordinary message has no such button.
        board.evaluate("void mbDialogs.alert('Готово.')")
        assert board.locator("#mb-action-dialog").get_by_role("button", name="Написати в підтримку").count() == 0
        close(board)
        # A pupil turns to the teacher.
        board.evaluate("()=>{window.mbPupil=true;window.dispatchEvent(new Event('mb-pages'));const p=document.createElement('p');p.id='t';document.body.append(p);mbSupport.offer(p,'x')}")
        board.wait_for_function("document.body.classList.contains('mb-pupil')")
        assert board.locator("#t button").count() == 0
        board.evaluate("void mbDialogs.alert('Досягнуто ліміту.',{support:true})")
        assert board.locator("#mb-action-dialog").get_by_role("button", name="Написати в підтримку").count() == 0
        close(board)
        board.locator("#mb674-view-btn").click()
        assert board.locator("#mb674-view-pop .mb-support-row").is_hidden()

        for w, h in ((360, 740), (320, 568)):
            phone = show(browser, "/board.html", viewport={"width": w, "height": h}, has_touch=True, is_mobile=True)
            phone.click("#mb1708-toolbar [data-menu]")
            phone.locator("#mb674-view-btn").click()
            phone.locator("#mb674-view-pop .mb-support-row").click()
            window(phone, phone=True)
            shot(phone, f"telefon-{w}")
            close(phone)
        assert not errors, errors
        print("PASS support on the site, the board and a phone; hidden for a pupil")
        browser.close()
finally:
    server.shutdown()
