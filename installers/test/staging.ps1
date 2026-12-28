# Installs MoneyMap Server (Staging) beside the real server, for real, and checks that neither changes the other. Needs
# administrator rights. They all have to look for updates on port 47950. See publish.sh for the key.
param(
  [Parameter(Mandatory)] [string] $Real,
  [Parameter(Mandatory)] [string] $Old, [Parameter(Mandatory)] [string] $OldVersion,
  [Parameter(Mandatory)] [string] $New, [Parameter(Mandatory)] [string] $NewVersion
)
$ErrorActionPreference = 'Stop'

$shortcuts = "$env:ProgramData\Microsoft\Windows\Start Menu\Programs"
$realServer = @{
  Service = 'MoneyMap'; Port = 47821; Folder = "$env:ProgramFiles\MoneyMap"; Data = "$env:ProgramData\MoneyMap"
  Desktop = 'moneymap-server-desktop.exe'; Shortcut = "$shortcuts\MoneyMap Server.lnk"
}
$staging = @{
  Service = 'MoneyMapStaging'; Port = 47824; Folder = "$env:ProgramFiles\MoneyMap Staging"; Data = "$env:ProgramData\MoneyMap Staging"
  Desktop = 'moneymap-server-staging-desktop.exe'; Shortcut = "$shortcuts\MoneyMap Server (Staging).lnk"
}
$realSetup = "$Real\MoneyMap-Server-Setup.exe"
$log = "$env:TEMP\moneymap-setup.log"
$served = (New-Item -ItemType Directory "$env:TEMP\staging-$([Guid]::NewGuid())").FullName

function Step($text) { Write-Host "== $text" }
function Fail($text) {
  foreach ($file in $log, "$($staging.Folder)\updater\state.json", "$($staging.Folder)\updater\updater.log",
    "$($staging.Folder)\updater\setup.log", "$($staging.Data)\logs\server.log", "$($realServer.Data)\logs\server.log") {
    if (Test-Path $file) { Write-Host "-- $file"; Get-Content $file -Tail 60 | Write-Host }
  }
  throw "FAILED: $text"
}
function Invoke-Silently($program) {
  $process = Start-Process $program -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=`"$log`"" -Wait -PassThru
  if ($process.ExitCode -ne 0) { Fail "$program ended with $($process.ExitCode)" }
}
function Uninstall($server) {
  Invoke-Silently "$($server.Folder)\unins000.exe"
  # The uninstaller continues in a copy of itself.
  for ($try = 0; $try -lt 30 -and (Test-Path $server.Folder); $try++) { Start-Sleep 1 }
  if (Test-Path $server.Folder) { Fail "$($server.Folder) still has $(Get-ChildItem $server.Folder)" }
  if (Get-Service $server.Service, "$($server.Service)Updater" -ErrorAction SilentlyContinue) { Fail 'a service is still there' }
  if (Test-Path $server.Shortcut) { Fail 'the shortcut is still there' }
}
function Get-RunningVersion($server) {
  try { (Invoke-RestMethod "http://127.0.0.1:$($server.Port)/healthz" -TimeoutSec 3).version } catch { $null }
}
function Assert-Version($server, $version) {
  $got = Get-RunningVersion $server
  if ($got -ne $version) { Fail "the server on port $($server.Port) is version $got, not $version" }
}
# Everything about a server that the other one could change.
function Get-Everything($server) {
  $services = Get-CimInstance Win32_Service | Where-Object { $_.Name -in $server.Service, "$($server.Service)Updater" } | Sort-Object Name
  if ($services.Count -ne 2) { Fail "$($server.Service) has $($services.Count) services" }
  $files = Get-ChildItem $server.Folder -File | Sort-Object Name
  @(
    # The process only stays the same if nothing restarted the server.
    $services | ForEach-Object { "$($_.Name) $($_.StartName) $($_.StartMode) $($_.PathName) $($_.ProcessId)" }
    $files | ForEach-Object { "$($_.Name) $((Get-FileHash $_).Hash)" }
    "key $((Get-FileHash "$($server.Data)\server-key.pem").Hash)"
    "shortcut $((Get-FileHash $server.Shortcut).Hash)"
    "at sign-in $((Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run').((Get-Item $server.Shortcut).BaseName))"
    "version $(Get-RunningVersion $server)"
  ) -join "`n"
}
function Assert-Unchanged($server, $before) {
  $now = Get-Everything $server
  if ($now -ne $before) { Fail "$($server.Service) changed from:`n$before`nto:`n$now" }
}
function Get-SearchPath { [Environment]::GetEnvironmentVariable('Path', 'Machine') }
function Open-DesktopApp($server) {
  $app = Start-Process "$($server.Folder)\$($server.Desktop)" -PassThru
  Start-Sleep 10
  if ($app.HasExited) { Fail "$($server.Desktop) closed by itself" }
  return $app
}
function Wait-Updated {
  for ($end = (Get-Date).AddMinutes(5); (Get-Date) -lt $end; Start-Sleep 1) {
    # The updater may be writing it.
    $phase = try { (Get-Content -Raw "$($staging.Folder)\updater\state.json" | ConvertFrom-Json).phase } catch { $null }
    if ($phase -eq 'updated') { return }
  }
  Fail "the updater ended with: $phase"
}
function Publish($release, $version) {
  # The other bash on Windows is WSL's.
  & "$env:ProgramFiles\Git\bin\bash.exe" "$PSScriptRoot/publish.sh".Replace('\', '/') $release.Replace('\', '/') $version $served.Replace('\', '/') | Out-Host
  if ($LASTEXITCODE -ne 0) { Fail "publishing $version" }
}

Step 'Install the real server'
Invoke-Silently $realSetup
if (-not (Get-RunningVersion $realServer)) { Fail "the real server isn't running" }
$realBefore = Get-Everything $realServer
$realKey = (Get-FileHash "$($realServer.Data)\server-key.pem").Hash
$pathBefore = Get-SearchPath
$realApp = Open-DesktopApp $realServer

Step 'Install the staging one beside it'
Publish $Old $OldVersion
$web = Start-Process python -ArgumentList '-m', 'http.server', 47950, '--bind', '127.0.0.1', '--directory', "`"$served`"" -PassThru -NoNewWindow -RedirectStandardError "$env:TEMP\served.log"
try {
  Invoke-Silently "$Old\MoneyMap-Server-Staging-Setup.exe"
  Assert-Version $staging $OldVersion
  $account = (Get-CimInstance Win32_Service -Filter "Name='MoneyMapStaging'").StartName
  if ($account -ne 'NT SERVICE\MoneyMapStaging') { Fail "it runs as $account" }
  if ((Get-SearchPath) -ne "$pathBefore;$($staging.Folder)") { Fail "the search path is now $(Get-SearchPath)" }
  Assert-Unchanged $realServer $realBefore
  $stagingApp = Open-DesktopApp $staging

  Step 'Wait for it to update itself'
  $key = (Get-FileHash "$($staging.Data)\server-key.pem").Hash
  Publish $New $NewVersion
  for ($end = (Get-Date).AddMinutes(15); (Get-Date) -lt $end -and (Get-RunningVersion $staging) -ne $NewVersion; ) { Start-Sleep 2 }
  Assert-Version $staging $NewVersion
  $said = & "$($staging.Folder)\moneymap-server-staging.exe" version
  if ($said -ne $NewVersion) { Fail "the installed program is version $said" }
  Wait-Updated
  if ((Get-FileHash "$($staging.Data)\server-key.pem").Hash -ne $key) { Fail "the update lost the server's key" }
  Assert-Unchanged $realServer $realBefore

  Step 'Uninstall it, and keep the real one'
  Uninstall $staging
  if (-not $stagingApp.HasExited) { Fail 'its desktop app is still open' }
  if ($realApp.HasExited) { Fail "the real server's desktop app was closed" }
  if ((Get-SearchPath) -ne $pathBefore) { Fail 'it changed the search path' }
  Assert-Unchanged $realServer $realBefore

  Step 'Install it from the command line, and update it'
  Publish $Old $OldVersion
  $env:MONEYMAP_DOWNLOADS = 'http://127.0.0.1:47950/download/staging'
  powershell.exe -NoProfile -Command "irm $env:MONEYMAP_DOWNLOADS/install.ps1 | iex" | Out-Host
  if ($LASTEXITCODE -ne 0) { Fail "it didn't install" }
  $program = "$($staging.Folder)\moneymap-server-staging.exe"
  Assert-Version $staging $OldVersion
  if ((Get-FileHash "$($staging.Data)\server-key.pem").Hash -ne $key) { Fail 'installing it another way replaced the records' }
  Publish $New $NewVersion
  & $program update | Out-Host
  if ($LASTEXITCODE -ne 0) { Fail "it didn't update" }
  Assert-Version $staging $NewVersion
  $said = & $program version
  if ($said -ne $NewVersion) { Fail "the installed program is version $said" }
  Assert-Unchanged $realServer $realBefore
  # It can't be uninstalled before that.
  Wait-Updated
  & $program uninstall | Out-Host
  if ($LASTEXITCODE -ne 0) { Fail "it didn't uninstall" }
  if (Test-Path $staging.Folder) { Fail "$($staging.Folder) still has $(Get-ChildItem $staging.Folder)" }
  if (Get-Service $staging.Service, "$($staging.Service)Updater" -ErrorAction SilentlyContinue) { Fail 'a service is still there' }
  if ((Get-SearchPath) -ne $pathBefore) { Fail 'it changed the search path' }
  Assert-Unchanged $realServer $realBefore
}
finally { Stop-Process $web }

Step 'Uninstall the real one, and keep staging'
Invoke-Silently "$New\MoneyMap-Server-Staging-Setup.exe"
if ((Get-FileHash "$($staging.Data)\server-key.pem").Hash -ne $key) { Fail 'installing again replaced the records' }
$stagingBefore = Get-Everything $staging
Uninstall $realServer
Assert-Unchanged $staging $stagingBefore

Step 'Delete everything of the staging one, and keep the real records'
& "$($staging.Folder)\moneymap-server-staging.exe" uninstall --delete-data --yes
if ($LASTEXITCODE -ne 0) { Fail "it didn't uninstall" }
if (Test-Path $staging.Data) { Fail "$($staging.Data) still has $(Get-ChildItem $staging.Data)" }
if ((Get-FileHash "$($realServer.Data)\server-key.pem").Hash -ne $realKey) { Fail 'that changed the real records' }
Uninstall $staging
Write-Host 'Everything passed.'
