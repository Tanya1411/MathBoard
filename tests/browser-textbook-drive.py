"""A textbook added on the computer opens on the phone at the same page, goes to the Drive once and is taken away everywhere. Synthetic Drive."""
import hashlib
import json
import os
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse
from playwright.sync_api import sync_playwright
from browser_pdf import sample_pdf
import subprocess

ROOT = Path(__file__).resolve().parents[1]
SHOTS = os.environ.get("MB_SHOTS")
if not (ROOT / "public/vendor/pdfjs-4.10.38/pdf.worker.js").exists():
    subprocess.run(["sh", "scripts/build-pdf.sh"], cwd=ROOT, check=True)
FOLDER = "application/vnd.google-apps.folder"
API = "https://rooms.fixture.invalid"
files, uploads, broken = {}, [], []


class Site(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def do_PUT(self):
        """The address of a resumable upload. Large bodies do not pass through the interception of the browser."""
        meta = uploads[int(self.path.split("/")[-1])]
        raw = self.rfile.read(int(self.headers["Content-Length"]))
        if broken:
            status, answer = 403, {"error": {"errors": [{"reason": "storageQuotaExceeded"}]}}
        else:
            status, answer = 200, add(meta, raw)
        body = json.dumps({k: v for k, v in answer.items() if k != "raw"}).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Site, directory=str(ROOT / "public")))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}"


def add(meta, raw=b""):
    fid = f"file-{len(files)}"
    files[fid] = {"trashed": False, "appProperties": {}, **meta, "id": fid, "size": str(len(raw)), "sha256Checksum": hashlib.sha256(raw).hexdigest(), "raw": raw}
    return files[fid]


def google(r):
    req, url = r.request, urlparse(r.request.url)
    cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*", "Access-Control-Expose-Headers": "Location"}
    if req.method == "OPTIONS":
        return r.fulfill(status=204, headers=cors)
    args = {k: v[0] for k, v in parse_qs(url.query).items()}
    done = lambda data, status=200, **more: r.fulfill(status=status, headers={**cors, **more}, json=data)
    plain = lambda f: {k: v for k, v in f.items() if k != "raw"}
    fid = unquote(url.path.split("/files/")[1]) if "/files/" in url.path else ""
    if url.path.endswith("/about"):
        return done({"user": {"permissionId": "teacher"}})
    if req.method == "POST" and args.get("uploadType") == "resumable":
        uploads.append(json.loads(req.post_data))
        return done({}, Location=f"{base}/upload/{len(uploads) - 1}")
    if req.method == "POST":
        return done(plain(add(json.loads(req.post_data))))
    if not fid:
        want = "textbook-v1" in args["q"]
        found = [f for f in files.values() if not f["trashed"] and (f["appProperties"].get("mmcoMathBoard") == "textbook-v1" if want else FOLDER in args["q"] and f["mimeType"] == FOLDER)]
        return done({"files": [plain(f) for f in found]})
    if fid not in files:
        return done({}, 404)
    if args.get("alt"):
        return r.fulfill(status=200, headers=cors, body=files[fid]["raw"])
    if req.method == "PATCH":
        meta = json.loads(req.post_data)
        files[fid]["appProperties"].update(meta.pop("appProperties", {}))
        files[fid].update(meta)
    return done(plain(files[fid]))


def route(r):
    url = r.request.url
    if url.startswith("https://www.googleapis.com/"):
        return google(r)
    return r.continue_() if url.startswith((base + "/", "blob:")) else r.abort()


def device(pw, profile, errors, phone=False):
    options = dict(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True) if phone else dict(viewport={"width": 1366, "height": 768})
    ctx = pw.chromium.launch_persistent_context(profile, service_workers="block", locale="uk-UA", device_scale_factor=2 if SHOTS else 1, **options)
    ctx.set_default_timeout(15000)
    ctx.route("**/*", route)
    ctx.on("weberror", lambda e: errors.append(str(e.error)))
    page = ctx.new_page()
    return ctx, page


def start(page, signed=True):
    page.goto(base + "/board.html")
    page.wait_for_function("window.mb54Import&&window.mbTextbook&&window.mbTextbookDrive&&window.mbUnifiedDrive&&!!window.mbRelease112")
    page.wait_for_timeout(1000)
    if signed:
        page.evaluate("mbUnifiedDrive.accept({accessToken:'fixture',expiresIn:3600,subject:'teacher'})")
    page.evaluate("mbTextbook.open()")
    return page.locator("#mb-textbook")


def shown(page, number):
    page.wait_for_function("n=>{const i=document.querySelector('#mb-textbook nav input');return i.value===n&&!i.disabled&&/Обведіть/.test(document.querySelector('#mb-textbook footer p').textContent)}", arg=number)


def cloud(page, text):
    page.wait_for_function("t=>document.querySelector('#mb-textbook .mbtb-cloud').textContent.includes(t)", arg=text)


def turn(page, dialog, number):
    dialog.locator("nav input").fill(number)
    dialog.locator("nav input").press("Enter")
    shown(page, number)


def until(page, check):
    for _ in range(60):
        if check():
            return
        page.wait_for_timeout(250)
    raise AssertionError([{k: v for k, v in f.items() if k != "raw"} for f in files.values()])


def shot(page, name):
    if SHOTS:
        page.screenshot(path=f"{SHOTS}/{name}.png")


books = lambda: [f for f in files.values() if f["appProperties"].get("mmcoMathBoard") == "textbook-v1" and not f["trashed"]]
LINKED = "відкриється на всіх ваших пристроях"

try:
    with sync_playwright() as pw, tempfile.TemporaryDirectory() as one, tempfile.TemporaryDirectory() as two:
        errors = []
        raw = sample_pdf(60)
        raw += b"%" + b" " * (27 * 1024 * 1024) + b"\n" + raw[raw.rindex(b"startxref"):]
        source = Path(one) / "Алгебра 8.pdf"
        source.write_bytes(raw)

        # Without Google the book stays on the device, as before, and the window says how to have it everywhere.
        ctx, page = device(pw, one + "/profile", errors)
        dialog = start(page, signed=False)
        dialog.locator("input[type=file]").set_input_files(str(source))
        shown(page, "1")
        assert not files and not uploads
        # No room on the Drive: the book still opens here, and the press of a button sends it again.
        broken.append(1)
        dialog = start(page)
        cloud(page, "на Диску бракує місця")
        shown(page, "1")
        broken.clear()
        dialog.get_by_text("Ще раз").click()
        cloud(page, LINKED)
        assert len(books()) == 1 and books()[0]["raw"] == raw and books()[0]["name"] == "Алгебра 8.pdf"
        assert files[books()[0]["parents"][0]]["name"] == "MathBoard"
        # The place and the shift of numbers follow the book.
        turn(page, dialog, "5")
        dialog.locator("text=Номер не збігається?").click()
        dialog.locator("form:has-text('надруковано') input").fill("3")
        dialog.locator("text=Зберегти").first.click()
        turn(page, dialog, "40")
        shot(page, "computer")
        dialog.locator("[aria-label='Закрити']").click()
        until(page, lambda: books()[0]["appProperties"]["page"] == "42" and books()[0]["appProperties"]["shift"] == "2")
        # The same file chosen again is the same book.
        page.evaluate("mbTextbook.open()")
        shown(page, "40")
        cloud(page, LINKED)
        dialog.locator("input[type=file]").set_input_files(str(source))
        page.wait_for_timeout(1500)
        shown(page, "40")
        assert dialog.locator("select option").count() == 1 and len(uploads) == 2
        dialog.locator("[aria-label='Закрити']").click()
        print("PASS a book goes to the Drive once, with its place", flush=True)

        # The phone has never seen the book.
        ctx2, phone = device(pw, two, errors, phone=True)
        there = start(phone)
        there.get_by_text("Завантажити (27 МБ)").wait_for()
        shot(phone, "phone-before")
        assert there.evaluate("d=>d.scrollWidth<=d.clientWidth+1")
        there.get_by_text("Завантажити (27 МБ)").click()
        shown(phone, "40")
        cloud(phone, LINKED)
        shot(phone, "phone-after")
        assert there.evaluate("d=>d.scrollWidth<=d.clientWidth+1")
        turn(phone, there, "50")
        until(phone, lambda: books()[0]["appProperties"]["page"] == "52")
        # After a restart it opens from the device, also without Google.
        there = start(phone, signed=False)
        shown(phone, "50")
        print("PASS the phone opens the book at the same page", flush=True)

        page.evaluate("mbTextbook.open()")
        shown(page, "50")
        assert len(books()) == 1
        # Taken away on the computer, it goes to the trash of the Drive and leaves the phone too.
        dialog.locator("[aria-label='Прибрати цей підручник']").click()
        ask = page.locator("#mb-action-dialog")
        assert "з усіх ваших пристроїв" in ask.inner_text()
        ask.locator("button[type=submit]").click()
        dialog.locator(".mbtb-empty").wait_for()
        assert not books()
        there = start(phone)
        there.get_by_text("Вибрати файл").wait_for()
        phone.wait_for_function("!document.querySelector('#mb-textbook .mbtb-cloud').textContent")
        assert there.get_by_text("Вибрати файл").is_visible()

        # A file deleted on the Drive by hand does not take the book from the device and is not sent again by itself.
        there.locator("input[type=file]").set_input_files(dict(name="Геометрія.pdf", mimeType="application/pdf", buffer=sample_pdf(5)))
        cloud(phone, LINKED)
        books()[0]["trashed"] = True
        there = start(phone)
        cloud(phone, "Файл видалено з Google Диска")
        shown(phone, "1")
        assert not books()
        there.get_by_text("Зберегти знову").click()
        cloud(phone, LINKED)
        assert len(books()) == 1
        assert not errors, errors
        ctx.close()
        ctx2.close()
    print("PASS a book taken away leaves every device; a file deleted on the Drive does not")
finally:
    server.shutdown()
