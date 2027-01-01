"""Homework from the teacher's board to the pupil and the parents, against the real Worker code in memory."""
import json
import os
import subprocess
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
from room_api import request_json

ROOT = Path(__file__).resolve().parents[1]
API = "https://rooms.fixture.invalid"
SHOTS = os.environ.get("MB_SHOTS")


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(ROOT / "public")))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}"
api = subprocess.Popen(["node", str(ROOT / "tests/room-browser-api.mjs")], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8")


def exchange(data):
    api.stdin.write(json.dumps(data) + "\n")
    api.stdin.flush()
    return json.loads(api.stdout.readline())


def route(r):
    url = r.request.url
    if url.endswith("/rooms-config.js"):
        return r.fulfill(content_type="application/javascript", body="window.MB_ROOMS_CONFIG={endpoint:" + json.dumps(API) + "};")
    if url.startswith(API + "/api/rooms"):
        headers = {"Access-Control-Allow-Origin": base, "Access-Control-Allow-Methods": "POST,OPTIONS", "Access-Control-Allow-Headers": "content-type", "Content-Type": "application/json"}
        if r.request.method == "OPTIONS":
            return r.fulfill(status=204, headers=headers, body="")
        result = exchange(request_json(r.request))
        return r.fulfill(status=result["status"], headers=headers, body=json.dumps(result["body"]))
    return r.continue_() if url.startswith(base) else r.abort()


def shot(page, name):
    if SHOTS:
        page.wait_for_timeout(150)
        page.screenshot(path=f"{SHOTS}/{name}.png")


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        errors = []

        def context(width, height):
            ctx = browser.new_context(viewport={"width": width, "height": height}, has_touch=width < 500, is_mobile=width < 500, service_workers="block")
            ctx.set_default_timeout(8000)
            ctx.route("**/*", route)
            ctx.on("weberror", lambda e: errors.append(str(e.error)))
            return ctx

        teacher = context(1366, 850)
        teacher.add_init_script("if(location.origin!=='null')sessionStorage.setItem('mb-teacher-session-v1',JSON.stringify({endpoint:" + json.dumps(API) + ",teacherToken:'fixture',expires:Date.now()+3600000}))")
        board = teacher.new_page()
        board.goto(base + "/board.html", wait_until="domcontentloaded")
        board.wait_for_function("document.documentElement.dataset.mbStartup==='ready'&&window.mb142&&window.mbHomework", timeout=20000)
        board.wait_for_timeout(1000)
        board.click("#mb-topic-tasks-btn")
        board.click('#mb-topic-tasks [data-grade="8"]')
        board.select_option("#mb-topic-tasks [data-topic]", label="Теорема Піфагора")
        for i in range(3):
            board.locator('.mbtt-card [aria-label="Додому"]').nth(i).click()
        board.click(".mbtt-basket button")
        home = board.locator("#mb-homework")
        home.get_by_text("Отримати посилання").wait_for()
        shot(board, "create")
        home.get_by_text("Отримати посилання").click()
        link = home.locator(".mbh-link input")
        link.wait_for()
        url = link.input_value()
        assert board.locator(".mbtt-basket").is_hidden()
        shot(board, "link")

        phone = context(390, 844)
        pupil = phone.new_page()
        pupil.goto(url)
        pupil.fill("form input", "Оля К.")
        pupil.click("text=Почати")
        cards = pupil.locator("main > .card")
        fields = pupil.locator(".answer input")
        fields.first.wait_for()
        assert fields.count() == 3 and pupil.locator("svg").count() >= 2
        assert pupil.evaluate("document.documentElement.scrollWidth<=innerWidth")
        shot(pupil, "pupil")
        work = url.split("#")[1]
        answers = [t["answer"] for t in exchange({"action": "homework-report", "teacherToken": "fixture", "id": work})["body"]["tasks"]]
        assert not any(json.dumps(a, ensure_ascii=False) in pupil.content() for a in answers)
        # The sign buttons type into the field in use; a reload keeps what was typed.
        fields.nth(0).fill("7")
        pupil.locator(".keys:visible button", has_text="√").click()
        assert fields.nth(0).input_value() == "7√"
        fields.nth(0).fill(answers[0])
        fields.nth(1).fill("999999")
        pupil.reload()
        fields.first.wait_for()
        assert [fields.nth(i).input_value() for i in range(3)] == [answers[0], "999999", ""]
        pupil.click(".bottom button")
        assert "Задача 3" in pupil.locator(".bottom").inner_text()
        pupil.click(".bottom button")
        pupil.locator(".prize").wait_for()
        assert "1 з 3" in pupil.locator(".prize").inner_text()
        assert [pupil.locator(".answer").nth(i).locator("xpath=..").get_attribute("data-mark") for i in range(3)] == ["ok", "bad", ""]
        shot(pupil, "handed")
        pupil.click("text=Потренуватися на схожих")
        assert pupil.locator(".answer .main").count() == 2
        shot(pupil, "practice")
        pupil.click("text=Повернутися до роботи")
        fields.nth(1).fill(answers[1])
        fields.nth(2).fill(answers[2])
        pupil.click(".bottom button")
        pupil.wait_for_function("document.querySelector('.prize h2')?.textContent==='Правильно 3 з 3'")
        shot(pupil, "sticker")

        home.get_by_text("Усі роботи").click()
        home.locator(".mbh-open").click()
        home.locator("tbody button").click()
        assert "3 з 3" in home.locator("tbody").inner_text()
        home.get_by_text("Не зараховувати").first.click()
        home.locator(".mbh-answer.bad").wait_for()
        assert "2 з 3" in home.locator("tbody").inner_text()
        shot(board, "report")
        home.locator("[data-back]").click()
        home.get_by_text("Учні", exact=True).click()
        home.locator("summary").click()
        home.get_by_text("Посилання для батьків").click()
        parents = home.locator("details .mbh-link input")
        parents.wait_for()
        shot(board, "pupils")
        family = phone.new_page()
        family.goto(parents.input_value())
        family.locator(".topics").wait_for()
        text = family.locator("main").inner_text()
        assert "Оля К." in text and "Теорема Піфагора" in text and "2 з 3" in text, text
        shot(family, "parents")
        family.goto(base + "/homework.html#broken")
        family.get_by_text("Посилання неповне").wait_for()

        # Warm-up: one button puts tasks from the weak topic of the only pupil on the page.
        home.locator("[data-close]").click()
        on_board = "mbTaskBoard.view().tasks.length"
        assert board.evaluate(on_board) == 0
        board.click(".mbtt-warm")
        board.wait_for_function(on_board + "===3")
        said = board.locator(".mbtt-status").inner_text()
        assert "Оля К." in said and "Теорема Піфагора (2 з 3)" in said, said
        seen = board.evaluate("mbTaskBoard.view().tasks.map(t=>[t.ref,t.y])")
        assert all(ref.startswith("8|Теорема Піфагора|") for ref, _ in seen) and 0 < seen[0][1] < 300, seen
        shot(board, "warmup")
        # With two pupils the teacher chooses; a permanent board remembers the choice.
        made = exchange({"action": "homework-create", "teacherToken": "fixture", "title": "Вієта", "tasks": [{"text": "x² = 4", "answer": "2", "topic": "Теорема Вієта", "ref": "8|Теорема Вієта|0"}]})["body"]
        join = exchange({"action": "homework-join", "id": made["id"], "name": "Іван"})["body"]
        assert exchange({"action": "homework-submit", "id": made["id"], "pupil": join["pupil"], "token": join["token"], "answers": ["5"]})["status"] == 200
        board.click(".mbtt-warm")
        home.get_by_role("button", name="Іван").wait_for()
        shot(board, "warmup-choice")
        board.evaluate("window.mbLasting={...mbLasting,name:()=>'Ваня, 8 клас'}")
        home.locator("[data-close]").click()
        board.click(".mbtt-warm")
        home.get_by_role("button", name="Іван").click()
        board.wait_for_function(on_board + "===6")
        assert not home.is_visible()
        board.click(".mbtt-warm")
        board.wait_for_function(on_board + "===9")
        assert "Іван: Теорема Вієта (0 з 1)" in board.locator(".mbtt-status").inner_text()

        # Exercises on the pupil's own permanent board join the homework; on the board of a group the teacher chooses a pupil.
        board.evaluate("""()=>{const wrong=k=>({kind:'find-error',errorTask:k,errorPicks:[mbFindError.find(k).bad===1?2:1]}),raw=JSON.stringify({pages:[[wrong('fraction-add')],[wrong('fraction-cancel'),{kind:'find-error',errorTask:'power-minus',errorPicks:[]}]]});
          window.realLasting=mbLasting;window.realPupils=mbStudents.pupils;window.mbLasting={...mbLasting,sid:()=>'s9',read:async()=>({raw})}}""")
        board.click(".mbtt-warm")
        board.wait_for_function(on_board + "===13")
        said = board.locator(".mbtt-status").inner_text()
        assert "Іван: Раціональні дроби (0 з 2), Теорема Вієта (0 з 1). Враховано вправи з дошки." in said, said
        board.evaluate("mbStudents.pupils=()=>[{id:'s9',name:'Ваня, 8 клас',board:true,group:true}]")
        board.click(".mbtt-warm")
        home.get_by_role("button", name="Іван").click()
        board.wait_for_function(on_board + "===16")
        assert "дроби" not in board.locator(".mbtt-status").inner_text()
        # From another board: the pupil is found by name, and only a pupil who has a board.
        board.evaluate("mbStudents.pupils=()=>[{id:'s7',name:'Іван',board:true,group:false}];mbLasting={...mbLasting,sid:()=>'',name:()=>''}")
        board.evaluate("mbHomework.warmup('іван')")
        board.wait_for_function(on_board + "===20")
        board.evaluate("mbStudents.pupils=()=>[{id:'s7',name:'Іван',board:false,group:false}]")
        board.evaluate("mbHomework.warmup('іван')")
        board.wait_for_function(on_board + "===23")
        # Nobody's homework belongs to this board: its exercises are enough, and the choice is remembered.
        board.evaluate("mbStudents.pupils=()=>[];mbLasting={...mbLasting,sid:()=>'s9',name:()=>'Новий'}")
        board.click(".mbtt-warm")
        home.get_by_role("button", name="Лише вправи з цієї дошки").click()
        board.wait_for_function(on_board + "===26")
        board.click(".mbtt-warm")
        board.wait_for_function(on_board + "===29")
        assert "Новий: Раціональні дроби (0 з 2)" in board.locator(".mbtt-status").inner_text()
        board.evaluate("mbStudents.pupils=realPupils;mbLasting={...realLasting,name:()=>'Ваня, 8 клас'}")

        # Own tasks: a topic in the form, or for all of them when the homework is made.
        board.click('#mb-topic-tasks [data-tab="own"]')
        for words, topic in (("Моя перша", "Площі фігур"), ("Моя друга", ""), ("Моя третя", "")):
            board.fill(".mbtt-own textarea", words)
            board.fill(".mbtt-own input", "1")
            board.select_option(".mbtt-own select", topic)
            board.click(".mbtt-own [type=submit]")
        for i in range(3):
            board.locator('.mbtt-card [aria-label="Додому"]').nth(i).click()
        board.click(".mbtt-basket button")
        picks = home.locator("ol select")
        picks.first.wait_for()
        assert picks.count() == 2
        picks.nth(0).select_option("Квадратні корені")
        assert picks.nth(1).input_value() == "Квадратні корені"
        shot(board, "own-topics")
        home.get_by_text("Отримати посилання").click()
        link.wait_for()
        own = exchange({"action": "homework-report", "teacherToken": "fixture", "id": link.input_value().split("#")[1]})["body"]["tasks"]
        assert sorted(t["topic"] for t in own) == ["Квадратні корені", "Квадратні корені", "Площі фігур"]
        # The teacher's own result of other homework.
        home.get_by_text("Усі роботи").click()
        home.get_by_text("Учні", exact=True).click()
        home.get_by_text("Оцінити домашнє").click()
        home.locator("input[list]").fill("Іван")
        home.get_by_text("Зберегти", exact=True).click()
        assert "Оберіть тему" in home.locator(".mbh-note").inner_text()
        home.locator(".mbh-grade select").select_option("Лінійна функція")
        home.get_by_label("Правильно").fill("1")
        home.get_by_label("Усього задач").fill("4")
        shot(board, "grade")
        home.get_by_text("Зберегти", exact=True).click()
        home.locator("details", has_text="Лінійна функція").wait_for(state="attached")
        home.locator("[data-close]").click()
        before = board.evaluate(on_board)
        board.click('#mb-topic-tasks [data-tab="class"]')
        board.click(".mbtt-warm")
        board.wait_for_function(on_board + "===" + str(before + 4))
        assert "Лінійна функція (1 з 4)" in board.locator(".mbtt-status").inner_text()

        # Photos of the notebook: the pupil adds them, the teacher opens them in the report.
        made = exchange({"action": "homework-create", "teacherToken": "fixture", "title": "Формули скороченого множення", "tasks": [{"text": "Розкрийте дужки: (x + 3)²", "answer": "x^2+6x+9", "topic": "Формули"}, {"text": "Розкладіть на множники: a² − 25", "answer": "(a-5)(a+5)", "topic": "Формули"}]})["body"]
        sheet = context(900, 1200).new_page()
        sheet.set_content("""<body style="margin:0;height:100vh;background:#fbfaf3 repeating-linear-gradient(#0000 0 38px,#b9cde8 38px 40px);font:italic 40px/80px cursive;color:#1b3f94;padding:40px;box-sizing:border-box">1) (x + 3)² =<br>= x² + 2·x·3 + 3² =<br>= x² + 6x + 9<br><br>2) a² − 25 = a² − 5² =<br>= (a − 5)(a + 5)</body>""")
        photo = {"name": "zoshyt.png", "mimeType": "image/png", "buffer": sheet.screenshot()}
        sheet.close()
        notebook = phone.new_page()
        notebook.goto(base + "/homework.html#" + made["id"])
        notebook.fill("form input", "Марко")
        notebook.click("text=Почати")
        notebook.fill(".answer input >> nth=0", "x^2+6x+9")
        chooser = notebook.locator("input[type=file]")
        chooser.set_input_files({"name": "broken.jpg", "mimeType": "image/jpeg", "buffer": b"not a photo"})
        notebook.get_by_text("Не вдалося відкрити «broken.jpg»").wait_for()
        assert notebook.locator(".mbn-photos figure").count() == 0
        # Without a connection the photo waits on the page and is sent again.
        phone.route("**/api/rooms/photo/*", lambda r: r.abort())
        chooser.set_input_files(photo)
        again = notebook.get_by_text("Надіслати ще раз")
        again.wait_for()
        notebook.click(".bottom button")
        notebook.click(".bottom button")
        notebook.get_by_text("Не всі фото надіслано").wait_for()
        phone.unroute("**/api/rooms/photo/*")
        again.click()
        notebook.get_by_text("Фото додано. Учитель побачить").wait_for()
        chooser.set_input_files([photo, photo])
        notebook.wait_for_function("document.querySelectorAll('.mbn-photos figure:not(.busy)').length===3")
        notebook.locator(".mbn-photos .drop").last.click()
        notebook.wait_for_function("document.querySelectorAll('.mbn-photos figure').length===2")
        notebook.reload()
        notebook.wait_for_function("[...document.querySelectorAll('.mbn-photos img')].filter(i=>i.naturalWidth===900).length===2")
        assert notebook.evaluate("document.documentElement.scrollWidth<=innerWidth")
        notebook.locator(".mbn-photos").scroll_into_view_if_needed()
        shot(notebook, "photo-pupil")
        notebook.click(".bottom button")
        notebook.click(".bottom button")
        notebook.get_by_text("Учитель перевірить за фото").wait_for()
        board.click('#mb-topic-tasks [data-tab="own"]')
        board.evaluate("mbHomework.open()")
        home.locator(".mbh-open", has_text="Формули скороченого множення").click()
        home.get_by_role("button", name="Марко").click()
        board.wait_for_function("[...document.querySelectorAll('.mbh-photos img')].filter(i=>i.naturalWidth===900).length===2")
        shot(board, "photo-report")
        home.locator(".mbh-photos button").first.click()
        large = board.locator(".mbn-viewer .mbn-large img")
        large.wait_for()
        assert "Марко · фото 1 з 2" in board.locator(".mbn-viewer").inner_text()
        shot(board, "photo-large")
        board.get_by_role("button", name="Повернути", exact=True).click()
        board.wait_for_function("document.querySelector('.mbn-viewer .mbn-large img').naturalWidth===1200")
        board.keyboard.press("ArrowRight")
        board.wait_for_function("document.querySelector('.mbn-viewer header span').textContent==='Марко · фото 2 з 2'")
        board.keyboard.press("Escape")
        board.locator(".mbn-viewer").wait_for(state="detached")
        assert home.is_visible()
        # A task solved only on paper is judged by the teacher.
        home.locator(".mbh-answer.wait").get_by_text("Зарахувати", exact=True).click()
        board.wait_for_function("document.querySelector('#mb-homework tbody').textContent.includes('2 з 2')")
        home.locator("[data-close]").click()

        # Without a teacher session the board asks to sign in instead of losing the tasks.
        guest = context(320, 640)
        phone_board = guest.new_page()
        phone_board.goto(base + "/board.html", wait_until="domcontentloaded")
        phone_board.wait_for_function("document.documentElement.dataset.mbStartup==='ready'&&window.mb142&&window.mbHomework", timeout=20000)
        phone_board.wait_for_timeout(1000)
        phone_board.click("#mb1708-toolbar [data-menu]")
        phone_board.click("#mb-topic-tasks-btn")
        phone_board.click("[data-homework]")
        phone_board.locator("#mb-homework .main", has_text="Увійти через Google").wait_for()
        phone_board.locator("#mb-homework [data-close]").click()
        phone_board.click(".mbtt-warm")
        phone_board.locator("#mb-homework .main", has_text="Увійти через Google").wait_for()
        shot(phone_board, "guest")
        phone_board.locator("#mb-homework .main").click()
        phone_board.locator("#mb310-rooms[open]").wait_for()
        assert not errors, errors
        browser.close()
        print("PASS: homework link, pupil page, check, practice, report, manual mark, photos of a notebook, parents' page and sign-in")
finally:
    api.stdin.close()
    server.shutdown()
