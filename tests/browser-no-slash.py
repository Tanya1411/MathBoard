"""No fraction is shown with a slash: texts on the board, exercises, solutions line by line, tasks and every laboratory."""
import json
import os
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
import slash_check

ROOT = Path(__file__).resolve().parents[1]
SHOTS = os.environ.get("MB_SHOTS")


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(ROOT / "public")))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}"
errors = []
CLOSE = "for(const d of document.querySelectorAll('dialog[open]'))d.close()"


def clean(page, where):
    found = slash_check.slashes(page)
    assert not found, (where, found[:8])
    page.evaluate("mbPainted.clear()")


with sync_playwright() as pw:
    browser = pw.chromium.launch()
    ctx = browser.new_context(service_workers="block", locale="uk-UA", viewport={"width": 1366, "height": 850})
    ctx.add_init_script(slash_check.WATCH)
    ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith((base, "blob:", "data:")) else r.abort())
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(base + "/board.html", wait_until="domcontentloaded")
    page.wait_for_function("window.mb19&&window.mbFractions&&window.mbBoardPages&&window.mbTaskPanel&&document.documentElement.dataset.mbStartup==='ready'")
    page.wait_for_timeout(600)

    # The check itself sees a slash, on a page and on a canvas, whole or torn into pieces.
    page.evaluate("()=>{const o=Object.assign(document.createElement('option'));mbPainted.add('a/');mbPainted.add('1/2');const s=document.createElement('pre');s.id='probe';s.textContent='3/4';document.body.append(s)}")
    assert len(slash_check.slashes(page)) == 2
    page.evaluate("document.querySelector('#probe').remove();mbPainted.clear()")

    # What is a fraction in a text, and what is not. The text read from the page stays the same.
    shown = page.evaluate("""async list=>{const out=[];for(const text of list){const p=document.createElement('p');p.textContent=text;document.body.append(p);await 0;await new Promise(r=>setTimeout(r));
      out.push([p.textContent===text,p.querySelectorAll('mb-frac').length]);p.remove()}return out}""",
      ["a⁻ⁿ = 1/aⁿ", "(a/b)⁻ⁿ = (b/a)ⁿ", "x = (−b ± √D)/(2a)", "AD/AB = AE/AC", "2/3 · 3/4", "12 / 5 = 2,4",
       "Крок 1/4 · Умова", "8 / 10", "60 км/год", "PDF/PNG", "01/09/2026", "https://mathboard.pp.ua/a/b", "9/10 клас", "30°/60°"])
    assert all(same for same, _ in shown), shown
    assert [n for _, n in shown] == [1, 2, 1, 2, 2, 1] + [0] * 8, shown
    label = page.evaluate("""async()=>{const s=document.createElementNS('http://www.w3.org/2000/svg','svg');s.innerHTML='<text y="40">P = 3/8</text>';document.body.append(s);await new Promise(r=>setTimeout(r));
      const t=s.firstChild,r=[t.textContent,t.querySelectorAll('tspan').length];s.remove();return r}""")
    assert label == ["P = 3/8", 4], label
    print("PASS fractions are told from dates, units and counters", flush=True)

    # The rule beside the exercises of the course: letters in italics, digits upright, a power of brackets.
    text = "Від’ємний степінь\na⁻ⁿ = 1/aⁿ\n(a/b)⁻ⁿ = (b/a)ⁿ\ny = k/x, x ≠ 0"
    styles = [{"i": 1, "b": 1, "color": "#15803d"} if c in "abkxy" else {"b": 1} for c in text]
    lesson = json.loads(page.evaluate("mb78CloudBoard.snapshot()"))
    lesson["pages"][0] = [{"type": "text", "a": {"x": 60, "y": 90}, "text": text, "mb698Styles": styles, "color": "#1d2433", "size": 2, "fs": 24, "_id": 1},
                          {"type": "text", "a": {"x": 460, "y": 90}, "text": "Просто текст: 3/4 і (x+1)/2", "color": "#1d2433", "size": 2, "fs": 24, "_id": 2}]
    page.evaluate("raw=>mb54Board.openFiles([new File([raw],'u.json',{type:'application/json'})])", json.dumps(lesson))
    page.wait_for_function("JSON.parse(mb78CloudBoard.snapshot()).pages[0].length===2")
    page.wait_for_timeout(500)
    clean(page, "a text on the board")
    assert json.loads(page.evaluate("mb78CloudBoard.snapshot()"))["pages"][0][0]["text"] == text
    if SHOTS:
        page.screenshot(path=f"{SHOTS}/pravylo.png")
    print("PASS texts of a lesson", flush=True)

    # Every ready exercise, solved, with its explanation.
    page.evaluate("""()=>{const c=document.createElement('canvas').getContext('2d');c.canvas.width=900;c.canvas.height=700;window.probe=c;
      for(const e of mbFindError.exercises)mb19.previewFindError(c,e.id,900,700,[e.bad]);
      for(const e of mbOrderSteps.exercises)mb19.previewOrderSteps(c,e.id,900,700)}""")
    clean(page, "exercises")
    page.evaluate("mbSteps.open()")
    page.locator("#mb-steps .mbf-field").click()
    page.keyboard.type("3x+1=2/3")
    assert page.locator("#mb-steps .mbf-part").count() == 1
    page.keyboard.press("Enter")
    assert page.evaluate("JSON.parse(mb78CloudBoard.snapshot()).pages[0].at(-1).steps113.rows[0].expr") == "3x+1=2/3"
    page.evaluate("mbSteps.open()")
    for name, line in (("| |", "|x|"), ("√", "√(x)")):
        page.locator("#mb-steps .mbf-field").click()
        page.locator("#mb-steps .mbsc-keys button", has_text=name).first.click()
        page.keyboard.type("x")
        page.locator("#mb-steps .mbsc-keys button", has_text="→").click()
        page.keyboard.type("/2=3")
        assert page.locator("#mb-steps .mbf-part input").evaluate_all("l=>l.map(e=>e.value)") == [line, "2"], name
        page.wait_for_function("document.querySelector('#mb-steps .mbsc-look canvas').hidden===false")
        page.evaluate("()=>{const all=[...document.querySelectorAll('#mb-steps .mbf-field input')];window.was=all.map(e=>e.value)}")
        assert page.evaluate("was") == ["", line, "2", "=3"], page.evaluate("was")
        clean(page, "a solution line by line")
        page.evaluate(CLOSE + ";mbSteps.open()")
    page.evaluate(CLOSE)
    page.evaluate("""()=>{for(const rows of [['3x=5','x=5/3'],['x/2+1/3=1','3x+2=6','x=4/3'],['x/2=3','x=3/2']])mbSteps.draw(probe,{rows:rows.map(expr=>({expr,reason:'множимо на 1/2'}))},0,0,900,700)}""")
    clean(page, "notes of a solution")
    print("PASS exercises and solutions", flush=True)

    # A task of the teacher: the answer is typed with a bar, the condition is shown at once.
    page.click("#mb-topic-tasks-btn")
    page.click('#mb-topic-tasks [data-tab="own"]')
    page.fill(".mbtt-own textarea", "Скоротіть дріб (2x+2)/4")
    assert page.locator(".mbtt-look .mbf-frac").is_visible()
    page.locator(".mbtt-own .mbf-field").click()
    page.keyboard.type("(x+1)/2")
    page.click(".mbtt-own [type=submit]")
    assert page.evaluate("JSON.parse(localStorage.getItem('mb-own-tasks-v1'))[0].answer") == "(x+1)/2"
    page.locator("#mb-topic-tasks footer input").check()
    clean(page, "tasks")
    page.click("#mb-topic-tasks [data-close]")

    # Every window that opens by itself: laboratories, calculators, cards.
    names = page.evaluate("Object.keys(window).filter(k=>/^mb/.test(k)&&window[k]&&typeof window[k]==='object'&&typeof window[k].open==='function')")
    assert len(names) > 60, names
    for name in names:
        page.evaluate("n=>{try{window[n].open()?.catch?.(()=>{})}catch{}}", name)
        page.wait_for_timeout(60)
        if name in ("mb102", "mb103", "mb105"):  # Fractions, proportions, algebra: every topic to its last step.
            for topic in page.evaluate("[...document.querySelector('dialog[open] select').options].map(o=>o.value)"):
                page.evaluate("""v=>{const d=document.querySelector('dialog[open]'),s=d.querySelector('select');s.value=v;for(const t of ['input','change'])s.dispatchEvent(new Event(t,{bubbles:true}));
                  for(let i=0;i<5;i++)[...d.querySelectorAll('button')].find(b=>/Наступн|Далі/.test(b.textContent)&&!b.disabled)?.click()}""", topic)
                page.wait_for_timeout(20)
                clean(page, (name, topic))
        clean(page, name)
        page.evaluate(CLOSE)
    print("PASS laboratories:", len(names), flush=True)
    assert not errors, errors
    browser.close()
server.shutdown()
