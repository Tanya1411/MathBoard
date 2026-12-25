#!/usr/bin/env python3
"""Constructions draw nothing twice; tools always switch; open properties close only when the user closes them."""
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CORE = ROOT / "public" / "board-core-v718.js"
HOOK = "window.mb18v24={eligible"

HELPERS = """(()=>{
 const P=([x,y])=>({x,y});
 window.T={
  fig(type,a,b){const o={type,a:P(a),b:P(b),color:'#172033',size:2,nl:1,namesOff:true};items.push(o);return o},
  geo(kind,o){const q={type:'geo-construction',kind,anchors:[],base:null,color:'#1f5fd6',size:2,dash:true,...o};items.push(q);mb18v18Init(q);return q},
  v:(item,index)=>({kind:'vertex',item,index}),
  clear(){items.length=0;sel=null},
  aux(f,k){sel=f;buildAux(f,k)},
  // Everything a plan draws, written so that the same mark always reads the same.
  // A thin helper line may be drawn over once, as a line of the figure itself.
  marks(o){
   const p=mb18v24.plan(o),n=q=>Math.round(q.x*2)+','+Math.round(q.y*2),out=[];
   for(const s of p.steps){const a=s.action;if(!a)continue;
    if(a.kind==='point'&&a.p)out.push('point '+n(a.p));
    if(a.kind==='line'&&a.a&&a.b)out.push((a.guide?'thin ':'')+'line '+[n(a.a),n(a.b)].sort().join(' '));
    if(a.kind==='arc'&&a.c)out.push('arc '+[n(a.c),Math.round(a.r*2),(+a.start).toFixed(3),(+a.sweep).toFixed(3)].join(' '));}
   return {steps:p.steps.length,marks:out,notes:p.steps.map(s=>s.note)}},
 };})()"""


def main():
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=str(ROOT / "public")))
    SimpleHTTPRequestHandler.log_message = lambda *args: None
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}"
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(viewport={"width": 1440, "height": 900}, service_workers="block")
        context.route("**/*", lambda route: route.continue_() if route.request.url.startswith(base + "/") else route.abort())
        source = CORE.read_text(encoding="utf-8")
        assert source.count(HOOK) == 1
        # The test looks inside the board through one extra line that only this copy has.
        hooked = source.replace(HOOK, "window.inside=code=>eval(code);" + HOOK)
        context.route("**/board-core-v718.js*", lambda route: route.fulfill(body=hooked, content_type="application/javascript; charset=utf-8"))
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(base + "/board.html", wait_until="domcontentloaded")
        page.wait_for_function("typeof window.mb311RoomBoard?.read==='function' && typeof window.mb19?.selectTool==='function' && !!window.mbRelease112")
        page.wait_for_timeout(1500)

        def inside(code):
            return page.evaluate("code=>window.inside(code)", code)

        inside(HELPERS)

        def plan(build):
            page.evaluate("T.clear()")
            return page.evaluate("()=>{const f=T.fig('scal',[200,200],[500,400]),v=[0,1,2].map(i=>T.v(f,i));return T.marks((()=>{" + build + "})())}")

        # 1. No point, line or arc is drawn twice, however many constructions meet.
        scenes = {
            "midperp": "return T.geo('midperp',{anchors:[v[0],v[1]]})",
            "bisector": "return T.geo('bisector',{anchors:[v[0],v[1],v[2]]})",
            "incircle": "return T.geo('incircle',{anchors:v})",
            "circumcircle": "return T.geo('circumcircle',{anchors:v})",
            "everything": "for(const k of ['med','bis','alt','mid'])T.aux(f,k);T.geo('incircle',{anchors:v});T.geo('circumcircle',{anchors:v});return f",
            "square": "T.clear();const s=T.fig('sq',[200,200],[500,500]);T.aux(s,'diag');return s",
            "octagon": "T.clear();return T.fig('oct',[200,200],[500,500])",
        }
        alone = {}
        for name, build in scenes.items():
            result = alone[name] = plan(build)
            repeated = {mark for mark in result["marks"] if result["marks"].count(mark) > 1}
            assert result["marks"] and not repeated, (name, repeated)

        # 2. Lines that are already on the board are used, not built again.
        known = {
            "incircle": "T.geo('bisector',{anchors:[v[1],v[0],v[2]]});T.geo('bisector',{anchors:[v[0],v[1],v[2]]});",
            "circumcircle": "T.geo('midperp',{anchors:[v[0],v[1]]});T.geo('midperp',{anchors:[v[1],v[2]]});",
        }
        for name, ready in known.items():
            reused = plan(ready + scenes[name])
            assert reused["steps"] < alone[name]["steps"], (name, reused["steps"], alone[name]["steps"])

        # 3. A press on a tool always leaves the hand, by button and by key, wherever the focus is.
        page.evaluate("T.clear()")
        hand = lambda: inside("handMode")
        for tool in ("pen", "line", "text", "select", "scal"):
            inside("setHandMode(true)")
            page.evaluate("tool=>document.querySelector(`[data-tool=\"${tool}\"]`).click()", tool)
            assert not hand() and inside("tool") == tool, tool
        inside("setHandMode(true)")
        page.evaluate("document.querySelector('[data-tool=select]').focus()")
        page.keyboard.press("p")
        assert not hand() and inside("tool") == "pen"

        # 4. Open properties stay until ×, Escape or a click on an empty place.
        def draw_figure(tool, start, end):
            page.evaluate("tool=>mb19.selectTool(tool)", tool)
            page.mouse.move(*start)
            page.mouse.down()
            page.mouse.move(*end, steps=5)
            page.mouse.up()
            page.wait_for_timeout(150)

        def centre(index):
            return inside(f"""(()=>{{const o=items[{index}],q=worldToScreen({{x:(o.a.x+o.b.x)/2,y:(o.a.y+o.b.y)/2}}),r=cv.getBoundingClientRect();
                return [r.left+q.x*r.width/W,r.top+q.y*r.height/H]}})()""")

        def opened():
            page.wait_for_timeout(250)
            return page.locator("#object-inspector.open").count() == 1 and page.locator("#mb34-selection-dock").is_visible()

        def title():
            return page.locator("#object-inspector .oi-title").inner_text()

        empty = (520, 740)
        draw_figure("scal", (420, 260), (620, 420))
        draw_figure("circle", (800, 300), (900, 380))
        page.evaluate("mb19.selectTool('select')")
        page.mouse.click(*centre(1))
        assert not opened(), "one click must not open the properties"
        page.mouse.dblclick(*centre(0))
        assert opened()
        page.mouse.click(*centre(1))
        assert opened() and title() == "Коло", "the panel follows the selection"
        page.evaluate("mb19.selectTool('pen')")
        assert opened(), "another tool"
        draw_figure("pen", (300, 600), (400, 640))
        assert opened() and title() == "Коло", "drawing"
        page.keyboard.press("Control+z")
        assert opened() and title() == "Коло", "undo"
        page.keyboard.press("Control+y")
        assert opened(), "redo"
        inside("setHandMode(true)")
        assert opened(), "hand"
        page.mouse.move(*empty)
        page.mouse.down()
        page.mouse.move(empty[0] + 30, empty[1] + 20, steps=4)
        page.mouse.up()
        assert opened(), "moving the board"
        page.evaluate("mb19.selectTool('select')")
        page.mouse.move(*empty)
        page.mouse.down()
        page.mouse.move(empty[0] + 40, empty[1] + 30, steps=4)
        page.mouse.up()
        assert opened() and title() == "Коло", "a frame around nothing"
        size = page.locator("#object-inspector [data-prop=size]").first
        size.evaluate("e=>{e.value=9;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))}")
        assert inside("items.map(o=>o.size)")[1] == 9 and opened(), "a change goes to the object in the panel"
        page.mouse.click(*empty)
        assert not opened(), "a click on an empty place closes"
        page.mouse.dblclick(*centre(1))
        assert opened()
        page.locator("#object-inspector .oi-close").click()
        assert not opened(), "the × closes"
        page.mouse.dblclick(*centre(1))
        assert opened()
        page.keyboard.press("Escape")
        assert not opened(), "Escape closes"
        page.mouse.dblclick(*centre(1))
        assert opened()
        page.keyboard.press("Delete")
        assert not opened(), "nothing to show for a deleted object"

        assert not errors, errors
        browser.close()
    server.shutdown()
    print("constructions, tools and open properties: ok")


if __name__ == "__main__":
    main()
