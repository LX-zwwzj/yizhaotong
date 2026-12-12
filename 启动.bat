@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo 需要先安装 Node.js 18 或更高版本：https://nodejs.org
  pause
  exit /b 1
)
echo 亿招通 2.25.161
echo 在浏览器打开 http://127.0.0.1:8799
echo 关掉这个窗口即停止。
start "" "http://127.0.0.1:8799"
node server.js
pause
