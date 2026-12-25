@echo off
setlocal EnableExtensions
cd /d "%~dp0"
git status --porcelain >nul 2>nul || (echo Git is required to update Aeris.& exit /b 1)
for /f %%s in ('git status --porcelain') do set DIRTY=1
if defined DIRTY (echo Local changes detected. Commit or stash them before updating.& git status --short& exit /b 1)
git fetch origin || (echo Git fetch failed.& exit /b 1)
set OLDREV=
for /f %%r in ('git rev-parse HEAD') do set OLDREV=%%r
git pull --ff-only || (echo Fast-forward update failed. Previous version remains at %OLDREV%.& exit /b 1)
npm ci || (echo Dependency install failed. To roll back: git reset --hard %OLDREV% and npm ci.& exit /b 1)
npm run typecheck && npm test && npm run build:all || (echo Validation failed. To roll back: git reset --hard %OLDREV% and npm ci.& exit /b 1)
echo Update complete. Previous revision: %OLDREV%
