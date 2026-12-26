@echo off
setlocal EnableExtensions
cd /d "%~dp0"
echo Aeris setup
where node >nul 2>nul || (echo Node.js 22.12 or newer is required. Install Node.js LTS and run setup again.& exit /b 1)
for /f %%v in ('node -p "process.versions.node"') do set NODE_VERSION=%%v
for /f "tokens=1 delims=." %%a in ("%NODE_VERSION%") do set NODE_MAJOR=%%a
for /f "tokens=2 delims=." %%a in ("%NODE_VERSION%") do set NODE_MINOR=%%a
if not defined NODE_MAJOR (echo Could not read Node.js version.& exit /b 1)
if %NODE_MAJOR% LSS 22 (echo Node.js 22.12 or newer is required.& exit /b 1)
if %NODE_MAJOR% EQU 22 if %NODE_MINOR% LSS 12 (echo Node.js 22.12 or newer is required.& exit /b 1)
if not exist .env.example (echo Missing .env.example.& exit /b 1)
if not exist scripts\configure-env.ps1 (echo Missing scripts\configure-env.ps1.& exit /b 1)
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\configure-env.ps1 || (echo Could not configure .env.& exit /b 1)
echo Installing locked dependencies...
call npm ci || (echo Dependency installation failed.& exit /b 1)
echo Building dashboard and backend...
call npm run build:all || (echo Build failed. See the output above.& exit /b 1)
echo Setup complete. Run start.bat to open Aeris locally.
pause
exit /b 0
