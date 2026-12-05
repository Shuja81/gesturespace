@echo off
rem Starts the hand-tracking engine. Extra options are passed through, e.g. run_vision.bat --voice --camera 1
cd /d "%~dp0..\vision_engine"
"%~dp0..\.venv\Scripts\python.exe" main.py %*
