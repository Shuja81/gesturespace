# Starts the vision engine and the app together; closing the app stops both.
$root = Split-Path -Parent $PSScriptRoot
$vision = Start-Process -FilePath "$root\.venv\Scripts\python.exe" -ArgumentList 'main.py' -WorkingDirectory "$root\vision_engine" -PassThru
Set-Location "$root\graphics_engine\build\Release"
try { & .\GestureSpace3D.exe @args }
finally { if (-not $vision.HasExited) { Stop-Process -Id $vision.Id } }
