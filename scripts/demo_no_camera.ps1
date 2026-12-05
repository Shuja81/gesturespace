# Full pipeline without a webcam: synthetic hands go through the real gesture code and UDP into the app.
$root = Split-Path -Parent $PSScriptRoot
$app = Start-Process -FilePath "$root\graphics_engine\build\Release\GestureSpace3D.exe" -WorkingDirectory "$root\graphics_engine\build\Release" -PassThru
Start-Sleep -Seconds 2
try { & "$root\.venv\Scripts\python.exe" "$root\tools\simulate_hand.py" --loop }
finally { if (-not $app.HasExited) { Stop-Process -Id $app.Id } }
