MMCo MathBoard v78 — публікація та Google Drive (бета)

1. Збережіть наявні уроки у JSON. Розпакуйте ZIP, у корені має бути index.html.
2. Відкрийте https://app.netlify.com/drop та завантажте папку. Власник акаунта хостингу повинен відповідати його вимогам. Збережіть постійну HTTPS-адресу, наприклад https://mathboard-example.netlify.app (лише приклад).
3. Google Cloud Console: https://console.cloud.google.com/ . Створіть проєкт MathBoard. Увімкніть Google Drive API та Google Picker API. У Google Auth Platform налаштуйте Branding, Audience (External для різних акаунтів, Internal лише для відповідної організації), Data Access: https://www.googleapis.com/auth/drive.file . Для режиму Testing додайте дозволених тестових користувачів згідно з правилами організації. Не обходьте обмеження шкільних облікових записів.
4. Clients → Create client → Web application. Authorized JavaScript origins: точна HTTPS-адреса без /board.html або кінцевого шляху. Для token model не потрібен redirect URI. Скопіюйте Client ID, а НЕ Client Secret. Для Picker: створіть browser API key, обмежте HTTP referrers адресою вашого сайту (https://ВАША-АДРЕСА/*) та API restrictions для Google Picker API. Знайдіть числовий Project number у налаштуваннях проєкту. Client ID, ключ Picker та номер мають належати одному проєкту.
5. Відредагуйте google-config.js: clientId, apiKey, projectNumber. Це публічні клієнтські ідентифікатори; не додавайте паролів, секретів, приватних ключів або токенів. Без API key та номера доступне лише збереження й відкриття копій, створених застосунком. Завантажте ОНОВЛЕНУ папку до того самого сайту (не створюйте інший домен). Якщо PWA має старий кеш, активуйте оновлення після резервного збереження уроків; при зміні конфігурації підвищте версію CACHE у sw.js для наступної публікації.
6. Дошка → меню MMCo → Google Drive. Підключіть Google Drive, створіть копію тестового уроку, відкрийте її через Мої копії. Перевірте Picker з тестовими Docs, Sheets, Slides. Документи Google експортуються в Office і проходять наявний імпорт; Google обмежує розмір такого експорту (10 МБ). Інші підтримувані файли до 25 МБ. PDF через локальний конвертер. JSON копії уроку можуть містити відповіді та нотатки; не надавайте учням загальний доступ до таких файлів.
7. Перед публічним запуском налаштуйте політику конфіденційності, контакти власника, домени й вимоги Google OAuth verification / production. Перевірте на реальних акаунтах, у тому числі в дозволеному шкільному середовищі. Немає серверної авторизації, профілів учителів, Google Classroom API, автоматичної синхронізації чи співредагування.
8. Google Drive потребує інтернету. Основне полотно працює незалежно від Google. Реальний OAuth і Picker потребують вашого зареєстрованого домену та ідентифікаторів; без них інтеграція вимкнена.

Офіційні інструкції:
https://docs.netlify.com/start/quickstarts/netlify-drop-quickstart/
https://developers.google.com/workspace/drive/api/quickstart/js
https://developers.google.com/workspace/drive/picker/guides/web-picker
https://developers.google.com/workspace/drive/api/guides/api-specific-auth
