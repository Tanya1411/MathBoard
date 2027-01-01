"""An answer with a fraction is typed with a bar, on the board and in homework, and is checked as before."""
import json
import os
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SHOTS = os.environ.get("MB_SHOTS")


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(ROOT / "public")))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}"
errors = []

with sync_playwright() as pw:
    browser = pw.chromium.launch()

    # The field alone: what is typed and what line it gives.
    page = browser.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(base + "/privacy.html")
    page.set_content("<body></body>")
    for name in ("task-check.js", "fraction-field.js"):
        page.add_script_tag(url=f"{base}/{name}")
    page.evaluate("()=>{window.f=mbFractions.field();document.body.append(f.root,mbFractions.button(()=>f))}")

    def typed(*keys):
        page.evaluate("()=>{f.value='';f.focus()}")
        for key in keys:
            if key == "дріб":
                page.click(".mbf-button")
            elif key in ("ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Backspace"):
                page.keyboard.press(key)
            else:
                page.keyboard.type(key)
        assert "/" not in page.evaluate("[...document.querySelectorAll('.mbf-field input')].map(e=>e.value).join('|')") or "км/год" in keys[0], keys
        return page.evaluate("f.value")

    for keys, line, right in (
        (["3/4"], "3/4", "3/4"),
        (["дріб", "3", "ArrowDown", "4"], "3/4", "0,75"),
        (["-", "дріб", "3", "дріб", "4"], "-3/4", "-3/4"),
        (["2", "дріб", "1", "дріб", "3"], "2 1/3", "7/3"),
        (["(x+1)/x-2"], "(x+1)/(x-2)", "(x+1)/(x−2)"),
        (["дріб", "x+1", "дріб", "2x", "дріб", "+5"], "(x+1)/(2x)+5", "(x+1)/(2x)+5"),
        (["5a/b", "ArrowRight", "c"], "5a/b·c", "5ac/b"),
        (["x", "дріб", "1", "дріб", "2"], "x·1/2", "x/2"),
        (["a/b", "ArrowRight", "^2"], "(a/b)^2", "a²/b²"),
        (["x=1/2", "ArrowRight", "; x=3"], "x=1/2; x=3", "1/2; 3"),
        (["1/2x"], "1/(2x)", "1/(2x)"),
        (["x/2+1/3"], "x/2+1/3", "(3x+2)/6"),
        (["|x|/2=3"], "(|x|)/2=3", "(|x|)/2=3"),
        (["60 км/год"], "60 км/год", "60 км/год"),
        (["3/", "Backspace", "5"], "35", "35"),
    ):
        got = typed(*keys)
        assert got == line, (keys, got, line)
        assert page.evaluate("([a,b])=>mbTaskCheck.check(a,b)", [got, right]) is True, (keys, got, right)
        # Opened again, it shows the same and stays the same after a change.
        again = page.evaluate("v=>{f.value='';f.value=v;const same=f.value;f.focus();f.insert('1');f.root.querySelector('input:focus').value=f.root.querySelector('input:focus').value.slice(0,-1);f.root.querySelector('input:focus').dispatchEvent(new Event('input',{bubbles:true}));return [same,f.value]}", got)
        assert again == [got, got], (got, again)
    # A saved answer is not rewritten until somebody changes it; an unfinished fraction is known.
    assert page.evaluate("f.value='1/2x + (3)/(4)',f.value") == "1/2x + (3)/(4)"
    typed("3/")
    assert page.evaluate("f.unfinished") is True
    typed("дріб")
    assert page.evaluate("[f.value,f.unfinished]") == ["", False]
    # Every answer of the ready tasks is kept by the field in its meaning.
    page.add_script_tag(url=base + "/topic-tasks.js")
    bad = page.evaluate("""()=>{const bad=[];for(const topic of [...mbTopicTasks.topics,...mbTopicTasks.sets])for(let k=0;k<6;k++)for(const t of mbTopicTasks.generate(topic,null,0)){
      const a=t.answer;if(!a?.includes('/')||mbTaskCheck.check(a,a,t.text)!==true)continue;f.value='';f.value=a;const e=f.root.querySelector('input');e.dispatchEvent(new Event('input',{bubbles:true}));
      if(mbTaskCheck.check(f.value,a,t.text)!==true)bad.push([a,f.value])}return bad}""")
    assert not bad, bad[:12]
    page.close()
    print("PASS a fraction is typed with a bar and read as before", flush=True)

    for phone in (False, True):
        options = {**pw.devices["iPhone 13"]} if phone else {"viewport": {"width": 1366, "height": 768}}
        options.pop("default_browser_type", None)
        if SHOTS and not phone:
            options["device_scale_factor"] = 2
        ctx = browser.new_context(service_workers="block", locale="uk-UA", **options)
        ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith((base, "blob:", "data:")) else r.abort())
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(base + "/board.html", wait_until="domcontentloaded")
        page.wait_for_function("window.mbTaskBoard&&window.mb142&&document.querySelector('#mb-task-bars')")
        page.wait_for_timeout(600)
        page.evaluate("mbTaskBoard.insert({text:'Скоротіть дріб:\\n(x² − 1)/(2x + 2)',answer:'(x−1)/2',hint:'Винесіть 1/2'},{x0:0,y0:60,x1:innerWidth,y1:innerHeight})")
        bar = page.locator(".mbta")
        first = bar.get_by_label("Відповідь до задачі 1")
        first.wait_for()
        first.click()
        bar.get_by_label("Дріб", exact=True).click()
        page.keyboard.type("x-1")
        # Leaving an unfinished fraction neither sends nor loses it.
        page.keyboard.press("Enter")
        page.wait_for_function("document.querySelector('.mbta p').textContent.includes('Допишіть дріб')")
        assert page.evaluate("mbTaskBoard.view().tasks[0].reply||''") == ""
        page.wait_for_timeout(300)
        assert bar.get_by_label("Чисельник").input_value() == "x-1"
        bar.get_by_label("Знаменник").click()
        page.keyboard.type("2")
        page.wait_for_function("!document.querySelector('.mbta p').textContent")
        if SHOTS:
            page.screenshot(path=f"{SHOTS}/vvedennia-{'telefon' if phone else 'komp'}.png")
        page.keyboard.press("Enter")
        page.locator(".mbta[data-verdict=ok]").wait_for()
        assert page.evaluate("mbTaskBoard.view().tasks[0].reply") == "(x-1)/2"
        bar.get_by_label("Знаменник").fill("3")
        page.keyboard.press("Enter")
        page.locator(".mbta[data-verdict=bad]").wait_for()
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        if SHOTS:
            page.screenshot(path=f"{SHOTS}/pereviryno-{'telefon' if phone else 'komp'}.png")
        ctx.close()
    print("PASS the answer bar on a computer and a phone", flush=True)
    assert not errors, errors
    browser.close()
server.shutdown()
