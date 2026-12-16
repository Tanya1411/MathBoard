"""Exercise local board drawing, page creation, and sustained idle memory."""
import json
import threading
import time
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
report = {}

def snapshot(cdp):
    cdp.send("HeapProfiler.collectGarbage")
    m = {x["name"]: x["value"] for x in cdp.send("Performance.getMetrics")["metrics"]}
    return {"heap_mib": round(m["JSHeapUsedSize"] / 1048576, 2),
            "dom_nodes": int(m["Nodes"]), "task_ms": round(m["TaskDuration"] * 1000, 2)}

try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(viewport={"width":1440,"height":900}, service_workers="block")
        ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith(base + "/") else r.abort())
        p = ctx.new_page()
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        cdp = ctx.new_cdp_session(p)
        cdp.send("Performance.enable")
        p.goto(base+"/board.html", wait_until="domcontentloaded")
        p.wait_for_function("typeof window.mb311RoomBoard?.read==='function' && typeof window.mb19?.selectTool==='function'")
        p.wait_for_timeout(5000)
        count = lambda: p.evaluate("JSON.parse(window.mb311RoomBoard.read()).pages.flat().length")
        page_count = lambda: p.evaluate("JSON.parse(window.mb311RoomBoard.read()).pages.length")
        report["empty"] = snapshot(cdp)
        initial_count = count()
        initial_pages = page_count()
        start = time.monotonic()
        for k in range(5):
            if k:
                old = page_count()
                p.locator("[data-mb18-add]:visible").first.click()
                p.wait_for_function("(n)=>JSON.parse(window.mb311RoomBoard.read()).pages.length===n+1", arg=old)
            p.evaluate("window.mb19.selectTool('pen')")
            b = p.locator("#c").bounding_box()
            assert b and b["width"]>150 and b["height"]>150, b
            for i in range(20):
                x = b["x"] + b["width"]*(.30 + .035*(i%5))
                y = b["y"] + b["height"]*(.30 + .045*(i//5))
                p.mouse.move(x,y)
                p.mouse.down()
                p.mouse.move(x+30,y+15,steps=3)
                p.mouse.up()
        p.wait_for_function("(n)=>JSON.parse(window.mb311RoomBoard.read()).pages.flat().length>=n+100",arg=initial_count)
        report["objects"] = count()
        report["pages"] = page_count()
        report["draw_seconds"] = round(time.monotonic()-start,2)
        assert report["pages"] == initial_pages+4
        p.wait_for_timeout(3000)
        report["loaded"] = snapshot(cdp)
        p.wait_for_timeout(60000)
        report["after_60s"] = snapshot(cdp)
        assert count() == report["objects"] and page_count() == report["pages"]
        p.reload(wait_until="domcontentloaded")
        p.wait_for_function("typeof window.mb311RoomBoard?.read==='function'")
        p.wait_for_function("(n)=>JSON.parse(window.mb311RoomBoard.read()).pages.flat().length===n",arg=report["objects"])
        assert page_count()==report["pages"]
        report["after_reload"] = snapshot(cdp)
        report["page_errors"] = errors
        print("WORKLOAD", json.dumps(report, ensure_ascii=False), flush=True)
        assert not errors, errors
        ctx.close()
        browser.close()
finally:
    server.shutdown()
    Path("mathboard-workload.json").write_text(json.dumps(report, ensure_ascii=False,indent=2),encoding="utf-8")
