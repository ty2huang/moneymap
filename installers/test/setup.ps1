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

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
Add-Type -Namespace Native -Name Mouse -MemberDefinition '[DllImport("user32.dll")] public static extern void mouse_event(uint flags, int x, int y, uint data, UIntPtr extra);'
function Get-Uninstaller { Get-Process unins000, _unins*, _iu* -ErrorAction SilentlyContinue }
function Wait-Button($name) {
  $isButton = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Button)
  for ($end = (Get-Date).AddSeconds(60); (Get-Date) -lt $end; Start-Sleep -Milliseconds 300) {
    $processes = (Get-Uninstaller).Id
    foreach ($window in [Windows.Automation.AutomationElement]::RootElement.FindAll('Children', [Windows.Automation.Condition]::TrueCondition)) {
      try {
        if ($window.Current.ProcessId -notin $processes) { continue }
        foreach ($button in $window.FindAll('Descendants', $isButton)) {
          # Big buttons also have a second line.
          if ($button.Current.Name -like "$name*") { return $button }
        }
      }
      catch [Windows.Automation.ElementNotAvailableException] { <# The window just closed. #> }
    }
  }
  Save-Screen 'missing'
  Fail "the uninstaller has no button $name"
}
function Save-Screen($name) {
  $screen = [Windows.Forms.Screen]::PrimaryScreen.Bounds
  $picture = [Drawing.Bitmap]::new($screen.Width, $screen.Height)
  [Drawing.Graphics]::FromImage($picture).CopyFromScreen(0, 0, 0, 0, $picture.Size)
  New-Item -ItemType Directory -Force screenshots | Out-Null
  $picture.Save("$PWD\screenshots\$name.png")
}
function Get-Window($element) {
  $walker = [Windows.Automation.TreeWalker]::ControlViewWalker
  while (($parent = $walker.GetParent($element)) -and $parent -ne [Windows.Automation.AutomationElement]::RootElement) { $element = $parent }
  return $element
}
function Get-Cover($button) {
  $area = (Get-Window $button).Current.BoundingRectangle
  $processes = (Get-Uninstaller).Id
  # The edges are left out, because Windows counts the shadow as part of the window.
  foreach ($x in 0.1, 0.5, 0.9) {
    foreach ($y in 0.1, 0.5, 0.9) {
      $point = [Windows.Point]::new($area.X + $x * $area.Width, $area.Y + $y * $area.Height)
      $top = [Windows.Automation.AutomationElement]::FromPoint($point)
      if ($top.Current.ProcessId -notin $processes) { return $top }
    }
  }
}
function Get-Program($element) { (Get-Process -Id $element.Current.ProcessId -ErrorAction SilentlyContinue).ProcessName }
# With the mouse, because Windows decides by that which window may come to the front.
function Push-Button($name, $picture) {
  $button = Wait-Button $name
  Start-Sleep 1
  if ($picture) { Save-Screen $picture }
  $cover = Get-Cover $button
  # GitHub's Windows 11 for ARM asks in a terminal to update WSL, some time after its setup screen was closed.
  # https://github.com/actions/runner-images/issues/14264
  if ($cover -and (Get-Program $cover) -eq 'WindowsTerminal') {
    $pattern = (Get-Window $cover).GetCurrentPattern([Windows.Automation.WindowPattern]::Pattern)
    $pattern.SetWindowVisualState([Windows.Automation.WindowVisualState]::Minimized)
    Start-Sleep 1
    $cover = Get-Cover $button
  }
  if ($cover) {
    Save-Screen 'covered'
    Fail "$(Get-Program $cover) with '$($cover.Current.Name)' covers the question with the button $name"
  }
  $point = $button.GetClickablePoint()
  [Windows.Forms.Cursor]::Position = [Drawing.Point]::new($point.X, $point.Y)
  [Native.Mouse]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero) # Left button down
  [Native.Mouse]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero) # Left button up
}
function Open-Uninstaller {
  Start-Process "$folder\unins000.exe" -ArgumentList "/LOG=`"$log`""
  # Windows brings it to the front when a person opens it, but not when a script does.
  $button = Wait-Button 'Yes'
  Start-Sleep 1
  $button.SetFocus()
  Push-Button 'Yes'
}
function Wait-Closed {
  for ($end = (Get-Date).AddSeconds(60); (Get-Date) -lt $end; Start-Sleep -Milliseconds 300) {
    if (-not (Get-Uninstaller)) { return }
  }
  Save-Screen 'open'
  Fail 'the uninstaller is still open'
}

# GitHub's Windows 11 for ARM starts with a setup screen that takes every click, even on windows in front of it. Once
# that's closed, Windows opens its search, which takes the first one.
# https://github.com/actions/runner-images/issues/14069
if ($setup = Get-Process WWAHost -ErrorAction SilentlyContinue) {
  Stop-Process $setup -Force
  Start-Sleep 10
  [Windows.Forms.SendKeys]::SendWait('{ESC}')
}

Step 'Uninstall by hand, but cancel'
$appFolder = "$env:LOCALAPPDATA\MoneyMap Server"
Invoke-Silently $New
$oldNote = "$env:APPDATA\MoneyMap Server\tray-hidden"
New-Item -ItemType File -Force $oldNote | Out-Null
$app = [Diagnostics.Process]::Start("$folder\moneymap-server-desktop.exe", '-tray')
if (-not $app.WaitForExit(30000)) { Fail "the desktop app doesn't keep that its icon is hidden in $appFolder" }
if ((Test-Path $oldNote) -or -not (Test-Path "$appFolder\tray-hidden")) { Fail "the old tray setting didn't move" }
Open-Uninstaller
Push-Button 'Cancel' 'choice'
Wait-Closed
Assert-Installed $NewVersion

Step 'Uninstall by hand, and keep the records'
Open-Uninstaller
Push-Button 'Delete them too'
Push-Button 'Go back'
Push-Button 'Keep them on this computer'
Push-Button 'OK'
Wait-Closed
if (Test-Path $folder) { Fail "$folder still has $(Get-ChildItem $folder)" }
if ((Get-FileHash $key).Hash -ne $before) { Fail 'uninstalling removed the records' }

Step 'Uninstall by hand, and delete everything'
Invoke-Silently $New
Assert-Installed $NewVersion
if ((Get-FileHash $key).Hash -ne $before) { Fail 'installing again replaced the records' }
Open-DesktopApp | Out-Null
# The warning says more if there are records.
New-Item -ItemType File "$env:ProgramData\MoneyMap\household-1b4e28ba-2fa1-41d2-883f-0016d3cca427.db" | Out-Null
if (-not (Test-Path "$appFolder\EBWebView")) { Fail "the desktop app doesn't use $appFolder" }
Open-Uninstaller
Push-Button 'Delete them too'
Push-Button 'Go back'
Push-Button 'Delete them too'
Push-Button 'Uninstall and delete everything' 'warning'
Push-Button 'OK'
Wait-Closed
foreach ($left in $folder, "$env:ProgramData\MoneyMap", $appFolder, "$env:APPDATA\MoneyMap Server") {
  if (Test-Path $left) { Fail "$left still has $(Get-ChildItem $left)" }
}
if (Get-Service MoneyMap* -ErrorAction SilentlyContinue) { Fail 'a service is still there' }
Write-Host 'Everything passed.'
