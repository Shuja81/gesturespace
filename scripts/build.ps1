# Builds the graphics app (and its tests). Needs CMake and a C++17 compiler (Visual Studio 2022+ Build Tools).
# The first run downloads GLFW, GLM, Dear ImGui and nlohmann/json automatically.
param([string]$Config = 'Release')
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location "$root\graphics_engine"
cmake -S . -B build
cmake --build build --config $Config --parallel
Write-Host "Built: graphics_engine\build\$Config\GestureSpace3D.exe" -ForegroundColor Green
