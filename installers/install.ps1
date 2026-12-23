# Installs MoneyMap Server on Windows, or updates it. Run this in a terminal opened with "Run as administrator":
#   irm https://github.com/ty2huang/moneymap/releases/latest/download/install.ps1 | iex

# Run with iex, this shares the terminal's variables, and "exit" would close it.
& {
  $ErrorActionPreference = 'Stop'
  # Windows PowerShell downloads many times slower while it shows progress.
  $ProgressPreference = 'SilentlyContinue'
  # Older Windows 10 versions don't offer TLS 1.2 by themselves, and GitHub needs it.
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  # The tests set MONEYMAP_DOWNLOADS to try a release before it's published.
  $downloads = $env:MONEYMAP_DOWNLOADS
  if (-not $downloads) { $downloads = 'https://github.com/ty2huang/moneymap/releases/latest/download' }

  $me = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
  if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'MoneyMap Server needs administrator rights to install. Right-click the Start button, choose "Terminal (Admin)" or "PowerShell (Admin)", and run this there.'
  }

  $file = 'moneymap-server-windows-amd64.zip'
  $folder = Join-Path ([IO.Path]::GetTempPath()) "moneymap-$([Guid]::NewGuid())"
  New-Item -ItemType Directory $folder | Out-Null
  try {
    Write-Host 'Downloading MoneyMap Server...'
    foreach ($name in $file, 'SHA256SUMS') {
      Invoke-WebRequest -UseBasicParsing "$downloads/$name" -OutFile (Join-Path $folder $name)
    }
    $zip = Join-Path $folder $file
    $line = Get-Content (Join-Path $folder 'SHA256SUMS') | Where-Object { $_.EndsWith("  $file") }
    if (-not $line -or $line.Split(' ')[0] -ne (Get-FileHash $zip -Algorithm SHA256).Hash) {
      throw "The download doesn't match its checksum, so nothing was installed. Try again in a few minutes."
    }

    Expand-Archive $zip $folder
    & (Join-Path $folder 'moneymap-server.exe') install
    if ($LASTEXITCODE -ne 0) { throw "MoneyMap Server wasn't installed. The reason is above." }
  }
  finally {
    # Windows can keep a program's file open for a moment after it ends.
    for ($try = 0; (Test-Path $folder) -and $try -lt 20; $try++) {
      if ($try) { Start-Sleep -Milliseconds 500 }
      Remove-Item -Recurse -Force $folder -ErrorAction SilentlyContinue
    }
  }
}
