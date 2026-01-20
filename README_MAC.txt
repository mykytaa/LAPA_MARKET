MACOS QUICK START

0) Рекомендація по шляху:
   Розпаковуй у папку БЕЗ дужок і спецсимволів, напр. ~/Downloads/ZOO
   (інколи Parcel/Vite пишуть дивні логи, якщо є "(1)" у назві)

1) Node.js 20 (рекомендовано)
   Якщо є nvm:
     nvm install 20
     nvm use 20
   Перевірка:
     node -v

2) Зняти quarantine (якщо macOS блокує запуск):
   В Terminal у папці проєкту:
     xattr -dr com.apple.quarantine .

3) Запуск через start_mac.command:
   У Terminal:
     cd /path/to/ZOO
     chmod +x start_mac.command
     ./start_mac.command

4) Якщо автоматичне відкриття Terminal вкладок не спрацювало — ручний запуск (3 вікна Terminal):
   API:
     cd admin-api/api
     PORT=8787 npm start

   ADMIN:
     cd admin-api/admin
     npm start

   SHOP:
     cd mini-app
     npm start

Порти:
- SHOP : http://localhost:1234
- ADMIN: http://localhost:4242
- API  : http://localhost:8787
