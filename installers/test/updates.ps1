# Has a server update itself, for real, and uninstalls it. Needs administrator rights. Releases with a setup program are
# installed with that. The old one and the one that doesn't start have to look for updates on port 47950. See publish.sh
# for the key.
param(
  [Parameter(Mandatory)] [string] $Old, [Parameter(Mandatory)] [string] $OldVersion,
  [Parameter(Mandatory)] [string] $New, [Parameter(Mandatory)] [string] $NewVersion,
  [Parameter(Mandatory)] [string] $Broken, [Parameter(Mandatory)] [string] $BrokenVersion
)
$ErrorActionPreference = 'Stop'

$folder = "$env:ProgramFiles\MoneyMap"
$program = "$folder\moneymap-server.exe"
$setup = "$Old\MoneyMap-Server-Setup.exe"
$hasSetup = Test-Path $setup
$served = (New-Item -ItemType Directory "$env:TEMP\updates-$([Guid]::NewGuid())").FullName

function Step($text) { Write-Host "== $text" }
function Fail($text) {
  foreach ($file in 'updater\state.json', 'updater\updater.log', 'updater\setup.log') {
    if (Test-Path "$folder\$file") { Write-Host "-- $file"; Get-Content "$folder\$file" -Tail 60 | Write-Host }
  }
  $log = "$env:ProgramData\MoneyMap\logs\server.log"
  if (Test-Path $log) { Write-Host '-- server.log'; Get-Content $log -Tail 60 | Write-Host }
  throw "FAILED: $text"
}
function Get-RunningVersion {
  try { (Invoke-RestMethod http://127.0.0.1:47821/healthz -TimeoutSec 3).version } catch { $null }
}
function Assert-Version($version) {
  $got = Get-RunningVersion
  if ($got -ne $version) { Fail "the running server is version $got, not $version" }
  if ((& $program version) -ne $version) { Fail "the installed program isn't version $version" }
}
function Get-Phase {
  # The updater may be writing it.
  try { (Get-Content -Raw "$folder\updater\state.json" | ConvertFrom-Json).phase } catch { $null }
}
function Wait-Phase([string[]] $phases, $seconds) {
  for ($end = (Get-Date).AddSeconds($seconds); (Get-Date) -lt $end; Start-Sleep -Milliseconds 250) {
    $phase = Get-Phase
    if ($phase -in $phases) { return $phase }
  }
  Fail "the updater never got to: $phases"
}
function Publish($release, $version) {
  # The other bash on Windows is WSL's.
  & "$env:ProgramFiles\Git\bin\bash.exe" "$PSScriptRoot/publish.sh".Replace('\', '/') $release.Replace('\', '/') $version $served.Replace('\', '/') | Out-Host
  if ($LASTEXITCODE -ne 0) { Fail "publishing $version" }
}
function Update-Server {
  & $program update | Out-Host
  return $LASTEXITCODE
}

Step 'Install'
if ($hasSetup) {
  $process = Start-Process $setup -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART' -Wait -PassThru
  if ($process.ExitCode -ne 0) { Fail "it didn't install" }
}
else {
  Expand-Archive "$Old\moneymap-server-windows-amd64.zip" "$served\old"
  & "$served\old\moneymap-server.exe" install
  if ($LASTEXITCODE -ne 0) { Fail "it didn't install" }
}
Assert-Version $OldVersion
$service = Get-CimInstance Win32_Service -Filter "Name='MoneyMapUpdater'"
if ($service.StartMode -ne 'Auto') { Fail "an update that's cut off wouldn't go on with the computer" }

Publish $Old $OldVersion
$web = Start-Process python -ArgumentList '-m', 'http.server', 47950, '--bind', '127.0.0.1', '--directory', "`"$served`"" -PassThru -NoNewWindow -RedirectStandardError "$env:TEMP\served.log"
try {
  for ($try = 0; $try -lt 40; $try++) {
    try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:47950/ | Out-Null; break } catch { Start-Sleep -Milliseconds 250 }
  }

  Step 'Stay on the newest version'
  $said = & $program update | Out-String
  Write-Host $said
  if ($said -notmatch 'is the newest') { Fail 'it found another version' }

  Step 'Refuse a release that was changed'
  Publish $New $NewVersion
  Get-ChildItem "$served\download\v$NewVersion" -Include '*.zip', '*.exe' -Recurse | ForEach-Object { Add-Content $_ 'changed' }
  if ((Update-Server) -eq 0) { Fail 'it installed a changed release' }
  Assert-Version $OldVersion

  Step "Go back when the new version doesn't start"
  Publish $Broken $BrokenVersion
  if ((Update-Server) -eq 0) { Fail 'it reported that a broken version works' }
  Wait-Phase 'failed' 600 | Out-Null
  Assert-Version $OldVersion
  & $program status | Out-Host

  Step 'Recover from a power cut during an update'
  Publish $New $NewVersion
  $asking = Start-Process $program -ArgumentList 'update' -PassThru -NoNewWindow
  Wait-Phase 'installing' 300 | Out-Null
  $updater = Get-Process | Where-Object { $_.Path -eq "$folder\updater\run\moneymap-server.exe" }
  if (-not $updater) { Fail "the updater isn't running" }
  taskkill.exe /F /T /PID $updater.Id | Out-Host
  Stop-Process $asking -ErrorAction SilentlyContinue
  # Setup only leaves such a file if it was cut off while writing.
  if ($hasSetup) { New-Item "$folder\is-0123456789.tmp" | Out-Null }
  # The way it starts with the computer. Not with Start-Service, which fails if the service has already ended.
  sc.exe start MoneyMapUpdater | Out-Host
  if ($LASTEXITCODE -ne 0) { Fail "the updater didn't start" }
  Wait-Phase 'updated' 600 | Out-Null
  Assert-Version $NewVersion
  if ($hasSetup -and -not (Test-Path "$folder\moneymap-server-desktop.exe")) { Fail 'the desktop app is gone' }
}
finally { Stop-Process $web }

Step 'Uninstall'
if ($hasSetup) {
  Start-Process "$folder\unins000.exe" -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES' -Wait
  # The uninstaller continues in a copy of itself.
  for ($try = 0; $try -lt 30 -and (Test-Path $folder); $try++) { Start-Sleep 1 }
}
else {
  & $program uninstall
  if ($LASTEXITCODE -ne 0) { Fail "it didn't uninstall" }
}
if (Test-Path $folder) { Fail "$folder still has $(Get-ChildItem $folder)" }
if (Get-Service MoneyMap, MoneyMapUpdater -ErrorAction SilentlyContinue) { Fail 'a service is still there' }
Write-Host 'Everything passed.'
