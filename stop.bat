@echo off
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"
if not exist logs mkdir logs >nul 2>&1
set "LOG=logs\startup.log"
echo [1/1] Stopping Aeris...
call :log "stop requested"
if not exist .env (
  echo Missing .env; nothing to stop.
  echo Press any key to close this window.
  pause >nul
  exit /b 0
)
set "PORT=3400"
for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "^$line = Get-Content -LiteralPath '.env' | Where-Object { ^$_ -match '^\s*PORT\s*=' } | Select-Object -First 1; if (^$line) { (^$line -split '=', 2)[1].Trim() }"`) do set "PORT=%%p"
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\manage-process.ps1 -Action stop -Root "%~dp0" -Port %PORT% >>"%LOG%" 2>&1
if errorlevel 1 (
  set "CODE=!errorlevel!"
  set "MESSAGE=Refused to terminate a process not identified as Aeris"
  goto :fatal
)
echo Aeris process stopped.
echo Press any key to close this window.
pause >nul
exit /b 0

:log
>>"%LOG%" echo [%date% %time%] %~1
exit /b 0
:fatal
call :log "FAILED: %MESSAGE% (exit code %CODE%)"
echo ERROR: %MESSAGE%
echo Exit code: %CODE%
echo Diagnostic log: %LOG%
echo Press any key to close this window.
pause >nul
exit /b %CODE%
