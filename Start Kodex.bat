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

rem The package can be installed while its program file is missing (an interrupted download, or antivirus software removed it).
rem npm then thinks everything is fine, so fetch the program file directly.
if not exist "node_modules\electron\dist\electron.exe" (
  echo The Electron program file is missing - downloading it now...
  if exist "node_modules\electron\install.js" (
    call node node_modules\electron\install.js
  ) else (
    call npm install electron
  )
)
if not exist "node_modules\electron\dist\electron.exe" (
  echo.
  echo Electron could not be set up.
  echo  - Check your internet connection and run this file again.
  echo  - If it keeps happening, delete the folder "node_modules" next to this file and run it again.
  echo  - Antivirus software sometimes removes electron.exe: allow this folder, then run it again.
  pause
  exit /b 1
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
