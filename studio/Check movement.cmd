@echo off
setlocal
cd /d "%~dp0"
if not exist node_modules\playwright\package.json (
  echo For the guided rehearsal, run npm ci inside studio once.
  echo For the standard offline app, open Start Demo.cmd instead.
  pause
  exit /b 1
)
node test/live.mjs --movement
if errorlevel 1 pause
