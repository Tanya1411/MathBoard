"""Every file of the teacher goes to the MathBoard folder on the Drive, shared boards under the name of the pupil. Synthetic Drive, real Worker in memory."""
import json
import re
import subprocess
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse
from playwright.sync_api import sync_playwright
from room_api import request_json

ROOT = Path(__file__).resolve().parents[1]
API = "https://rooms.fixture.invalid"
FOLDER = "application/vnd.google-apps.folder"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def translate_path(self, path):
        return super().translate_path("/board.html" if path.split("?")[0] == "/board" else path)


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(ROOT / "public")))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}"
api = subprocess.Popen(["node", str(ROOT / "tests/room-browser-api.mjs")], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8")
files, sent, broken = {}, [], []
settle, settling = [], {}  # after a write Google goes on working on the file, and its version grows by itself


def add(name, parent="root", tag="", mime="application/json", raw="", **extra):
    fid = extra.pop("id", None) or f"file-{len(files)}"
    files[fid] = {"id": fid, "name": name, "mimeType": mime, "parents": [parent], "trashed": False, "ownedByMe": True, "shared": False, "version": "1",
                  "appProperties": {"mmcoMathBoard": tag} if tag else {}, "capabilities": {"canEdit": True, "canModifyContent": True, "canDownload": True}, "raw": raw, **extra}
    return files[fid]


def matches(f, q):
    if f["trashed"] or "'root' in parents" in q and f["parents"] != ["root"]:
        return False
    for field in ("mimeType", "name"):
        want = re.search(field + r" = '([^']*)'", q)
        if want and f[field] != want[1]:
            return False
    prop = re.search(r"key='(\w+)' and value='([^']*)'", q)
    return not prop or f["appProperties"].get(prop[1]) == prop[2]


def google(r):
    req, url = r.request, urlparse(r.request.url)
    cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*"}
    if req.method == "OPTIONS":
        return r.fulfill(status=204, headers=cors)
    args = {k: v[0] for k, v in parse_qs(url.query).items()}
    done = lambda data, status=200: r.fulfill(status=status, headers=cors, json=data)
    fid = unquote(url.path.split("/files/")[1]) if "/files/" in url.path else ""
    if broken:
        return done({"error": {"errors": [{"reason": "storageQuotaExceeded"}]}}, 403)
    if url.path.endswith("/about"):
        return done({"user": {"permissionId": "teacher"}})
    if fid == "generateIds":
        return done({"ids": [f"reserved-{len(files)}"]})
    if req.method == "GET" and not fid:
        return done({"files": [f for f in files.values() if matches(f, args["q"])]})
    if fid and fid not in files:
        return done({}, 404)
    if req.method == "GET":
        if args.get("alt"):
            return r.fulfill(status=200, headers=cors, body=files[fid]["raw"])
        done(files[fid])
        if settling.get(fid):
            settling[fid] -= 1
            files[fid]["version"] = str(int(files[fid]["version"]) + 1)
        return None
    meta, raw = {}, None
    if args.get("uploadType") == "multipart":
        parts = req.post_data_buffer.decode().split("\r\n\r\n")
        meta, raw = json.loads(parts[1].split("\r\n--")[0]), parts[2].split("\r\n--")[0]
    elif args.get("uploadType") == "media":
        raw = req.post_data_buffer.decode()
    else:
        meta = json.loads(req.post_data or "{}")
    if req.method == "POST":
        f = add(meta["name"], meta.get("parents", ["root"])[0], mime=meta["mimeType"], id=meta.get("id"))
    else:
        f = files[fid]
        f["version"] = str(int(f["version"]) + 1)
        if args.get("addParents"):
            assert args["removeParents"] == ",".join(f["parents"])
            f["parents"] = [args["addParents"]]
    f.update({k: meta[k] for k in ("name", "appProperties") if k in meta})
    if raw is not None:
        f["raw"] = raw
        if settle:
            settling[f["id"]] = settle[0]
    done(f)


def route(r):
    url = r.request.url
    if url.endswith("/rooms-config.js"):
        return r.fulfill(content_type="application/javascript", body="window.MB_ROOMS_CONFIG={endpoint:" + json.dumps(API) + "};")
    if url.startswith("https://www.googleapis.com/"):
        return google(r)
    if url.startswith(API + "/api/rooms"):
        headers = {"Access-Control-Allow-Origin": base, "Access-Control-Allow-Methods": "POST,OPTIONS", "Access-Control-Allow-Headers": "content-type", "Content-Type": "application/json"}
        if r.request.method == "OPTIONS":
            return r.fulfill(status=204, headers=headers, body="")
        data = request_json(r.request)
        if data["action"] == "google-drive-access":
            return r.fulfill(headers=headers, body=json.dumps({"accessToken": "fixture", "expiresIn": 3600, "scopes": []}))
        sent.append(json.dumps(data, ensure_ascii=False))
        api.stdin.write(json.dumps(data) + "\n")
        api.stdin.flush()
        result = json.loads(api.stdout.readline())
        return r.fulfill(status=result["status"], headers=headers, body=json.dumps(result["body"]))
    return r.continue_() if url.startswith(base) else r.abort()


READY = "document.documentElement.dataset.mbStartup==='ready'&&window.mb142&&window.mbStudents&&window.mbLasting"


def ready(page):
    page.wait_for_function(READY, timeout=20000)
    page.wait_for_timeout(800)


def line(page, y):
    page.evaluate("mb19.selectTool('line')")
    box = page.locator("#c").bounding_box()
    x = box["x"] + box["width"] * .3
    page.mouse.move(x, box["y"] + y)
    page.mouse.down()
    page.mouse.move(x + 90, box["y"] + y + 30, steps=5)
    page.mouse.up()


def until(page, check, seconds=20):
    for _ in range(seconds * 4):
        if check():
            return
        page.wait_for_timeout(250)
    raise AssertionError(json.dumps([{k: v for k, v in f.items() if k != "raw"} for f in files.values()], ensure_ascii=False, indent=1))


def inside(name):
    """Files with this name in the MathBoard folder."""
    folder = next((f["id"] for f in files.values() if f["mimeType"] == FOLDER and f["name"] == "MathBoard"), None)
    return [f for f in files.values() if f["name"] == name and f["parents"] == [folder]]


def press_save(page):
    page.locator("#mb18-board-btn").click()
    # What cannot be used here is not shown.
    page.locator("#mb661-google-save").click()
    page.wait_for_function("/збережено/i.test(document.getElementById('mb-drive-note')?.textContent)")
    return page.locator("#mb-drive-note")


def leave(page):
    page.locator("#mb311-sync-badge").click()
    page.locator("#mb310-rooms [data-personal]").click()
    page.wait_for_url(base + "/board.html")
    ready(page)


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        errors = []
        ctx = browser.new_context(viewport={"width": 1366, "height": 768}, service_workers="block", locale="uk-UA")
        ctx.set_default_timeout(15000)
        ctx.route("**/*", route)
        ctx.on("weberror", lambda e: errors.append(str(e.error)))
        ctx.add_init_script("if(location.origin!=='null')sessionStorage.setItem('mb-teacher-session-v1',JSON.stringify({endpoint:" + json.dumps(API) + ",teacherToken:'fixture',expires:Date.now()+3600000}))")
        # Older files at the top of the Drive, a file of the teacher and one the teacher has put elsewhere.
        add("Старий урок.json", tag="lesson-v1", raw="{}")
        add("MathBoard — роботи 2026", mime=FOLDER)
        add("Мій документ.json")
        add("Окремо.json", parent="own-folder", tag="lesson-v1")
        page = ctx.new_page()
        page.goto(base + "/board.html", wait_until="domcontentloaded")
        ready(page)
        line(page, 200)
        page.evaluate("mb97SaveBeforeReload();mb710Drive.kick(100)")
        until(page, lambda: inside("Дошка 1.json") and inside("Старий урок.json") and inside("MathBoard — роботи 2026"))
        assert [f["parents"] for f in files.values() if f["name"] in ("Мій документ.json", "Окремо.json")] == [["root"], ["own-folder"]]
        # A moved file is still the same board: the next change goes into it.
        line(page, 300)
        page.evaluate("mb97SaveBeforeReload();mb710Drive.ensure('default')")
        until(page, lambda: len(json.loads(inside("Дошка 1.json")[0]["raw"])["pages"][0]) == 2)
        # The button in the menu says what has happened, also when nothing has changed since the last save.
        note = press_save(page)
        folder = next(f["id"] for f in files.values() if f["mimeType"] == FOLDER and f["name"] == "MathBoard")
        assert "✓ Збережено на Google Диску: «Дошка 1.json»" in note.inner_text(), note.inner_text()
        assert note.locator("a").get_attribute("href") == "https://drive.google.com/drive/folders/" + folder
        broken.append(1)
        assert "Не збережено на Google Диск." in press_save(page).inner_text()
        broken.clear()
        note.get_by_text("Спробувати ще раз").click()
        page.wait_for_function("document.getElementById('mb-drive-note')?.textContent.startsWith('✓')")
        note.get_by_text("Закрити").click()
        print("PASS personal boards and older files are in the MathBoard folder", flush=True)

        # The first save of a new board and the next one succeed although Google is still working on the file.
        settle.append(3)
        page.locator("#mb709-board-tabs [aria-label='Нова дошка']").click()
        page.wait_for_timeout(500)
        for y in (200, 300):
            line(page, y)
            note = press_save(page)
            assert "✓ Збережено на Google Диску: «Дошка 2.json»" in note.inner_text(), note.inner_text()
        assert len(json.loads(inside("Дошка 2.json")[0]["raw"])["pages"][0]) == 2 and len(inside("Дошка 2.json")) == 1
        settle.clear()
        settling.clear()
        # A change made somewhere else is still never overwritten.
        other = inside("Дошка 2.json")[0]
        other["raw"] = json.dumps({**json.loads(other["raw"]), "note": "інший пристрій"}, ensure_ascii=False)
        other["version"] = str(int(other["version"]) + 1)
        foreign = other["raw"]
        line(page, 360)
        assert "Не збережено на Google Диск." in press_save(page).inner_text()
        assert other["raw"] == foreign and len(inside("Дошка 2.json")) == 1
        page.locator("#mb-drive-note").get_by_text("Закрити").click()
        print("PASS a save waits until Google has finished with the file and never overwrites a change of others", flush=True)

        page.evaluate("mbStudents.openBoard({name:'Марко'},{})")
        page.wait_for_url("**mbOnlineRoom=**")
        ready(page)
        page.locator("#mb310-rooms[data-quick-access] [data-dismiss]").click()
        line(page, 200)
        until(page, lambda: inside("Марко.json"), 40)
        page.wait_for_timeout(500)
        # The same button and the same state at the top as on a personal board; opening a lesson from the Drive is not offered here.
        line(page, 300)
        page.locator("#mb18-board-btn").click()
        assert page.locator("#mb661-google-save").is_visible() and not page.locator("#mb78-google-btn").is_visible()
        page.locator("#mb18-board-btn").click()
        broken.append(1)
        assert "Не збережено на Google Диск." in press_save(page).inner_text()
        page.wait_for_function("document.getElementById('mb721-save-indicator').dataset.state==='error'")
        broken.clear()
        note = press_save(page)
        page.wait_for_function("document.getElementById('mb-drive-note')?.textContent.startsWith('✓')")
        assert "«Марко.json»" in note.inner_text() and note.locator("a").get_attribute("href").endswith("/" + folder)
        assert len(json.loads(inside("Марко.json")[0]["raw"])["pages"][0]) == 2, "the button saves the last line at once"
        page.wait_for_function("document.getElementById('mb721-save-indicator').textContent.startsWith('✓ Збережено')")
        assert page.locator("#mb721-save-indicator").is_visible()
        note.get_by_text("Закрити").click()
        line(page, 360)
        page.wait_for_timeout(4000)
        leave(page)
        copy = inside("Марко.json")
        assert len(copy) == 1 and copy[0]["appProperties"]["mmcoMathBoard"] == "shared-board-v1"
        assert len(json.loads(copy[0]["raw"])["pages"][0]) == 3, "the last line did not reach the Drive"
        # Another device knows nothing of the file and still finds it.
        page.evaluate("for(const k of Object.keys(localStorage))if(k.startsWith('mathboard-drive-shared-v1:')||k.startsWith('mathboard-drive-folder-v1:'))localStorage.removeItem(k)")
        page.evaluate("mbStudents.openBoard(mbStudents.boardChoices()[0],{})")
        page.wait_for_url("**mbOnlineRoom=**")
        ready(page)
        page.wait_for_function("JSON.parse(mb311RoomBoard.read()).pages[0].length===3")
        line(page, 400)
        until(page, lambda: len(json.loads(inside("Марко.json")[0]["raw"])["pages"][0]) == 4, 40)
        assert len(inside("Марко.json")) == 1
        assert sum(f["mimeType"] == FOLDER and f["name"] == "MathBoard" for f in files.values()) == 1
        assert not [s for s in sent if "Марко" in s], "the name reached the server"
        assert not errors, errors
        browser.close()
    print("PASS a shared board has one file on the Drive under the name of the pupil")
finally:
    api.kill()
    server.shutdown()
