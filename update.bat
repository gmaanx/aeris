@echo off
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"
if not exist logs mkdir logs >nul 2>&1
set "LOG=logs\startup.log"
call :log "update requested"
git status --porcelain >nul 2>nul || call :fail 1 "Git is required to update Aeris"
for /f %%s in ('git status --porcelain') do set DIRTY=1
if defined DIRTY (git status --short& call :fail 1 "Local changes detected; commit or stash them before updating")
git fetch origin >>"%LOG%" 2>&1
if errorlevel 1 (
  set "CODE=!errorlevel!"
  call :fail !CODE! "Git fetch failed"
)
set OLDREV=
for /f %%r in ('git rev-parse HEAD') do set OLDREV=%%r
git pull --ff-only >>"%LOG%" 2>&1
if errorlevel 1 (
  set "CODE=!errorlevel!"
  call :fail !CODE! "Fast-forward update failed; previous revision %OLDREV% remains"
)
set NEED_DEPS=
set NEED_BUILD=
for /f %%f in ('git diff --name-only %OLDREV% HEAD -- package.json package-lock.json') do set NEED_DEPS=1
for /f %%f in ('git diff --name-only %OLDREV% HEAD -- src dashboard vite.config.ts tsconfig.json') do set NEED_BUILD=1
if not exist dist\src\index.js set NEED_BUILD=1
if not exist dist\dashboard\index.html set NEED_BUILD=1
if defined NEED_DEPS (
  call npm ci >>"%LOG%" 2>&1
  if errorlevel 1 (
    set "CODE=!errorlevel!"
    call :fail !CODE! "npm ci failed"
  )
)
call npm run typecheck >>"%LOG%" 2>&1
if errorlevel 1 (
  set "CODE=!errorlevel!"
  call :fail !CODE! "typecheck failed"
)
call npm test >>"%LOG%" 2>&1
if errorlevel 1 (
  set "CODE=!errorlevel!"
  call :fail !CODE! "regression tests failed"
)
if defined NEED_BUILD (
  call npm run build:all >>"%LOG%" 2>&1
  if errorlevel 1 (
    set "CODE=!errorlevel!"
    call :fail !CODE! "production build failed"
  )
)
echo Update complete. Previous revision: %OLDREV%
exit /b 0
:log
>>"%LOG%" echo [%date% %time%] %~1
exit /b 0
:fail
set "CODE=%~1"
call :log "FAILED: %~2 (exit code %CODE%)"
echo ERROR: %~2
echo Exit code: %CODE%
echo Diagnostic log: %LOG%
pause
exit /b %CODE%
