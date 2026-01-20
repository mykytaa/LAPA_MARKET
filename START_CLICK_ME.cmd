@echo off
setlocal EnableExtensions
cd /d "%~dp0"

echo =================================
echo ZOO START (Windows)
echo ROOT: %cd%
echo Ports: SHOP 1234 ^| ADMIN 4242 ^| API 8787
echo =================================
echo.

call "%~dp0start_win.bat"

echo.
echo If you see errors, check:
echo   %cd%\logs\start_debug.log
echo.
pause
