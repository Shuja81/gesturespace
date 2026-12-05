@echo off
rem Starts the 3D workspace. Works with the mouse alone, and with hands once the vision engine is running.
cd /d "%~dp0..\graphics_engine\build\Release"
GestureSpace3D.exe %*
