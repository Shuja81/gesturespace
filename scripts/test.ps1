# Runs every automated test: Python (vision engine, protocol, study maths) and C++ (core logic).
param([string]$Config = 'Release')
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$failed = 0
& .\.venv\Scripts\python.exe -m pytest -q tests\python; if ($LASTEXITCODE) { $failed++ }
& ".\graphics_engine\build\$Config\gs_tests.exe"; if ($LASTEXITCODE) { $failed++ }
node --test web/tests/engine.test.mjs web/tests/viewer.test.mjs web/tests/accuracy.test.mjs web/tests/physics.test.mjs web/tests/puzzle.test.mjs; if ($LASTEXITCODE) { $failed++ }
if ($failed) { Write-Host "$failed test suite(s) FAILED" -ForegroundColor Red; exit 1 }
Write-Host 'All tests passed.' -ForegroundColor Green
