@echo off
setlocal EnableExtensions
cd /d "%~dp0"
if not exist .env (echo Missing .env; nothing to stop.& exit /b 0)
set "PORT=3400"
for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "^$line = Get-Content -LiteralPath '.env' | Where-Object { ^$_ -match '^\s*PORT\s*=' } | Select-Object -First 1; if (^$line) { (^$line -split '=', 2)[1].Trim() }"`) do set "PORT=%%p"
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\manage-process.ps1 -Action stop -Root "%~dp0" -Port %PORT%
if errorlevel 1 (echo Refused to terminate a process not identified as Aeris.& exit /b 1)
echo Aeris process stopped.
