@echo off
rem Double-click to start. The first time it sets everything up by itself (a few minutes, needs internet).
setlocal
cd /d "%~dp0"
title GestureSpace 3D

if not exist ".venv\Scripts\python.exe" (
  echo First start: setting up hand tracking. This takes a few minutes...
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\setup.ps1
  if errorlevel 1 goto fail
)
if not exist "graphics_engine\build\Release\GestureSpace3D.exe" (
  echo First start: building the app. This takes a few minutes...
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build.ps1
  if errorlevel 1 goto fail
)

cd /d "graphics_engine\build\Release"
start "" GestureSpace3D.exe
exit /b 0

:fail
echo.
echo Something went wrong while setting up. See README.md, section Troubleshooting.
pause
exit /b 1
