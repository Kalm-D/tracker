@echo off
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Chua co Node.js tren may. Cai ban LTS tu https://nodejs.org/en/download
  pause
  exit /b 1
)
node Tracker-DNSE-Live.cjs
pause
