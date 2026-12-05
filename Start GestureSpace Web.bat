@echo off
rem Double-click to open the web version in your browser. It runs from your own computer (localhost) and needs no install
rem beyond Python, because browsers only allow the camera on localhost or https.
setlocal
cd /d "%~dp0web"
title GestureSpace Web
where python >nul 2>nul
if errorlevel 1 (
  where py >nul 2>nul
  if errorlevel 1 (
    echo Python was not found. Install it from python.org, then run this again.
    pause
    exit /b 1
  )
  py serve.py
  exit /b 0
)
python serve.py
