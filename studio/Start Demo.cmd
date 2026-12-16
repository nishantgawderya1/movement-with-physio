@echo off
setlocal
cd /d "%~dp0"
node -e "process.exit(Number(process.versions.node.split('.')[0])>=24 ? 0 : 1)" >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 24 or newer to run Movement With Physios.
  pause
  exit /b 1
)
node launch.mjs
if errorlevel 1 pause
