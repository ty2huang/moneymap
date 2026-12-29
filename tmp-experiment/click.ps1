param([string] $way)
$ErrorActionPreference = 'Continue'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
Add-Type -Namespace Native -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern void mouse_event(uint flags, int x, int y, uint data, UIntPtr extra);
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
[DllImport("user32.dll")] public static extern int GetSystemMetrics(int index);
[DllImport("user32.dll")] public static extern uint GetDpiForSystem();
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr window, System.Text.StringBuilder text, int count);
[DllImport("user32.dll")] public static extern IntPtr GetCapture();
[StructLayout(LayoutKind.Sequential)] public struct Info { public uint size; public uint time; }
[DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref Info info);
'@
$clock = [Diagnostics.Stopwatch]::StartNew()
function Say($text) { Write-Host ("{0,6:n1} {1}" -f $clock.Elapsed.TotalSeconds, $text) }
function Name($id) { "$((Get-Process -Id $id -ErrorAction SilentlyContinue).ProcessName)($id)" }
function Windows { foreach ($w in [Windows.Automation.AutomationElement]::RootElement.FindAll('Children', [Windows.Automation.Condition]::TrueCondition)) { try { $i = $w.Current; "$(Name $i.ProcessId) | $($i.Name) | $($i.ClassName) | $($i.BoundingRectangle)" } catch {} } }
function Front { $h = [Native.Win]::GetForegroundWindow(); [uint32]$p = 0; [void][Native.Win]::GetWindowThreadProcessId($h, [ref]$p); $t = [Text.StringBuilder]::new(200); [void][Native.Win]::GetWindowText($h, $t, 200); "$h $(Name $p) '$t'" }
function At($x, $y) { $e = [Windows.Automation.AutomationElement]::FromPoint([Windows.Point]::new($x, $y)).Current; "$(Name $e.ProcessId) '$($e.Name)'" }
function LastInput { $i = [Native.Win+Info]::new(); $i.size = 8; [void][Native.Win]::GetLastInputInfo([ref]$i); [Environment]::TickCount - $i.time }
$isButton = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Button)
function Try-Box($label, $how) {
  Say "== $label"
  $code = 'Add-Type -AssemblyName System.Windows.Forms; exit [int][Windows.Forms.MessageBox]::Show(''Question'', ''Box'', ''YesNo'')'
  $box = Start-Process "$env:SystemRoot\SysWOW64\WindowsPowerShell\v1.0\powershell.exe" -ArgumentList '-NoProfile', '-WindowStyle', 'Hidden', '-Command', "`"$code`"" -PassThru
  $null = $box.Handle
  $button = $null
  for ($n = 0; $n -lt 100 -and -not $button; $n++) {
    Start-Sleep -Milliseconds 300
    foreach ($w in [Windows.Automation.AutomationElement]::RootElement.FindAll('Children', [Windows.Automation.Condition]::TrueCondition)) {
      try { if ($w.Current.Name -eq 'Box') { foreach ($b in $w.FindAll('Descendants', $isButton)) { if ($b.Current.Name -eq 'Yes') { $button = $b } } } } catch {}
    }
  }
  if (-not $button) { Say 'no box'; Windows | ForEach-Object { Say "  $_" }; return }
  Start-Sleep 1
  Say "front before focus: $(Front)"
  try { $button.SetFocus() } catch { Say "SetFocus: $_" }
  Start-Sleep 1
  $point = $button.GetClickablePoint()
  Say "button $($button.Current.BoundingRectangle) point $point at: $(At $point.X $point.Y) front: $(Front)"
  & $how $button $point
  Say "cursor $([Windows.Forms.Cursor]::Position) at: $(At $point.X $point.Y) front: $(Front) last input $(LastInput) ms ago"
  if ($box.WaitForExit(4000)) { Say "RESULT closed with $($box.ExitCode)" } else { Say "RESULT still open. at: $(At $point.X $point.Y) front: $(Front)"; Stop-Process $box -Force }
}
$mouse = { param($b, $p)
  [Windows.Forms.Cursor]::Position = [Drawing.Point]::new($p.X, $p.Y)
  [Native.Win]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); [Native.Win]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero) }
$slow = { param($b, $p)
  [Windows.Forms.Cursor]::Position = [Drawing.Point]::new($p.X, $p.Y); Start-Sleep -Milliseconds 300
  Say "  moved: $([Windows.Forms.Cursor]::Position)"
  [Native.Win]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 100; [Native.Win]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero) }
$absolute = { param($b, $p)
  $x = [int]($p.X * 65535 / [Native.Win]::GetSystemMetrics(0)); $y = [int]($p.Y * 65535 / [Native.Win]::GetSystemMetrics(1))
  [Native.Win]::mouse_event(0x8001, $x, $y, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 300
  Say "  moved: $([Windows.Forms.Cursor]::Position)"
  [Native.Win]::mouse_event(0x8003, $x, $y, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 100; [Native.Win]::mouse_event(0x8005, $x, $y, 0, [UIntPtr]::Zero) }
$invoke = { param($b, $p) $b.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke() }
Say "mouse present $([Native.Win]::GetSystemMetrics(19)) buttons $([Native.Win]::GetSystemMetrics(43)) swapped $([Native.Win]::GetSystemMetrics(23)) dpi $([Native.Win]::GetDpiForSystem()) $([Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture)"
Windows | ForEach-Object { Say "  $_" }
Get-Process WWAHost -ErrorAction SilentlyContinue | Stop-Process -Force
function Click($x, $y) { [Windows.Forms.Cursor]::Position = [Drawing.Point]::new($x, $y); [Native.Win]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); [Native.Win]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero) }
function Watch($seconds) { $last = ''; for ($n = 0; $n -lt $seconds * 2; $n++) { $now = Front; if ($now -ne $last) { Say "  front: $now"; $last = $now }; Start-Sleep -Milliseconds 500 } }
Say "way: $way"
if ($way -eq 'explorer') { Get-Process explorer | Stop-Process -Force; Watch 40 }
if ($way -eq 'click') { Watch 5; Click 1000 20; Watch 35 }
if ($way -eq 'late click') { Watch 35; Click 1000 20; Watch 10 }
if ($way -eq 'escape') { Watch 5; [Windows.Forms.SendKeys]::SendWait('{ESC}'); Watch 35 }
if ($way -eq 'nothing') { Watch 40 }
Say 'now'; Windows | ForEach-Object { Say "  $_" }
foreach ($n in 1..3) { Try-Box "mouse as in the test $n" $mouse }
