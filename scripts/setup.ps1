# One-time setup: Python environment for the vision engine. Needs Python 3.9-3.12 (MediaPipe has no wheels for 3.13+).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$py = $null
foreach ($v in '3.12', '3.11', '3.10') { & py "-$v" --version 2>$null; if ($?) { $py = $v; break } }
if (-not $py) { Write-Error 'Python 3.10-3.12 not found. Install Python 3.12 from python.org (or run: winget install Python.Python.3.12).' }
if (-not (Test-Path .venv)) { & py "-$py" -m venv .venv }
& .\.venv\Scripts\python.exe -m pip install --upgrade pip
& .\.venv\Scripts\python.exe -m pip install -r vision_engine\requirements.txt
Write-Host 'Python environment ready.' -ForegroundColor Green
