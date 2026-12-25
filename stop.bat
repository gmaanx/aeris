@echo off
setlocal EnableExtensions
set "PORT=3400"
if exist "%~dp0.env" for /f "tokens=1,* delims==" %%a in ('findstr /b "PORT=" "%~dp0.env"') do set "PORT=%%b"
for /f %%p in ('powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort %PORT% -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty OwningProcess"') do set PID=%%p
if not defined PID (echo Aeris is not listening on port 3400.& exit /b 0)
powershell -NoProfile -Command "$pidToStop = [int]'%PID%'; $proc = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $pidToStop); if ($proc -and $proc.CommandLine -match 'aeris|dist[\\/]src[\\/]index.js') { Stop-Process -Id $pidToStop -Force; exit 0 } else { Write-Error 'Port owner is not clearly Aeris; refusing to stop it.'; exit 1 }"
if errorlevel 1 (echo Refused to terminate a process not identified as Aeris.& exit /b 1)
echo Aeris process stopped. (Windows does not expose a safe app-specific graceful signal here.)
