@echo off
setlocal EnableExtensions
cd /d "%~dp0"

set "NPM_CONFIG_FUND=false"
set "NPM_CONFIG_AUDIT=false"

if not exist "logs" mkdir "logs" >nul 2>nul
set "LOG=%cd%/logs/start_debug.log"

echo =================================> "%LOG%"
echo START - %DATE% %TIME%>> "%LOG%"
echo ROOT: %cd%>> "%LOG%"
echo =================================>> "%LOG%"

taskkill /F /IM node.exe >nul 2>nul

echo [1/4] Install ROOT deps...>> "%LOG%"
call npm install --no-audit --no-fund >> "%LOG%" 2>&1
if errorlevel 1 goto FAIL

echo [2/4] Install API deps...>> "%LOG%"
pushd "admin-api/api" >nul
call npm install --no-audit --no-fund >> "%LOG%" 2>&1
if errorlevel 1 (popd >nul & goto FAIL)
popd >nul

echo [3/4] Install ADMIN deps...>> "%LOG%"
pushd "admin-api/admin" >nul
call npm install --no-audit --no-fund >> "%LOG%" 2>&1
if errorlevel 1 (popd >nul & goto FAIL)
popd >nul

echo [4/4] Install SHOP deps...>> "%LOG%"
pushd "mini-app" >nul
call npm install --no-audit --no-fund >> "%LOG%" 2>&1
if errorlevel 1 (popd >nul & goto FAIL)
popd >nul

REM Auto-import from Collar XML if placeholders detected
set "DB=admin-api/data/db.json"
set "NEED_IMPORT=0"
if not exist "%DB%" set "NEED_IMPORT=1"
if exist "%DB%" (
  findstr /c:"/img/zoo/" "%DB%" >nul && set "NEED_IMPORT=1"
  findstr /c:"unsplash.com" "%DB%" >nul && set "NEED_IMPORT=1"
)
if "%NEED_IMPORT%"=="1" (
  echo Importing products from COLLAR XML...>> "%LOG%"
  call "%~dp0IMPORT_FROM_XML.cmd" >> "%LOG%" 2>&1
)

start "ZOO API 8787" cmd /k "cd /d "%cd%/admin-api/api" && npm start"
start "ZOO ADMIN 4242" cmd /k "cd /d "%cd%/admin-api/admin" && npm run start"
start "ZOO SHOP 1234" cmd /k "cd /d "%cd%/mini-app" && npm start"

echo DONE. Open:
echo   SHOP : http://localhost:1234
echo   ADMIN: http://localhost:4242
echo   API  : http://localhost:8787
exit /b 0

:FAIL
echo FAILED. See log:
echo   %cd%/logs/start_debug.log
exit /b 1
