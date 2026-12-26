@echo off
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"
if not exist logs mkdir logs >nul 2>&1
set "LOG=logs\startup.log"
call :log "setup started"
where node >nul 2>nul
if errorlevel 1 call :fail 1 "Node.js 22.12 or newer is required"
for /f %%v in ('node -p "process.versions.node"') do set NODE_VERSION=%%v
for /f "tokens=1 delims=." %%a in ("%NODE_VERSION%") do set NODE_MAJOR=%%a
for /f "tokens=2 delims=." %%a in ("%NODE_VERSION%") do set NODE_MINOR=%%a
if not defined NODE_MAJOR call :fail 1 "Could not read Node.js version"
if %NODE_MAJOR% LSS 22 call :fail 1 "Node.js 22.12 or newer is required"
if %NODE_MAJOR% EQU 22 if %NODE_MINOR% LSS 12 call :fail 1 "Node.js 22.12 or newer is required"
if not exist .env.example call :fail 1 "Missing .env.example"
if not exist scripts\configure-env.ps1 call :fail 1 "Missing scripts\configure-env.ps1"
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\configure-env.ps1
if errorlevel 1 (
  set "CODE=!errorlevel!"
  call :fail !CODE! "Environment configuration failed"
)
if not exist node_modules (
  call :log "installing locked dependencies"
  call npm ci
  if errorlevel 1 (
    set "CODE=!errorlevel!"
    call :fail !CODE! "npm ci failed"
  )
) else (call :log "dependencies already present; skipped npm ci")
call :log "building dashboard and backend"
call npm run build:all
if errorlevel 1 (
  set "CODE=!errorlevel!"
  call :fail !CODE! "production build failed"
)
call :log "setup complete"
echo Setup complete. Run start.bat to open Aeris locally.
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
pause
exit /b %CODE%
