"""Measure local board startup and idle resource usage in Chromium without Google accounts."""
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
report = []

def metrics(cdp):
    return {m["name"]: m["value"] for m in cdp.send("Performance.getMetrics")["metrics"]}

try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for name, width, height, mobile in [
            ("desktop", 1440, 900, False),
            ("tablet", 820, 1180, True),
            ("phone", 390, 844, True),
        ]:
            ctx = browser.new_context(viewport={"width": width, "height": height},
                                      has_touch=mobile, is_mobile=mobile,
                                      service_workers="block")
            ctx.route("**/*", lambda route: route.continue_()
                      if route.request.url.startswith(base + "/") else route.abort())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            cdp = ctx.new_cdp_session(page)
            cdp.send("Performance.enable")
            started = time.monotonic()
            page.goto(base + "/board.html", wait_until="domcontentloaded")
            page.wait_for_function("typeof window.mb311RoomBoard?.read==='function'", timeout=30000)
            ready_ms = round((time.monotonic() - started) * 1000)
            assert page.locator("canvas").count() > 0, name
            # Let deferred startup callbacks finish before measuring idle behavior.
            page.wait_for_timeout(5000)
            before = metrics(cdp)
            sample_start = time.monotonic()
            page.wait_for_timeout(5000)
            after = metrics(cdp)
            elapsed = time.monotonic() - sample_start
            row = {
                "profile": name,
                "viewport": [width, height],
                "board_ready_ms": ready_ms,
                "idle_seconds": round(elapsed, 2),
                "js_heap_mib_start": round(before["JSHeapUsedSize"] / 1048576, 2),
                "js_heap_mib_end": round(after["JSHeapUsedSize"] / 1048576, 2),
                "dom_nodes_start": int(before["Nodes"]),
                "dom_nodes_end": int(after["Nodes"]),
                "idle_task_ms": round((after["TaskDuration"] - before["TaskDuration"]) * 1000, 2),
                "idle_layouts": int(after["LayoutCount"] - before["LayoutCount"]),
                "page_errors": errors,
            }
            report.append(row)
            print("PERFORMANCE", json.dumps(row, ensure_ascii=False), flush=True)
            assert not errors, (name, errors)
            ctx.close()
        browser.close()
finally:
    server.shutdown()
    Path("mathboard-performance.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
