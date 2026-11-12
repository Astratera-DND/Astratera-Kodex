@echo off
rem Astratera Kodex - builds the one-file Windows exe on this PC (double-click). The result is in the folder "release".
rem Needs Node.js (https://nodejs.org). The first build downloads some tools, so it takes a few minutes and needs internet.
setlocal
cd /d "%~dp0"
title Astratera Kodex - build exe

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Please install it from https://nodejs.org and run this file again.
  pause
  exit /b 1
)

if not exist "node_modules\esbuild" (
  echo Installing packages - once...
  call npm install
  if errorlevel 1 ( echo The installation failed. & pause & exit /b 1 )
)

echo Building the app...
call node scripts\build.js
if errorlevel 1 ( echo The build failed - see the message above. & pause & exit /b 1 )

echo Packaging the exe...
call npx --yes electron-builder@26.18.0 --win portable --x64 --publish never
if errorlevel 1 ( echo Packaging failed - see the message above. & pause & exit /b 1 )

echo.
echo Done. The exe is in the folder "release".
if exist release start "" release
pause
endlocal
