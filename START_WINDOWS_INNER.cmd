@echo off
chcp 65001 >nul
setlocal EnableExtensions EnableDelayedExpansion

cd /d "%~dp0"
set "ROOT=%CD%"
set "LOGDIR=%ROOT%\logs"
if not exist "%LOGDIR%" mkdir "%LOGDIR%"

echo =================================
echo PROJECT ROOT:
echo %ROOT%
echo =================================
echo.

echo [1/4] Kill old node processes (avoid EADDRINUSE)...
taskkill /F /IM node.exe >nul 2>&1
echo OK.
echo.

REM Stable npm settings (process-local)
set "NPM_CONFIG_FUND=false"
set "NPM_CONFIG_AUDIT=false"
set "NPM_CONFIG_PROGRESS=false"
set "NPM_CONFIG_LOGLEVEL=warn"
set "NPM_CONFIG_FETCH_RETRIES=5"
set "NPM_CONFIG_FETCH_RETRY_FACTOR=2"
set "NPM_CONFIG_FETCH_RETRY_MINTIMEOUT=10000"
set "NPM_CONFIG_FETCH_RETRY_MAXTIMEOUT=60000"
set "NPM_CONFIG_REGISTRY=https://registry.npmjs.org/"

echo [2/4] Install ADMIN deps...
call :npm_install "%ROOT%\admin-api\admin" "ADMIN" "%LOGDIR%\install_admin.log"
if errorlevel 1 exit /b 1

echo [3/4] Install API deps...
call :npm_install "%ROOT%\admin-api\api" "API" "%LOGDIR%\install_api.log"
if errorlevel 1 exit /b 1

echo [4/4] Install SHOP deps...
call :npm_install "%ROOT%\mini-app" "SHOP" "%LOGDIR%\install_shop.log"
if errorlevel 1 exit /b 1

echo.
echo -------------------------------------------------
echo All dependencies installed OK.
echo Logs: %LOGDIR%
echo -------------------------------------------------
echo.
exit /b 0

:npm_install
set "DIR=%~1"
set "NAME=%~2"
set "OUT=%~3"

if not exist "%DIR%\package.json" (
  echo ERROR: %NAME% package.json not found: %DIR%
  exit /b 1
)

> "%OUT%" echo =================================
>> "%OUT%" echo %NAME% install - %DATE% %TIME%
>> "%OUT%" echo DIR: %DIR%
>> "%OUT%" echo =================================
>> "%OUT%" echo.

pushd "%DIR%" >nul

set /a TRY=1

:retry
echo Installing %NAME% deps (try !TRY!/3)...
>> "%OUT%" echo Installing %NAME% deps (try !TRY!/3)...

call npm install >> "%OUT%" 2>&1
set "EC=%ERRORLEVEL%"

>> "%OUT%" echo npm exit code: !EC!
if not "!EC!"=="0" (
  if !TRY! LSS 3 (
    set /a TRY+=1
    timeout /t 2 >nul
    goto retry
  ) else (
    >> "%OUT%" echo ERROR: %NAME% install failed after 3 tries.
    popd >nul
    exit /b 1
  )
)

>> "%OUT%" echo OK.
popd >nul
echo OK.
exit /b 0
