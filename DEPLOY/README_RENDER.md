# Лапа Маркет — деплой на Render (тестовый) — под ключ

Этот проект — монорепо из 3 частей:
- **API**: `admin-api/api` (Node/Express)
- **Админка**: `admin-api/admin` (Vite/React)
- **Mini App (магазин)**: `mini-app` (Vite/React)

## 0) Что нужно заранее
- GitHub аккаунт
- Render аккаунт
- (опционально) Telegram bot token

> Render деплоит из **Git репозитория**. ZIP нужно сначала залить в GitHub.

---

## 1) Залить проект в GitHub

### Windows (CMD) в папке проекта
```bat
git init
git add .
git commit -m "Lapa Market deploy"
git branch -M main
git remote add origin https://github.com/<YOUR_USER>/<YOUR_REPO>.git
git push -u origin main
```

---

## 2) Deploy API (Web Service)

Render → **New Web Service** → выбери свой репозиторий.

**Root Directory**: `admin-api/api`

**Build Command**:
```bash
npm install
```

**Start Command**:
```bash
npm run start
```

### Environment Variables (Render → Environment)
Добавь:
- `NODE_ENV=production`
- `DEV_MODE=false`
- `JWT_SECRET=<любой_длинный_секрет>`
- `ADMIN_PASSWORD=<пароль_админки>`

> `PORT` НЕ задавай вручную — Render сам передаст `PORT`.

### Важно про сохранение данных (db.json)
По умолчанию API пишет в `admin-api/data/db.json`.
На хостингах файловая система может быть временной.

**Рекомендуется**: добавить Persistent Disk.

Render → Service → **Disks** → Add Disk:
- **Mount Path**: `/var/data`
- **Size**: 1GB (хватит)

И добавить env:
- `DB_PATH=/var/data/db.json`

На первом запуске API автоматически создаст db.json (или скопирует дефолтный).

После деплоя API получишь URL вида:
- `https://<service>.onrender.com`

---

## 3) Deploy Mini App (Static Site)

Render → **New Static Site** → выбери тот же репозиторий.

**Root Directory**: `mini-app`

**Build Command**:
```bash
npm install && npm run build:prod
```

**Publish Directory**:
```bash
dist
```

**Environment Variables**:
- `VITE_API_URL=https://<API_URL_с_п.2>`

После деплоя получишь URL mini-app.

---

## 4) Deploy Admin (Static Site)

Render → **New Static Site** → выбери репозиторий.

**Root Directory**: `admin-api/admin`

**Build Command**:
```bash
npm install && npm run build
```

**Publish Directory**:
```bash
dist
```

**Environment Variables**:
- `VITE_API_URL=https://<API_URL_с_п.2>`

---

## 5) Telegram бот: кнопка снизу "Завітати до крамниці"

Мы добавили готового бота (Telegraf) в `admin-api/bot`.
Он даёт:
- **синюю кнопку снизу** в диалоге с ботом (Reply Keyboard)
- пример **inline-кнопки** под сообщениями (для рекламы)

### Вариант A (проще): Deploy бота как Background Worker
Render → **New Worker** (Background Workers)

**Root Directory**: `admin-api/bot`

**Build Command**:
```bash
npm install
```

**Start Command**:
```bash
node index.js
```

**Environment Variables**:
- `BOT_TOKEN=<токен_бота>`
- `SHOP_URL=https://<URL_mini-app_с_п.3>`
- `TG_BOT_USERNAME=<username_бота_без_@>`

### Вариант B: Запуск бота локально
```bash
cd admin-api/bot
npm install
BOT_TOKEN=... SHOP_URL=... node index.js
```

---

## 6) Проверка
1) Открываешь **mini-app URL** → магазин работает
2) Открываешь **admin URL** → в настройках указываешь API (если надо) и логинишься
3) В Telegram пишешь боту `/start` → появляется синяя кнопка **"Завітати до крамниці"**

---

## 7) Частые проблемы
- **CORS**: в API уже стоит permissive CORS.
- **Данные пропали после перезапуска**: добавь Disk и `DB_PATH`.
- **Mini App не открывается в Telegram**: нужен HTTPS URL.
