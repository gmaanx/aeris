@echo off
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"
if not exist logs mkdir logs >nul 2>&1
set "LOG=logs\startup.log"
call :log "stop requested"
if not exist .env (echo Missing .env; nothing to stop.& exit /b 0)
set "PORT=3400"
for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "^$line = Get-Content -LiteralPath '.env' | Where-Object { ^$_ -match '^\s*PORT\s*=' } | Select-Object -First 1; if (^$line) { (^$line -split '=', 2)[1].Trim() }"`) do set "PORT=%%p"
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\manage-process.ps1 -Action stop -Root "%~dp0" -Port %PORT% >>"%LOG%" 2>&1
if errorlevel 1 (
  set "CODE=!errorlevel!"
  call :fail !CODE! "Refused to terminate a process not identified as Aeris"
)
echo Aeris process stopped.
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
