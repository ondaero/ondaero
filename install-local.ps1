# Builds this Isle and puts it in place of the installed one (the one that starts with Windows).
# The official isle.exe is kept beside it as isle-official.exe the first time.
$ErrorActionPreference = 'Stop'
$env:Path = "$env:USERPROFILE\.cargo\bin;$env:Path"
Set-Location $PSScriptRoot
cargo build --release -p isle-windows
if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
$dir = "$env:LOCALAPPDATA\Programs\Isle"
Stop-Process -Name isle -Force -ErrorAction SilentlyContinue
Start-Sleep 2
if (-not (Test-Path "$dir\isle-official.exe")) { Copy-Item "$dir\isle.exe" "$dir\isle-official.exe" }
Copy-Item "$PSScriptRoot\target\release\isle.exe" "$dir\isle.exe" -Force
Start-Process "$dir\isle.exe"
Write-Host 'Isle rebuilt and started.'
