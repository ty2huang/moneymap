; The setup program for Windows, with the server and its desktop app. Built with Inno Setup:
;   ISCC /DVersion=1.2.3 /DServer=<moneymap-server.exe> /DDesktop=<moneymap-server-desktop.exe> /O<folder> setup.iss
; A version like 1.2.3-staging.4 makes it the one for MoneyMap Server (Staging), which can be installed beside the real one.
; Most of these are also in apps/server/internal/edition. Windows recognises an installed copy by its AppId, so that must
; never change.
#if Pos("-staging.", Version)
  #define Name "MoneyMap Server (Staging)"
  #define AppId "{{1C47E9D9-EAC1-4D1E-BA69-36EC191B046A}"
  #define Folder "MoneyMap Staging"
  #define ServerExe "moneymap-server-staging.exe"
  #define DesktopExe "moneymap-server-staging-desktop.exe"
  #define SetupName "MoneyMap-Server-Staging-Setup"
  #define Icon "staging\icon.ico"
#else
  #define Name "MoneyMap Server"
  #define AppId "{{6C0E3B52-1B0A-4B7C-9A5E-3D1C5B0F7A44}"
  #define Folder "MoneyMap"
  #define ServerExe "moneymap-server.exe"
  #define DesktopExe "moneymap-server-desktop.exe"
  #define SetupName "MoneyMap-Server-Setup"
  #define Icon "icon.ico"
#endif

[Setup]
AppId={#AppId}
AppName={#Name}
AppVersion={#Version}
AppPublisher=MoneyMap
AppPublisherURL=https://github.com/ty2huang/moneymap
; Windows only has numbers here.
VersionInfoVersion={#StringChange(Version, "-staging.", ".")}
SetupIconFile=..\..\apps\server\desktop\packaging\{#Icon}
UninstallDisplayIcon={app}\{#DesktopExe}
UninstallDisplayName={#Name}
; moneymap-server install always uses this folder.
DefaultDirName={autopf}\{#Folder}
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=admin
MinVersion=10.0
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
WizardStyle=modern
OutputBaseFilename={#SetupName}

[Dirs]
; The server makes it first, and Setup only removes folders that it made itself, unless told to.
Name: "{app}"; Flags: uninsalwaysuninstall

[Files]
; The server installs itself, the same way as without this setup program. See PrepareToInstall.
Source: "{#Server}"; DestName: "moneymap-server.exe"; Flags: dontcopy
Source: "{#Desktop}"; DestName: "{#DesktopExe}"; DestDir: "{app}"; Flags: ignoreversion

[UninstallDelete]
; See MoveDesktopAway.
Type: files; Name: "{app}\{#DesktopExe}.old*"

[Icons]
Name: "{autoprograms}\{#Name}"; Filename: "{app}\{#DesktopExe}"

[Registry]
; The app's icon in the taskbar, for everyone who signs in. Each person can hide it.
Root: HKLM64; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "{#Name}"; ValueData: """{app}\{#DesktopExe}"" -tray"; Flags: uninsdeletevalue

[Run]
Filename: "{app}\{#DesktopExe}"; Parameters: "-tray"; Flags: nowait skipifsilent runasoriginaluser
Filename: "{app}\{#DesktopExe}"; Description: "Open {#Name} and connect it to your household"; Flags: postinstall nowait skipifsilent runasoriginaluser

[Code]
const
  WebViewClient = 'Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  // Microsoft's small installer: https://learn.microsoft.com/microsoft-edge/webview2/concepts/distribution
  WebViewInstaller = 'https://go.microsoft.com/fwlink/p/?LinkId=2124703';

function RunServer(Exe, Command: String): String;
var
  Code: Integer;
  Output: TExecOutput;
begin
  Result := '';
  if not ExecAndCaptureOutput(Exe, Command, '', SW_SHOWNORMAL, ewWaitUntilTerminated, Code, Output) then
    Result := SysErrorMessage(Code)
  else if Code <> 0 then
    Result := StringJoin(#13#10, Output.StdErr);
end;

function HasWebView: Boolean;
var
  Version: String;
begin
  Result :=
    (RegQueryStringValue(HKLM32, 'SOFTWARE\' + WebViewClient, 'pv', Version) or
     RegQueryStringValue(HKCU, 'Software\' + WebViewClient, 'pv', Version)) and
    (Version <> '') and (Version <> '0.0.0.0');
end;

// The desktop app shows its window with WebView2. Windows 11 has it, and so do most Windows 10 computers.
procedure InstallWebView;
var
  Code: Integer;
begin
  try
    DownloadTemporaryFile(WebViewInstaller, 'webview2.exe', '', nil);
    if Exec(ExpandConstant('{tmp}\webview2.exe'), '/silent /install', '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0) then
      exit;
  except
    Log(GetExceptionMessage);
  end;
  SuppressibleMsgBox('The server will work, but its desktop app needs Microsoft Edge WebView2, which couldn''t be installed. ' +
    'You can get it from https://developer.microsoft.com/microsoft-edge/webview2.', mbInformation, MB_OK, IDOK);
end;

// It has nothing to save.
procedure CloseDesktop;
var
  Code: Integer;
begin
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM {#DesktopExe}', '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

var
  Desktop, OldDesktop: String;

// Windows won't replace a program that's open, but lets it be moved. An app that's open during an automatic update keeps
// working until it's closed.
function MoveDesktopAway: Boolean;
var
  Found: TFindRec;
  Number: Integer;
begin
  // Otherwise the old one would come up when Setup opens the new one.
  if not WizardSilent then CloseDesktop;
  Desktop := ExpandConstant('{app}\{#DesktopExe}');
  if FindFirst(Desktop + '.old*', Found) then begin
    try
      repeat
        // Fails if that one is still open.
        DeleteFile(ExpandConstant('{app}\') + Found.Name);
      until not FindNext(Found);
    finally
      FindClose(Found);
    end;
  end;
  Number := 1;
  while FileExists(Desktop + '.old' + IntToStr(Number)) do Number := Number + 1;
  OldDesktop := Desktop + '.old' + IntToStr(Number);
  Result := not FileExists(Desktop) or RenameFile(Desktop, OldDesktop);
end;

// Setup stops before it changes anything else if this returns an error.
function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  ExtractTemporaryFile('moneymap-server.exe');
  Result := RunServer(ExpandConstant('{tmp}\moneymap-server.exe'), 'install');
  if Result <> '' then exit;
  if not HasWebView then InstallWebView;
  if not MoveDesktopAway then
    Result := 'The old desktop app couldn''t be replaced. Restart the computer and run Setup again.';
end;

// Without this, a Setup that was cancelled or failed while it copied files would leave no desktop app.
procedure DeinitializeSetup;
begin
  if (OldDesktop <> '') and not FileExists(Desktop) and FileExists(OldDesktop) and not RenameFile(OldDesktop, Desktop) then
    Log('The old desktop app couldn''t be put back.');
end;

procedure CurUninstallStepChanged(Step: TUninstallStep);
var
  Server, Problem: String;
begin
  if Step <> usUninstall then exit;
  // Windows won't delete the desktop app while it's open.
  CloseDesktop;
  Server := ExpandConstant('{app}\{#ServerExe}');
  if not FileExists(Server) then exit;
  Problem := RunServer(Server, 'uninstall');
  if Problem <> '' then begin
    SuppressibleMsgBox('The server couldn''t be uninstalled:' #13#10 + Problem, mbError, MB_OK, IDOK);
    Abort;
  end;
end;
