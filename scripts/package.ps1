# Builds a distributable zip in dist\ (app, shaders, vision engine sources, docs, scripts).
# The recipient runs scripts\setup.ps1 once (Python environment) and then scripts\run_all.ps1.
param([string]$Config = 'Release')
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
& "$PSScriptRoot\build.ps1" -Config $Config
$version = (Select-String -Path "$root\graphics_engine\src\app\main.cpp" -Pattern 'kVersion = "([^"]+)"').Matches[0].Groups[1].Value
$stage = "$root\dist\GestureSpace3D-$version"
if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
New-Item -ItemType Directory -Force "$stage\graphics_engine\build\$Config" | Out-Null
Copy-Item "$root\graphics_engine\build\$Config\GestureSpace3D.exe" "$stage\graphics_engine\build\$Config\"
Copy-Item "$root\graphics_engine\shaders" "$stage\graphics_engine\build\$Config\shaders" -Recurse
foreach ($d in 'vision_engine', 'scripts', 'documentation', 'evaluation', 'tools', 'web') {
    Copy-Item "$root\$d" "$stage\$d" -Recurse
}
Get-ChildItem $stage -Recurse -Directory -Include '__pycache__', 'profiles', 'data' | Remove-Item -Recurse -Force
Remove-Item "$stage\evaluation\RESULTS.md" -ErrorAction SilentlyContinue
Copy-Item "$root\README.md", "$root\CHANGELOG.md", "$root\THIRD_PARTY_NOTICES.md", "$root\Start GestureSpace.bat" $stage
$zip = "$root\dist\GestureSpace3D-$version-win64.zip"
if (Test-Path $zip) { Remove-Item $zip }
Compress-Archive -Path $stage -DestinationPath $zip
Write-Host "Package: $zip ($([math]::Round((Get-Item $zip).Length / 1MB, 1)) MB)" -ForegroundColor Green
