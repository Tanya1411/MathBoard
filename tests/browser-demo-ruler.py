#!/usr/bin/env python3
"""In every step-by-step construction the ruler lies under its line, reads from left to right and shows true centimetres."""
import os
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CORE = ROOT / "public" / "board-core-v718.js"
HOOK = "window.mb18v24={eligible"
SHOTS = os.environ.get("RULER_SHOTS")

HELPERS = """(()=>{
 const P=([x,y])=>({x,y}),base=(type,a,b,more)=>({type,a:P(a),b:P(b),color:'#172033',size:2,nl:1,...more});
 const put=o=>{items.push(o);return o},geo=(kind,o)=>{const q=put({type:'geo-construction',kind,anchors:[],base:null,color:'#1f5fd6',size:2,dash:true,...o});mb18v18Init(q);return q};
 const tri=()=>put(base('scal',[200,200],[500,400])),v=(item,index)=>({kind:'vertex',item,index});
 // The base of this triangle is the lowest line of the drawing: there is no free room under it.
 const sides=(exact,flip)=>{const cm=37.8,p=[{x:200,y:500},{x:200+5*cm,y:500},{x:200+1.8*cm,y:500-2.4*cm}],q=flip?[p[1],p[0],p[2]]:p;
  return put(base('tri',[200,500-2.4*cm],[200+5*cm,500],{vertices:q,exactConstruction:exact,aux:{},mb49Base:[0,1]}))};
 const S={};
 for(const kind of ['sss','sas','asa'])S['triangle-'+kind]=()=>sides('triangle-'+kind);
 S['triangle-backwards']=()=>sides('triangle-sss',true);
 for(const t of ['tri','rtri','eq','scal','rect','sq','par','rhomb','trap','rtrap','kite','pent','hex','oct','ngon','cyl','cone','fcone','sph','pyr','fpyr','prism','cube','box'])S[t]=()=>put(base(t,[200,200],[460,480]));
 for(const [name,a,b] of [['right',[200,300],[500,300]],['left',[500,300],[200,300]],['up',[300,500],[300,200]],['down',[300,200],[300,500]],['rise',[200,500],[480,220]],['fall',[480,500],[200,220]]]){S['line-'+name]=()=>put(base('line',a,b));S['arrow-'+name]=()=>put(base('arrow',a,b))}
 S.angle=()=>put({type:'angle',v:P([300,400]),p1:P([500,400]),p2:P([420,220]),color:'#172033',size:2});
 for(const [kind,n] of [['midperp',2],['bisector',3],['incircle',3],['circumcircle',3]])S[kind]=()=>{const f=tri();return geo(kind,{anchors:[0,1,2].slice(0,n).map(i=>v(f,i))})};
 for(const aux of ['med','bis','alt','mid'])S['triangle-'+aux]=()=>{const f=tri();sel=f;buildAux(f,aux);return f};
 // Built with a set square; for the parallel line the ruler is only a guide beside it.
 for(const kind of ['parallel','perpendicular'])S[kind]=()=>{const f=tri();return geo(kind,{anchors:[v(f,2)],base:{kind:'polygon-edge',item:f,index:0}})};
 window.R={names:Object.keys(S),
  open(name){items.length=0;sel=null;const o=S[name]();if(!mb18v24.eligible(o))return null;window.shownPlan=mb18v24.plan(o);return shownPlan.steps.length},
  // Draws every step with a ruler and reads the numbers from what was really written on the canvas.
  look(w,h,only){const canvas=document.createElement('canvas');canvas.style.cssText=`position:fixed!important;inset:0 auto auto 0!important;width:${w}px!important;height:${h}px!important;min-height:0!important;max-width:none!important;max-height:none!important;border:0!important;z-index:99999`;canvas.id='ruler-look';document.getElementById('ruler-look')?.remove();document.body.append(canvas);
   const box=canvas.getBoundingClientRect();if(Math.abs(box.width-w)>1||Math.abs(box.height-h)>1)throw Error('canvas '+box.width+'x'+box.height);
   const c=canvas.getContext('2d'),out=[],write=c.fillText;
   for(const [i,s] of shownPlan.steps.entries()){const a=s.action;if(!a||!['line','ruler-place','measure-mid'].includes(a.kind)||only!=null&&i!==only)continue;
    const texts=[];c.fillText=function(t,x,y){const m=c.getTransform(),k=Math.min(2,devicePixelRatio||1);texts.push({t:String(t),x:(m.a*x+m.c*y+m.e)/k,y:(m.b*x+m.d*y+m.f)/k,angle:Math.atan2(m.b,m.a)});return write.apply(this,arguments)};
    mb18v24.render(shownPlan,i,canvas,.9);delete c.fillText;
    const {z,px,py}=mbDemoFit(shownPlan,bounds(shownPlan),w,h),q=p=>({x:px+p.x*z,y:py+p.y*z});
    const cm=texts.findLastIndex(t=>t.t==='см');let first=cm;while(first>0&&/^[0-9]+$/.test(texts[first-1].t))first--;
    out.push({step:i,z,a:q(a.a),b:q(a.b),numbers:cm<0?[]:texts.slice(first,cm)});}
   return out},
 };})()"""


def check(name, size, step, target_is_round):
    a, b, z = step["a"], step["b"], step["z"]
    where = (name, size, step["step"])
    length = ((a["x"] - b["x"]) ** 2 + (a["y"] - b["y"]) ** 2) ** 0.5
    numbers = step["numbers"]
    if not numbers:
        # The word «см» and the numbers are left out only on a very short ruler.
        assert length < 60, (where, "no scale", length)
        return 0
    upright = abs(a["x"] - b["x"]) < 1e-6
    start, end = sorted((a, b), key=lambda q: q["y"] if upright else q["x"])
    if upright and target_is_round and numbers[0]["y"] > numbers[-1]["y"]:
        start, end = end, start
    ux, uy = (end["x"] - start["x"]) / length, (end["y"] - start["y"]) / length
    for number in numbers:
        dx, dy = number["x"] - start["x"], number["y"] - start["y"]
        along, under = dx * ux + dy * uy, -dx * uy + dy * ux
        if number["t"] != "0":
            assert abs(along - float(number["t"]) * 37.8 * z) < 0.6, (where, "scale", number, along)
        assert under > 0 and (upright or under * ux > 0), (where, "not under the line", number)
        assert abs(number["angle"]) <= 1.5709, (where, "upside down", number)
        assert 0 <= number["x"] <= size[0] and 0 <= number["y"] <= size[1], (where, "outside", number)
    assert numbers[0]["t"] == "0", (where, numbers)
    return 1


def main():
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=str(ROOT / "public")))
    SimpleHTTPRequestHandler.log_message = lambda *args: None
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}"
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(viewport={"width": 1440, "height": 960}, service_workers="block")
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
        page.wait_for_function("typeof window.mb311RoomBoard?.read==='function' && !!window.mbRelease112")
        page.wait_for_timeout(1500)
        page.evaluate("code=>window.inside(code)", HELPERS)
        checked, skipped = {}, []
        for name in page.evaluate("R.names"):
            if not page.evaluate("name=>R.open(name)", name):
                skipped.append(name)
                continue
            for size in ((1354, 920), (900, 420), (360, 480)):
                steps = page.evaluate("([w,h])=>R.look(w,h)", list(size))
                checked[name] = checked.get(name, 0) + sum(check(name, size, step, name == "cyl") for step in steps)
            if SHOTS:
                steps = page.evaluate("R.look(700,480)")
                for step in steps[:3] + steps[-1:]:
                    page.evaluate("i=>R.look(700,480,i)", step["step"])
                    page.locator("#ruler-look").screenshot(path=f"{SHOTS}/{name}-{step['step']:02}.png")
        for name in ("triangle-sss", "triangle-sas", "triangle-asa", "triangle-backwards", "rect", "cube", "pyr", "cyl", "line-left", "midperp", "circumcircle"):
            assert checked.get(name), (name, "has no ruler")

        # The case from the lesson: 5 cm at the bottom of the drawing ends exactly at the number 5.
        page.evaluate("R.open('triangle-sss')")
        step = page.evaluate("R.look(1354,920)")[0]
        assert [n["t"] for n in step["numbers"]] == ["0", "1", "2", "3", "4", "5"], step["numbers"]
        assert abs(step["numbers"][5]["x"] - max(step["a"]["x"], step["b"]["x"])) < 0.6, step
        assert not errors, errors
        browser.close()
    server.shutdown()
    print("rulers checked:", sum(checked.values()), checked, "without a demonstration:", skipped)


if __name__ == "__main__":
    main()
