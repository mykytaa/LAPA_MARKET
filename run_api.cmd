@echo off
chcp 65001 >nul
cd /d "%~dp0admin-api\api"
echo [API] Starting on http://localhost:8787
set "PORT=8787"
npm start
