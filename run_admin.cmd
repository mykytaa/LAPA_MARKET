@echo off
chcp 65001 >nul
cd /d "%~dp0admin-api\admin"
echo [ADMIN] Starting on http://localhost:4242
npm start
