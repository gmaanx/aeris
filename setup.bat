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
if not exist .env (
  copy /y .env.example .env >nul || (echo Could not create .env.& exit /b 1)
  echo Created .env from template. Edit AERIS_ADMIN_PASSWORD and AERIS_SESSION_KEY before production use.
)
findstr /b "AERIS_ADMIN_PASSWORD=" .env >nul || (echo Missing AERIS_ADMIN_PASSWORD in .env.& exit /b 1)
findstr /b "AERIS_ADMIN_PASSWORD=$" .env >nul && (echo AERIS_ADMIN_PASSWORD is blank. Edit .env before starting.& exit /b 1)
echo Installing locked dependencies...
call npm ci || (echo Dependency installation failed.& exit /b 1)
echo Building dashboard and backend...
call npm run build:all || (echo Build failed. See the output above.& exit /b 1)
echo Setup complete. Run start.bat to open Aeris locally.
pause
exit /b 0
