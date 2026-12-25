@echo off
setlocal EnableExtensions
cd /d "%~dp0"
if not exist .env (echo Missing .env. Run setup.bat first.& exit /b 1)
if not exist node_modules (echo Dependencies missing. Run setup.bat first.& exit /b 1)
if not exist dist\src\index.js (echo Production entry not built. Run setup.bat first.& exit /b 1)
set "PORT=3400"
for /f "tokens=1,* delims==" %%a in ('findstr /b "PORT=" .env') do set "PORT=%%b"
for /f %%p in ('powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort %PORT% -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty OwningProcess"') do set EXISTING_PID=%%p
if defined EXISTING_PID (echo Aeris may already be running on port %PORT% (PID %EXISTING_PID%). Opening dashboard.& start "" http://127.0.0.1:%PORT%& exit /b 0)
start "Aeris" /min cmd /c "cd /d "%~dp0" ^&^& npm run start:prod"
set HEALTH=0
for /l %%i in (1,1,30) do (
  powershell -NoProfile -Command "try { if ((Invoke-WebRequest -UseBasicParsing http://127.0.0.1:%PORT%/api/health -TimeoutSec 1).StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>nul
  if not errorlevel 1 set HEALTH=1& goto :ready
  timeout /t 1 /nobreak >nul
)
:ready
if "%HEALTH%"=="1" (start "" http://127.0.0.1:%PORT%& echo Aeris is running at http://127.0.0.1:%PORT%& exit /b 0)
echo Aeris did not become healthy. Check the minimized Aeris console for errors.
exit /b 1
