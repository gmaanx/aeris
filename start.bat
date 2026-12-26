@echo off
setlocal EnableExtensions
cd /d "%~dp0"
if not exist .env (echo Missing .env. Run setup.bat first.& exit /b 1)
if not exist node_modules (echo Dependencies missing. Run setup.bat first.& exit /b 1)
if not exist dist\src\index.js (echo Production entry not built. Run setup.bat first.& exit /b 1)
set "PORT=3400"
for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "^$line = Get-Content -LiteralPath '.env' | Where-Object { ^$_ -match '^\s*PORT\s*=' } | Select-Object -First 1; if (^$line) { (^$line -split '=', 2)[1].Trim() }"`) do set "PORT=%%p"
for /f "delims=0123456789" %%a in ("%PORT%") do (echo Invalid PORT in .env: %PORT%& exit /b 1)
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\manage-process.ps1 -Action start -Root "%~dp0" -Port %PORT%
if errorlevel 2 (echo Start refused because port %PORT% is occupied by another process. Inspect the message above.& exit /b 2)
if errorlevel 1 (echo Aeris process failed to start. Check logs\aeris-console.err.log.& exit /b 1)
set HEALTH=0
for /l %%i in (1,1,30) do (
  powershell -NoProfile -Command "try { ^$response = Invoke-WebRequest -UseBasicParsing http://127.0.0.1:%PORT%/api/health -TimeoutSec 1; if (^$response.StatusCode -eq 200) { exit 0 } else { Write-Host ('Health check returned HTTP ' + [int]^$response.StatusCode); exit 1 } } catch { exit 1 }" >nul 2>nul
  if not errorlevel 1 set HEALTH=1& goto :ready
  timeout /t 1 /nobreak >nul
)
:ready
if "%HEALTH%"=="1" (start "" http://127.0.0.1:%PORT%& echo Aeris is running at http://127.0.0.1:%PORT%& exit /b 0)
echo Aeris did not become healthy after 30 seconds. Recent errors:
if exist logs\aeris-console.err.log powershell -NoProfile -Command "Get-Content -LiteralPath 'logs\aeris-console.err.log' -Tail 20"
exit /b 1
