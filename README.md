# MathBoard · MMCo

Математична дошка v661 — окреме меню сервісів Google у верхній панелі.

## Структура

- `public/` — єдиний каталог публікації Cloudflare Pages, без зміни URL сайту.
- `tests/` — регресійні сценарії та програма запуску.
- `docs/` — [актуальна інструкція Google](docs/GOOGLE_SETUP_v660.md), [приймання](docs/ACCEPTANCE_v652.md), [опис v661](docs/README_v661.txt), [опис v660](docs/README_v660.txt).
- `reports/` — історичний звіт v660 та статичний аудит.
- `room-worker/` — окремий Cloudflare Worker, не публікувати як статичний сайт.

## Локальний запуск

```sh
python -m http.server 8000 --directory public
python tests/run_audit.py
```

Тести потребують Python 3 та Node.js. Запуск відтворює стару структуру у тимчасовому каталозі й не змінює сайт. Додаткові історичні браузерні тести: `python tests/run_audit.py --browser` (Playwright та браузер). Smoke test окремого тестового розгортання: `python tests/browser_acceptance_v636.py https://YOUR-TEST-SITE/ --version 661`. Історичний smoke test не підтверджує роботу Google.

## Публікація

Перед злиттям перевірити Cloudflare preview з каталогом виходу `public`, без команди збірки; production налаштувати узгоджено зі злиттям. Не публікувати корінь репозиторію. Зберегти `public/google-config.js` та `public/rooms-config.js`. Не додавати Client Secret, токени, паролі або секрети Worker до Git. Google OAuth origin і referrer не змінюються, якщо домен залишився тим самим. Резервна гілка: `backup-v660-before-cleanup`. Попередні документи й звіти доступні там.

Збірка не додає PDF-імпорт і не змінює код математичної дошки. Перевірити браузер і Google на дозволених тестових акаунтах.
