# Installs, updates and uninstalls MoneyMap Server with its setup program, for real. Needs administrator rights.
param(
  [Parameter(Mandatory)] [string] $Old, [Parameter(Mandatory)] [string] $OldVersion,
  [Parameter(Mandatory)] [string] $New, [Parameter(Mandatory)] [string] $NewVersion
)
$ErrorActionPreference = 'Stop'

$folder = "$env:ProgramFiles\MoneyMap"
$shortcut = "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\MoneyMap Server.lnk"
$key = "$env:ProgramData\MoneyMap\server-key.pem"
$run = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run'
$log = "$env:TEMP\moneymap-setup.log"

function Step($text) { Write-Host "== $text" }
function Fail($text) {
  if (Test-Path $log) { Get-Content $log -Tail 60 | Write-Host }
  throw "FAILED: $text"
}

function Invoke-Silently($program) {
  $process = Start-Process $program -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=`"$log`"" -Wait -PassThru
  if ($process.ExitCode -ne 0) { Fail "$program ended with $($process.ExitCode)" }
}
function Get-RunningVersion {
  try { (Invoke-RestMethod http://127.0.0.1:47821/healthz -TimeoutSec 3).version } catch { $null }
}
function Assert-Installed($version) {
  $got = Get-RunningVersion
  if ($got -ne $version) { Fail "the running server is version $got, not $version" }
  foreach ($file in "$folder\moneymap-server.exe", "$folder\moneymap-server-desktop.exe", $shortcut) {
    if (-not (Test-Path $file)) { Fail "$file is missing" }
  }
  $command = (Get-ItemProperty $run).'MoneyMap Server'
  if ($command -ne "`"$folder\moneymap-server-desktop.exe`" -tray") { Fail "Windows runs this when someone signs in: $command" }
}
function Open-DesktopApp([string[]] $options = @()) {
  $app = [Diagnostics.Process]::Start("$folder\moneymap-server-desktop.exe", $options)
  Start-Sleep 10
  if ($app.HasExited) { Fail 'the desktop app closed by itself' }
  return $app
}

Step 'Install'
Invoke-Silently $Old
Assert-Installed $OldVersion
$before = (Get-FileHash $key).Hash

Step 'Update while only the icon in the taskbar is there'
$app = Open-DesktopApp '-tray'
if ($app.MainWindowHandle -ne 0) { Fail 'it opened a window' }
Invoke-Silently $New
if (-not $app.WaitForExit(60000)) { Fail 'the old desktop app is still running' }
for ($try = 0; $try -lt 30 -and -not ($next = Get-Process moneymap-server-desktop -ErrorAction SilentlyContinue); $try++) { Start-Sleep 1 }
Start-Sleep 5
if (-not $next -or $next.HasExited) { Fail "the new desktop app didn't take its place" }
Stop-Process $next
Invoke-Silently $Old
Assert-Installed $OldVersion

Step 'Update while the desktop app is open'
$app = Open-DesktopApp
Invoke-Silently $New
Assert-Installed $NewVersion
if ($app.HasExited) { Fail 'the update closed the desktop app' }
# Only one can be open.
Stop-Process $app
if ((Get-FileHash $key).Hash -ne $before) { Fail "the update lost the server's key" }

Step 'Say why it could not install'
& "$folder\moneymap-server.exe" uninstall
$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 47821)
$listener.Start()
$process = Start-Process $New -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=`"$log`"" -Wait -PassThru
$listener.Stop()
if ($process.ExitCode -eq 0) { Fail 'it installed although another program uses its address' }
if (-not (Select-String -Quiet 'another program is using' $log)) { Fail "it didn't say what was wrong" }
Invoke-Silently $New
Assert-Installed $NewVersion

Step 'Uninstall while the desktop app is open'
Open-DesktopApp | Out-Null
Invoke-Silently "$folder\unins000.exe"
# The uninstaller continues in a copy of itself.
for ($try = 0; $try -lt 30 -and (Test-Path $folder); $try++) { Start-Sleep 1 }
if (Test-Path $folder) { Fail "$folder still has $(Get-ChildItem $folder)" }
if (Test-Path $shortcut) { Fail 'the shortcut is still there' }
if ((Get-ItemProperty $run).'MoneyMap Server') { Fail 'Windows still runs it when someone signs in' }
if (Get-Service MoneyMap -ErrorAction SilentlyContinue) { Fail 'the service is still there' }
if (Get-RunningVersion) { Fail 'the server is still running' }
if ((Get-FileHash $key).Hash -ne $before) { Fail 'uninstalling removed the records' }
Write-Host 'Everything passed.'
