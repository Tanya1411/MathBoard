"""Stress real canvas drawing and local multi-board switching."""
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
        p.wait_for_function("typeof window.mb311RoomBoard?.read==='function' && typeof window.mb710Boards?.active==='function'")
        p.locator("#mb709-board-tabs .mb709-plus").wait_for(state="visible")
        p.wait_for_timeout(5000)
        def counts():
            return p.evaluate("JSON.parse(window.mb311RoomBoard.read()).pages.map(x=>x.length)")
        def active():
            return p.evaluate("window.mb710Boards.active()")
        def switch(board_id):
            if active() != board_id:
                p.locator(f'#mb709-board-tabs [data-board-id="{board_id}"] [role="tab"]').click()
                p.wait_for_function("(id)=>window.mb710Boards.active()===id", arg=board_id)
        def draw(n):
            p.evaluate("window.mb19.selectTool('pen')")
            b = p.locator("#c").bounding_box()
            assert b and b["width"]>150 and b["height"]>150, b
            for i in range(n):
                x = b["x"] + b["width"]*(.30 + .035*(i%10))
                y = b["y"] + b["height"]*(.27 + .035*((i//10)%10))
                p.mouse.move(x,y)
                p.mouse.down()
                p.mouse.move(x+30,y+15,steps=3)
                p.mouse.up()
        def add_board():
            old = active()
            p.locator("#mb709-board-tabs .mb709-plus").click()
            p.wait_for_function("(id)=>window.mb710Boards.active()!==id",arg=old)
            return active()
        report["empty"] = snapshot(cdp)
        first = active()
        assert counts() == [0], counts()
        start = time.monotonic()
        for k in range(10):
            if k:
                p.locator("[data-mb18-add]:visible").first.click()
                p.wait_for_function("(n)=>JSON.parse(window.mb311RoomBoard.read()).pages.length===n",arg=k+1)
            draw(100)
            assert counts() == [100]*(k+1), (k,counts())
            print("STRESS_PAGE", k+1, sum(counts()), flush=True)
        report["draw_seconds"] = round(time.monotonic()-start,2)
        p.wait_for_timeout(3000)
        report["large_board"] = snapshot(cdp)
        second = add_board()
        assert counts() == [0], counts()
        draw(20)
        assert counts() == [20], counts()
        third = add_board()
        assert counts() == [0], counts()
        draw(30)
        assert counts() == [30], counts()
        expected = {first:[100]*10, second:[20], third:[30]}
        start = time.monotonic()
        for cycle in range(5):
            for board_id, expected_counts in expected.items():
                switch(board_id)
                assert counts() == expected_counts, (cycle,board_id,counts())
        # The active board must keep its complete Undo/Redo state after tab switching.
        p.keyboard.press("Control+z")
        p.wait_for_function("JSON.parse(window.mb311RoomBoard.read()).pages[0].length===29")
        p.keyboard.press("Control+y")
        p.wait_for_function("JSON.parse(window.mb311RoomBoard.read()).pages[0].length===30")
        switch(first)
        p.keyboard.press("Control+z")
        p.wait_for_function("JSON.parse(window.mb311RoomBoard.read()).pages.flat().length===999")
        p.keyboard.press("Control+y")
        p.wait_for_function("JSON.parse(window.mb311RoomBoard.read()).pages.flat().length===1000")
        assert counts()==expected[first]
        report["undo_redo_after_switch"] = True
        report["switches"] = 15
        report["switch_seconds"] = round(time.monotonic()-start,2)
        switch(first)
        p.wait_for_timeout(3000)
        report["three_boards"] = snapshot(cdp)
        p.wait_for_timeout(120000)
        report["after_120s"] = snapshot(cdp)
        assert counts() == expected[first]
        p.reload(wait_until="domcontentloaded")
        p.wait_for_function("typeof window.mb710Boards?.active==='function' && typeof window.mb311RoomBoard?.read==='function'")
        p.locator("#mb709-board-tabs .mb709-plus").wait_for(state="visible")
        p.wait_for_timeout(1000)
        assert p.evaluate("window.mb710Boards.list().length") == 3
        for board_id, expected_counts in expected.items():
            switch(board_id)
            assert counts() == expected_counts, (board_id,counts())
        switch(first)
        report["after_reload"] = snapshot(cdp)
        report["boards"] = 3
        report["objects"] = sum(sum(x) for x in expected.values())
        report["pages"] = sum(len(x) for x in expected.values())
        report["page_errors"] = errors
        print("LARGE_WORKLOAD", json.dumps(report,ensure_ascii=False),flush=True)
        assert not errors, errors
        ctx.close()
        browser.close()
finally:
    server.shutdown()
    Path("mathboard-large-workload.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf-8")
