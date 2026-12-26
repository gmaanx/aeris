@echo off
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"
if not exist logs mkdir logs >nul 2>&1
set "LOG=logs\startup.log"
echo [1/4] Checking Node.js...
call :log "setup started"
where node >nul 2>nul
if errorlevel 1 (
  set "CODE=1"
  set "MESSAGE=Node.js 22.12 or newer is required"
  goto :fatal
)
for /f %%v in ('node -p "process.versions.node"') do set NODE_VERSION=%%v
for /f "tokens=1 delims=." %%a in ("%NODE_VERSION%") do set NODE_MAJOR=%%a
for /f "tokens=2 delims=." %%a in ("%NODE_VERSION%") do set NODE_MINOR=%%a
if not defined NODE_MAJOR (
  set "CODE=1"
  set "MESSAGE=Could not read Node.js version"
  goto :fatal
)
if %NODE_MAJOR% LSS 22 (
  set "CODE=1"
  set "MESSAGE=Node.js 22.12 or newer is required"
  goto :fatal
)
if %NODE_MAJOR% EQU 22 if %NODE_MINOR% LSS 12 (
  set "CODE=1"
  set "MESSAGE=Node.js 22.12 or newer is required"
  goto :fatal
)
if not exist .env.example (
  set "CODE=1"
  set "MESSAGE=Missing .env.example"
  goto :fatal
)
if not exist scripts\configure-env.ps1 (
  set "CODE=1"
  set "MESSAGE=Missing scripts\configure-env.ps1"
  goto :fatal
)
echo [2/4] Configuring environment (password may be any non-empty value)...
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\configure-env.ps1
if errorlevel 1 (
  set "CODE=!errorlevel!"
  set "MESSAGE=Environment configuration failed"
  goto :fatal
)
if not exist node_modules (
  echo [3/4] Installing locked dependencies...
  call npm ci
  if errorlevel 1 (
    set "CODE=!errorlevel!"
    set "MESSAGE=npm ci failed"
    goto :fatal
  )
) else (
  echo [3/4] Dependencies already present; skipping installation.
  call :log "dependencies already present; skipped npm ci"
)
echo [4/4] Building dashboard and backend...
call npm run build:all
if errorlevel 1 (
  set "CODE=!errorlevel!"
  set "MESSAGE=Production build failed"
  goto :fatal
)
call :log "setup complete"
echo Setup complete. Run start.bat to open Aeris locally.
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
echo Press any key to close this window.
pause >nul
exit /b %CODE%
