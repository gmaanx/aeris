@echo off
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"
if not exist logs mkdir logs >nul 2>&1
set "LOG=logs\startup.log"
call :log "start requested"
if not exist .env call :fail 1 "Missing .env. Run setup.bat first"
if not exist node_modules call :fail 1 "Dependencies missing. Run setup.bat first"
if not exist dist\src\index.js call :fail 1 "Production entry not built. Run setup.bat first"
set "PORT=3400"
for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "^$line = Get-Content -LiteralPath '.env' | Where-Object { ^$_ -match '^\s*PORT\s*=' } | Select-Object -First 1; if (^$line) { (^$line -split '=', 2)[1].Trim() }"`) do set "PORT=%%p"
for /f "delims=0123456789" %%a in ("%PORT%") do call :fail 1 "Invalid PORT in .env: %PORT%"
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\manage-process.ps1 -Action start -Root "%~dp0" -Port %PORT% >>"%LOG%" 2>&1
if errorlevel 2 (
  set "CODE=!errorlevel!"
  call :fail !CODE! "Port %PORT% is occupied by another process"
)
if errorlevel 1 (
  set "CODE=!errorlevel!"
  call :fail !CODE! "Aeris process failed to start"
)
for /l %%i in (1,1,30) do (
  powershell -NoProfile -Command "try { ^$response = Invoke-WebRequest -UseBasicParsing http://127.0.0.1:%PORT%/api/health -TimeoutSec 1; if (^$response.StatusCode -eq 200) { exit 0 } else { exit ([int]^$response.StatusCode) } } catch { exit 1 }" >nul 2>nul
  if not errorlevel 1 goto :ready
  timeout /t 1 /nobreak >nul
)
call :fail 1 "Aeris did not become healthy after 30 seconds"
:ready
call :log "Aeris healthy on port %PORT%"
start "" http://127.0.0.1:%PORT%
echo Aeris is running at http://127.0.0.1:%PORT%
exit /b 0

:log
>>"%LOG%" echo [%date% %time%] %~1
exit /b 0
:fail
set "CODE=%~1"
call :log "FAILED: %~2 (exit code %CODE%)"
echo.
echo ERROR: %~2
echo Exit code: %CODE%
echo Diagnostic log: %LOG%
if exist logs\aeris-console.err.log powershell -NoProfile -Command "Get-Content -LiteralPath 'logs\aeris-console.err.log' -Tail 20"
pause
exit /b %CODE%
