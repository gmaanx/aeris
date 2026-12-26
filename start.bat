@echo off
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"
if not exist logs mkdir logs >nul 2>&1
set "LOG=logs\startup.log"
echo [1/3] Checking setup files...
call :log "start requested"
if not exist .env (
  set "CODE=1"
  set "MESSAGE=Missing .env. Run setup.bat first"
  goto :fatal
)
if not exist node_modules (
  set "CODE=1"
  set "MESSAGE=Dependencies missing. Run setup.bat first"
  goto :fatal
)
if not exist dist\src\index.js (
  set "CODE=1"
  set "MESSAGE=Production entry not built. Run setup.bat first"
  goto :fatal
)
set "PORT=3400"
for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "^$line = Get-Content -LiteralPath '.env' | Where-Object { ^$_ -match '^\s*PORT\s*=' } | Select-Object -First 1; if (^$line) { (^$line -split '=', 2)[1].Trim() }"`) do set "PORT=%%p"
for /f "delims=0123456789" %%a in ("%PORT%") do (
  set "CODE=1"
  set "MESSAGE=Invalid PORT in .env"
  goto :fatal
)
echo [2/3] Starting Aeris on port %PORT%...
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\manage-process.ps1 -Action start -Root "%~dp0" -Port %PORT% >>"%LOG%" 2>&1
if errorlevel 1 (
  set "CODE=!errorlevel!"
  set "MESSAGE=Aeris process could not start or port %PORT% is occupied"
  goto :fatal
)
echo [3/3] Waiting for backend health...
set "HEALTH=0"
for /l %%i in (1,1,30) do (
  powershell -NoProfile -Command "try { ^$response = Invoke-WebRequest -UseBasicParsing http://127.0.0.1:%PORT%/api/health -TimeoutSec 1; if (^$response.StatusCode -eq 200) { exit 0 } else { exit ([int]^$response.StatusCode) } } catch { exit 1 }" >nul 2>nul
  if not errorlevel 1 (
    set "HEALTH=1"
    goto :ready
  )
  timeout /t 1 /nobreak >nul
)
set "CODE=1"
set "MESSAGE=Aeris did not become healthy after 30 seconds"
goto :fatal

:ready
call :log "Aeris healthy on port %PORT%"
start "" http://127.0.0.1:%PORT%
echo Aeris is running at http://127.0.0.1:%PORT%
echo Press any key to close this window.
pause >nul
exit /b 0

:log
>>"%LOG%" echo [%date% %time%] %~1
exit /b 0
:fatal
call :log "FAILED: %MESSAGE% (exit code %CODE%)"
echo.
echo ERROR: %MESSAGE%
echo Exit code: %CODE%
echo Diagnostic log: %LOG%
if exist logs\aeris-console.err.log powershell -NoProfile -Command "Get-Content -LiteralPath 'logs\aeris-console.err.log' -Tail 20"
echo Press any key to close this window.
pause >nul
exit /b %CODE%
