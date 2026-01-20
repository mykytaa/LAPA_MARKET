@echo off
chcp 65001 >nul
cd /d "%~dp0mini-app"
echo [SHOP] Starting on http://localhost:1234
set PORT=1234
npm run start:prod
