@echo off
rem Astratera Kodex - double-click to start (no command line needed).
rem First start: installs the packages (needs Node.js from https://nodejs.org). Later starts: builds the UI (about a second) and opens the app.
rem Optional: drag a workspace folder onto this file (or  "Start Kodex.bat" "D:\Worlds\Astratera")  to open that workspace.
setlocal
cd /d "%~dp0"
title Astratera Kodex

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Please install it from https://nodejs.org and run this file again.
  pause
  exit /b 1
)

if not exist "node_modules\electron\dist\electron.exe" (
  echo First start: installing packages - this takes a few minutes, once...
  call npm install
  if errorlevel 1 (
    echo.
    echo The installation failed. Check your internet connection and run this file again.
    pause
    exit /b 1
  )
)

if not exist "node_modules\path-browserify" (
  echo Adding new packages...
  call npm install
)

call node scripts\build.js
if errorlevel 1 (
  echo.
  echo The build failed - see the message above.
  pause
  exit /b 1
)

if "%~1"=="" (
  start "" "node_modules\electron\dist\electron.exe" .
) else (
  start "" "node_modules\electron\dist\electron.exe" . --workspace "%~1"
)
endlocal
