# SPDX-License-Identifier: GPL-3.0-or-later
# Isle Phone's new build: checked (unit tests, lint), built, and put on the person's own server, where each phone
# finds it (Settings → Обновление) and Android asks before it installs.
#   .\release.ps1 -Server my-pi   # build and publish to that ssh host (or set ONDAERO_SERVER)
param([string]$Server = $env:ONDAERO_SERVER, [string]$Folder = "/var/lib/isle-hub/app")
if (-not $Server) { throw "give -Server <ssh host> or set ONDAERO_SERVER" }
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
if (-not $env:JAVA_HOME) { $env:JAVA_HOME = "C:\Program Files\Microsoft\jdk-17.0.21.103-hotspot" }
& .\gradlew.bat testReleaseUnitTest lintRelease assembleRelease --console=plain -q
if ($LASTEXITCODE -ne 0) { throw "the build failed" }
$gradle = Get-Content app\build.gradle.kts -Raw
$code = [regex]::Match($gradle, 'versionCode\s*=\s*(\d+)').Groups[1].Value
$name = [regex]::Match($gradle, 'versionName\s*=\s*"([^"]+)"').Groups[1].Value
$info = Join-Path $env:TEMP "isle-app.json"
"{`"version_code`": $code, `"version_name`": `"$name`"}" | Set-Content $info -Encoding ascii -NoNewline
scp -q app\build\outputs\apk\release\app-release.apk "${Server}:/tmp/isle-phone.apk"
scp -q $info "${Server}:/tmp/isle-app.json"
# The build first, then what says it is there: a phone never sees a version without its file.
ssh $Server "mkdir -p $Folder && mv /tmp/isle-phone.apk $Folder/isle-phone.apk && mv /tmp/isle-app.json $Folder/app.json"
if ($LASTEXITCODE -ne 0) { throw "the upload failed" }
Write-Output "Isle Phone $name ($code) is on $Server"
