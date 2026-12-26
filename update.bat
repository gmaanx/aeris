@echo off
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"
if not exist logs mkdir logs >nul 2>&1
set "LOG=logs\startup.log"
echo [1/5] Checking repository...
call :log "update requested"
git status --porcelain >nul 2>nul
if errorlevel 1 (
  set "CODE=!errorlevel!"
  set "MESSAGE=Git is required to update Aeris"
  goto :fatal
)
for /f %%s in ('git status --porcelain') do set DIRTY=1
if defined DIRTY (
  git status --short
  set "CODE=1"
  set "MESSAGE=Local changes detected; commit or stash them before updating"
  goto :fatal
)
echo [2/5] Fetching updates...
git fetch origin >>"%LOG%" 2>&1
if errorlevel 1 (
  set "CODE=!errorlevel!"
  set "MESSAGE=Git fetch failed"
  goto :fatal
)
set OLDREV=
for /f %%r in ('git rev-parse HEAD') do set OLDREV=%%r
git pull --ff-only >>"%LOG%" 2>&1
if errorlevel 1 (
  set "CODE=!errorlevel!"
  set "MESSAGE=Fast-forward update failed; previous revision %OLDREV% remains"
  goto :fatal
)
set NEED_DEPS=
set NEED_BUILD=
for /f %%f in ('git diff --name-only %OLDREV% HEAD -- package.json package-lock.json') do set NEED_DEPS=1
for /f %%f in ('git diff --name-only %OLDREV% HEAD -- src dashboard vite.config.ts tsconfig.json') do set NEED_BUILD=1
if not exist dist\src\index.js set NEED_BUILD=1
if not exist dist\dashboard\index.html set NEED_BUILD=1
if defined NEED_DEPS (
  echo [3/5] Installing dependency changes...
  call npm ci >>"%LOG%" 2>&1
  if errorlevel 1 (
    set "CODE=!errorlevel!"
    set "MESSAGE=npm ci failed"
    goto :fatal
  )
) else echo [3/5] Dependencies unchanged; skipping npm ci.
echo [4/5] Running typecheck and regression tests...
call npm run typecheck >>"%LOG%" 2>&1
if errorlevel 1 (
  set "CODE=!errorlevel!"
  set "MESSAGE=Typecheck failed"
  goto :fatal
)
call npm test >>"%LOG%" 2>&1
if errorlevel 1 (
  set "CODE=!errorlevel!"
  set "MESSAGE=Regression tests failed"
  goto :fatal
)
if defined NEED_BUILD (
  echo [5/5] Building production artifacts...
  call npm run build:all >>"%LOG%" 2>&1
  if errorlevel 1 (
    set "CODE=!errorlevel!"
    set "MESSAGE=Production build failed"
    goto :fatal
  )
) else echo [5/5] Build artifacts unchanged; skipping build.
echo Update complete. Previous revision: %OLDREV%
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
