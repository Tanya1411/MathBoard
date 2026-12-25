"""Form hints are Ukrainian in any browser language and never block a corrected form."""
import threading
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
FIELDS = {
    "<input required>": "Заповніть це поле.",
    "<textarea required></textarea>": "Заповніть це поле.",
    "<select required><option value=''></option></select>": "Оберіть один із варіантів.",
    "<input type=checkbox required>": "Поставте тут позначку.",
    "<input type=file required>": "Оберіть файл.",
    "<input type=date required>": "Вкажіть дату.",
    "<input type=time required>": "Вкажіть час.",
    "<input type=number required>": "Введіть число.",
    "<input type=number min=5 value=2>": "Значення має бути не менше ніж 5.",
    "<input type=number max=5 value=9>": "Значення має бути не більше ніж 5.",
    "<input type=number min=0 value=1.5>": "Введіть ціле число.",
    "<input type=number min=0 step=5 value=7>": "Введіть значення з кроком 5.",
    "<input type=email value=a>": "Введіть адресу електронної пошти, наприклад name@example.com.",
    "<input type=url value=a>": "Введіть посилання, наприклад https://example.com.",
    "<input pattern=[0-9]+ value=a>": "Перевірте формат.",
}

try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for locale in ("ru-RU", "en-US"):
            ctx = browser.new_context(service_workers="block", locale=locale, viewport={"width": 1366, "height": 768})
            ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith(base + "/") else r.abort())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/board.html", wait_until="domcontentloaded")
            page.wait_for_function("typeof window.mb19?.selectTool==='function' && !!window.mbStudents")
            page.click("#mb-students-open")
            name = page.get_by_label("Ім’я учня")
            add = page.get_by_role("button", name="Додати", exact=True)
            add.click()
            assert name.evaluate("n=>n.validationMessage") == "Заповніть це поле."
            name.hover()
            assert name.get_attribute("title") == ""
            # The corrected form is accepted at once.
            name.fill("Андрій")
            add.click()
            assert page.locator(".st-person").count() == 1
            found = page.evaluate("""fields=>fields.map(html=>{
              const form=document.createElement('form');form.innerHTML=html;document.body.append(form);
              const field=form.elements[0];form.reportValidity();const text=field.validationMessage;form.remove();return text})""", list(FIELDS))
            assert found == list(FIELDS.values()), found
            # A silent check leaves nothing behind, and a tool's own message is kept.
            assert page.evaluate("""()=>{const n=document.createElement('input');n.required=true;const empty=n.checkValidity();n.value='1';
              const filled=n.checkValidity();n.setCustomValidity('Своє');n.reportValidity();return [empty,filled,n.validationMessage]}""") == [False, True, "Своє"]
            assert not errors, errors
            ctx.close()
        browser.close()
    print("PASS: Ukrainian form hints with Russian and English browsers")
finally:
    server.shutdown()
