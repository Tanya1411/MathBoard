# MathBoard v654 — особисті акаунти Google та Google Workspace

## Дві підтримувані моделі

- **Публічний MathBoard (рекомендовано):** Google Auth Platform → Audience → External. Один OAuth-клієнт типу Web application підтримує особисті Google Accounts та дозволені облікові записи Workspace. Користувач вибирає акаунт у стандартному вікні Google; MathBoard не визначає тип за адресою пошти. Під час Testing додайте дозволені тестові акаунти обох типів. Перед публічним запуском перевірте вимоги OAuth verification для обраних scopes.
- **Окремий шкільний або організаційний екземпляр:** Internal, лише якщо Cloud-проєкт належить відповідній Workspace-організації та застосунок призначений виключно для неї. Особисті акаунти тоді не підтримуються. Якщо потрібно і те, й інше, використовуйте External. Адміністратор Workspace може заборонити сторонній застосунок або окремі API; не обходьте ці обмеження.

Classroom з особистим акаунтом призначений для занять поза школою. Для роботи з учнями в школі використовуйте наданий школою Google Workspace for Education, з відповідною роллю та дозволами. Drive та Calendar також залежать від дозволів акаунта й організації.

## Підключення

Виконайте базові налаштування в GOOGLE_SETUP_v653.md. Для нового модуля додатково увімкніть Classroom API та Calendar API у Google Cloud, якщо вони потрібні. У Data Access додайте тільки scopes потрібних сервісів:

- Drive: `https://www.googleapis.com/auth/drive.file`
- Classroom: `https://www.googleapis.com/auth/classroom.courses.readonly` та `https://www.googleapis.com/auth/classroom.coursework.students`
- Calendar: `https://www.googleapis.com/auth/calendar.events.owned`

Для mathboard.pp.ua Authorized JavaScript origins: `https://mathboard.pp.ua`. Picker API key обмежити реферером `https://mathboard.pp.ua/*` та Google Picker API. Номер проєкту та клієнт мають відповідати проєкту Picker.

У власному `google-config.js` збережіть попередні ідентифікатори та додайте прапорці сервісів, які справді налаштовані:

```js
window.MMCO_GOOGLE_CONFIG = {
  clientId: 'YOUR_CLIENT_ID.apps.googleusercontent.com',
  apiKey: 'YOUR_RESTRICTED_BROWSER_API_KEY',
  projectNumber: 'YOUR_PROJECT_NUMBER',
  classroomEnabled: true,
  calendarEnabled: true
};
```

Без прапорців Classroom і Calendar не авторизуються; Drive працює незалежно. Не додавайте client secret, пароль, access/refresh token або ключ сервісного акаунта. GitHub і Delta не містять google-config.js та rooms-config.js. Deploy і Full містять резервні порожні конфігурації: перед розгортанням відновіть свої налаштування.

## Приймання (не виконано наживо)

Повторіть сценарії v653 у двох окремих сеансах: особистий Google Account і дозволений Workspace. Перевірте профіль Drive, збереження/читання тестового уроку, пошук та обрані, від'єднання, повторний вхід і відсутність змішування акаунтів. На дозволених тестових класах перевірте завантаження учительських класів і створення лише DRAFT, без приватного JSON, учнів чи оцінок. Для Calendar перевірте основний календар, події на наступні 30 днів, час і часовий пояс, створення приватної події без гостей. Перевірте відмову у доступі 403, завершення сеансу, скасування входу та закриття вікна. Якщо адміністратор блокує сервіс, збережіть локальні можливості і зверніться до нього. Не повторюйте непідтверджений запис до звірки в Google.

Обмеження: кабінет є інтерфейсом Drive, не окремою серверною ідентифікацією Google Sign-In. Незалежні OAuth-сеанси дозволяють вибирати різні акаунти для різних сервісів; перевіряйте вибраний акаунт. Classroom не публікує завдання та не додає учнівські копії, Calendar не редагує/видаляє події. Живі перевірки, погодження адміністратора та OAuth verification ще не виконані. Оператор має актуалізувати політику конфіденційності та реквізити перед публічним використанням.

Офіційна документація:
- https://developers.google.com/workspace/guides/configure-oauth-consent
- https://developers.google.com/identity/protocols/oauth2/production-readiness/overview
- https://support.google.com/edu/classroom/answer/10942472
- https://developers.google.com/workspace/classroom/reference/rest/v1/courses.courseWork/create
- https://developers.google.com/workspace/calendar/api/v3/reference/events/insert
