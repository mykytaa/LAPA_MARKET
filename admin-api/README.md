# Mega Market — Admin + API (separate from Mini App)

Це окремий бандл **адмінки + API**, який НЕ додає нічого в UI звичайного магазину.
Твій Mini App може залишатися як є, а пізніше ми підключимо його до API.

## 1) Запуск API (замовлення, товари, категорії, банери, ролі, Telegram)
```bash
cd api
npm install
npm start
```
API стартує: http://localhost:8787

## 2) Запуск Admin Dashboard
```bash
cd admin
npm install
npm start
```
Admin стартує: http://localhost:4242

## 3) Вхід в адмінку
- Логін: admin
- Пароль: задаєш в `api/.env` (ADMIN_PASSWORD), за замовчуванням: admin123

## 4) Telegram
В `api/.env`:
- BOT_TOKEN=...
- CHAT_ID=...

## Дані
Все зберігається у `data/db.json` (файлова БД).
Це максимально просто для старту. Потім перенесемо на Postgres без зміни UI.

---
