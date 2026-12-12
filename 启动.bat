@echo off
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 18 or newer from https://nodejs.org
  pause
  exit /b 1
)
netstat -ano | findstr "8799" | findstr "LISTENING" >nul
if not errorlevel 1 (
  start "" http://127.0.0.1:8799
  echo Yizhaotong is already running.
  echo Browser: http://127.0.0.1:8799
  pause
  exit /b 0
)
start "" http://127.0.0.1:8799
echo Yizhaotong 2.25.166
echo Browser: http://127.0.0.1:8799
echo Close this window to stop.
node server.js
pause
