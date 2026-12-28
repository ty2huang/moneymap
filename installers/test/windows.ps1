# Installs, updates and uninstalls MoneyMap Server for real. Needs administrator rights.
param(
  [Parameter(Mandatory)] [string] $Old, [Parameter(Mandatory)] [string] $OldVersion,
  [Parameter(Mandatory)] [string] $New, [Parameter(Mandatory)] [string] $NewVersion
)
$ErrorActionPreference = 'Stop'

$program = "$env:ProgramFiles\MoneyMap\moneymap-server.exe"
$data = "$env:ProgramData\MoneyMap"
$key = "$data\server-key.pem"
$port = 47900

function Step($text) { Write-Host "== $text" }
function Fail($text) {
  if (Test-Path "$data\logs\server.log") { Get-Content "$data\logs\server.log" -Tail 50 | Write-Host }
  throw "FAILED: $text"
}

# Windows PowerShell can't download from file:// addresses, and it's what most people have, so this serves the folder.
function Install($folder) {
  $server = Start-Process python -ArgumentList '-m', 'http.server', $port, '--bind', '127.0.0.1', '--directory', "`"$folder`"" -PassThru -NoNewWindow -RedirectStandardError "$env:TEMP\downloads.log"
  try {
    $env:MONEYMAP_DOWNLOADS = "http://127.0.0.1:$port"
    for ($try = 0; $try -lt 40; $try++) {
      try { Invoke-WebRequest -UseBasicParsing "$env:MONEYMAP_DOWNLOADS/SHA256SUMS" | Out-Null; break } catch { Start-Sleep -Milliseconds 250 }
    }
    powershell.exe -NoProfile -Command "irm $env:MONEYMAP_DOWNLOADS/install.ps1 | iex" | Out-Host
    return $LASTEXITCODE
  }
  finally {
    Stop-Process $server
    $server.WaitForExit()
  }
}

function Get-RunningVersion {
  try { (Invoke-RestMethod http://127.0.0.1:47821/healthz -TimeoutSec 3).version } catch { $null }
}
function Assert-Version($version) {
  $got = Get-RunningVersion
  if ($got -ne $version) { Fail "the running server is version $got, not $version" }
  if ((& $program version) -ne $version) { Fail "the installed program isn't version $version" }
}
function Test-OnSearchPath {
  [Environment]::GetEnvironmentVariable('Path', 'Machine').Split(';') -contains "$env:ProgramFiles\MoneyMap"
}

# Runs a command the way an administrator's programs run until they accept Windows' prompt, and returns what it printed.
function Invoke-NotElevated($command) {
  $folder = Join-Path $env:TEMP "moneymap-$([Guid]::NewGuid())"
  New-Item -ItemType Directory $folder | Out-Null
  "@echo off`r`nwhoami /groups > `"$folder\groups.txt`"`r`n$command > `"$folder\said.txt`" 2>&1`r`necho done > `"$folder\done.txt`"" |
    Set-Content -Encoding ascii "$folder\run.cmd"
  runas.exe /trustlevel:0x20000 /machine:amd64 "$folder\run.cmd" | Out-Host
  for ($try = 0; $try -lt 60 -and -not (Test-Path "$folder\done.txt"); $try++) { Start-Sleep -Milliseconds 500 }
  if (-not (Test-Path "$folder\done.txt")) { Fail "Windows didn't run $command" }
  if (-not (Select-String -Quiet 'S-1-5-32-544.*deny only' "$folder\groups.txt")) { Fail 'the command was elevated' }
  Get-Content -Raw "$folder\said.txt"
}

Step 'Install'
if ((Install $Old) -ne 0) { Fail "it didn't install" }
Assert-Version $OldVersion
$service = Get-CimInstance Win32_Service -Filter "Name='MoneyMap'"
if ($service.StartMode -ne 'Auto') { Fail "it won't start with the computer" }
if ($service.StartName -ne 'NT SERVICE\MoneyMap') { Fail "it runs as $($service.StartName)" }
if (-not (Test-OnSearchPath)) { Fail "terminals won't find the command" }
$before = (Get-FileHash $key).Hash

Step 'Choose where backups go'
# Only this person can open it, so the command has to give the service access.
$backups = Join-Path $env:USERPROFILE 'MoneyMap backups'
New-Item -ItemType Directory $backups | Out-Null
if ((Get-Acl $backups).Access.IdentityReference -contains 'NT SERVICE\MoneyMap') { Fail 'the service had access already' }
$said = Invoke-NotElevated "`"$program`" backup folder `"$backups`""
Write-Host $said
if ($said -notmatch [regex]::Escape("Backup folder: $backups")) { Fail "it couldn't use a folder of the person's own" }
if (-not (Get-Content (Join-Path $backups 'About these MoneyMap backups.txt'))) { Fail "it didn't use the folder" }
& $program backup schedule friday 22
if ($LASTEXITCODE -ne 0) { Fail "it couldn't change the schedule" }

Step 'Keep the recovery key from people who are not administrators'
$password = "Aa1!$([Guid]::NewGuid())"
New-LocalUser mm-visitor -Password (ConvertTo-SecureString $password -AsPlainText -Force) | Out-Null
Add-LocalGroupMember -SID S-1-5-32-545 -Member mm-visitor
try {
  $visitor = New-Object PSCredential mm-visitor, (ConvertTo-SecureString $password -AsPlainText -Force)
  $said = "$env:TEMP\visitor.txt"
  $try = Start-Process $program -ArgumentList 'backup', 'key' -Credential $visitor -WorkingDirectory $env:SystemRoot -RedirectStandardError $said -RedirectStandardOutput "$said.out" -LoadUserProfile -PassThru -Wait
  Get-Content $said, "$said.out" | Write-Host
  if ($try.ExitCode -eq 0) { Fail 'a visitor got the recovery key' }
  if (-not (Select-String -Quiet 'only administrators' $said)) { Fail 'the visitor was not told why' }
  # Everyone may do this one.
  $try = Start-Process $program -ArgumentList 'start' -Credential $visitor -WorkingDirectory $env:SystemRoot -RedirectStandardError $said -RedirectStandardOutput "$said.out" -LoadUserProfile -PassThru -Wait
  Get-Content $said, "$said.out" | Write-Host
  if ($try.ExitCode -ne 0) { Fail "a visitor couldn't start the server" }
}
finally { Remove-LocalUser mm-visitor }

Step 'Restart after a crash'
Stop-Process -Id $service.ProcessId -Force
for ($try = 0; $try -lt 30 -and -not (Get-RunningVersion); $try++) { Start-Sleep 1 }
Assert-Version $OldVersion

Step 'Stop and start'
Write-Host (Invoke-NotElevated "`"$program`" stop")
# Longer than Windows waits before it restarts a server that crashed.
Start-Sleep 8
if ((Get-Service MoneyMap).Status -ne 'Stopped' -or (Get-RunningVersion)) { Fail "it didn't stay stopped" }
$said = Invoke-NotElevated "`"$program`" status"
if ($said -notmatch 'moneymap-server start') { Fail "it didn't say how to start it: $said" }
Write-Host (Invoke-NotElevated "`"$program`" start")
Assert-Version $OldVersion

Step 'Refuse a damaged download'
$damaged = Join-Path $env:TEMP "damaged-$([Guid]::NewGuid())"
Copy-Item -Recurse $New $damaged
Add-Content "$damaged\moneymap-server-windows-amd64.zip" 'damaged'
if ((Install $damaged) -eq 0) { Fail 'it installed a damaged download' }
Assert-Version $OldVersion

Step 'Update'
if ((Install $New) -ne 0) { Fail "it didn't update" }
Assert-Version $NewVersion
if ((Get-FileHash $key).Hash -ne $before) { Fail "the update lost the server's key" }
if (-not (Select-String -Quiet -SimpleMatch 'MoneyMap backups' "$data\backup-settings.json")) { Fail 'the update lost the backup folder' }

Step 'Uninstall with the installed program'
& $program uninstall
if ($LASTEXITCODE -ne 0) { Fail "it didn't uninstall" }
if (Test-Path "$env:ProgramFiles\MoneyMap") { Fail 'the program is still there' }
if (Get-Service MoneyMap -ErrorAction SilentlyContinue) { Fail 'the service is still there' }
if (Get-RunningVersion) { Fail 'the server is still running' }
if (Test-OnSearchPath) { Fail 'the command is still on the search path' }
if ((Get-FileHash $key).Hash -ne $before) { Fail 'uninstalling removed the records' }

Step 'Leave nothing behind when it cannot install'
Rename-Item $data "$data-kept"
New-Item -ItemType Directory $data | Out-Null
# The server refuses a folder that belongs to people who aren't administrators.
icacls.exe $data /setowner '*S-1-5-32-545' | Out-Host
if ($LASTEXITCODE -ne 0) { Fail "the folder's owner didn't change" }
if ((Install $New) -eq 0) { Fail "it used a folder that isn't its own" }
if (Test-Path "$env:ProgramFiles\MoneyMap") { Fail 'the program was left behind' }
if (Get-Service MoneyMap -ErrorAction SilentlyContinue) { Fail 'the service was left behind' }
Remove-Item $data
Rename-Item "$data-kept" $data

Step 'Install again, with the records that were kept'
if ((Install $New) -ne 0) { Fail "it didn't install again" }
Assert-Version $NewVersion
if ((Get-FileHash $key).Hash -ne $before) { Fail 'installing again replaced the records' }

Step 'Uninstall and delete everything'
function Assert-NothingChanged {
  Assert-Version $NewVersion
  if ((Get-FileHash $key).Hash -ne $before) { Fail 'it deleted something' }
}
& $program uninstall --delete-data --dry-run
if ($LASTEXITCODE -ne 0) { Fail "it didn't say what it would delete" }
Assert-NothingChanged
'no' | & $program uninstall --delete-data
if ($LASTEXITCODE -eq 0) { Fail 'it uninstalled without a yes' }
Assert-NothingChanged
'delete' | & $program uninstall --delete-data
if ($LASTEXITCODE -ne 0) { Fail "it didn't uninstall" }
if (Test-Path $data) { Fail "$data still has $(Get-ChildItem $data)" }
if (Test-Path "$env:ProgramFiles\MoneyMap") { Fail 'the program is still there' }
if (Get-Service MoneyMap -ErrorAction SilentlyContinue) { Fail 'the service is still there' }
if (-not (Get-Content (Join-Path $backups 'About these MoneyMap backups.txt'))) { Fail 'it deleted the chosen backup folder' }
Write-Host 'Everything passed.'
