# Перевірка Cloudflare Worker Preview

У Cloudflare Workers Builds для Preview: Build command порожня, Preview command `npx wrangler preview`, Root directory `/`. Wrangler читає `wrangler.jsonc` і публікує `public/`.

Перевірити головну сторінку, дошку, графіки, геометрію, імпорт JSON, політику конфіденційності та кеш. Google OAuth на окремому тестовому домені може не працювати без дозволеного origin; не розширювати дозволи наосліп. Production `main` та конфігурацію домену не змінювати до успішної перевірки.
