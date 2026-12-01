; BG Sim installer (Inno Setup 6). Built by tools\make-dist-win.ps1:
;   ISCC /DAppDir=<dist\BG-Sim> /DOutDir=<dist> bgsim-setup.iss
; Per-user install (no admin rights) to %LOCALAPPDATA%\Programs\BG Sim. Shortcuts run the signed node.exe with
; src\launcher.js, so the installed program also works with Smart App Control (setup.exe itself is unsigned).
#ifndef AppDir
  #define AppDir "..\dist\BG-Sim"
#endif
#ifndef AppVer
  #define AppVer "0.2.1"
#endif
#ifndef OutDir
  #define OutDir "..\dist"
#endif

[Setup]
AppId={{6F1D2A7C-3B9E-4C51-9A0D-B6517E000001}
AppName=BG Sim
AppVersion={#AppVer}
AppVerName=BG Sim {#AppVer}
AppPublisher=BG Sim
DefaultDirName={localappdata}\Programs\BG Sim
DefaultGroupName=BG Sim
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir={#OutDir}
OutputBaseFilename=BG-Sim-setup
SetupIconFile={#AppDir}\bgsim.ico
UninstallDisplayIcon={app}\bgsim.ico
Compression=lzma2/max
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
WizardStyle=modern
CloseApplications=no

[Languages]
Name: "uk"; MessagesFile: "compiler:Languages\Ukrainian.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "{#AppDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\BG Sim"; Filename: "{app}\runtime\node.exe"; Parameters: """{app}\src\launcher.js"""; WorkingDir: "{app}"; IconFilename: "{app}\bgsim.ico"; Flags: runminimized
Name: "{group}\BG Sim — README"; Filename: "{app}\README.txt"
Name: "{autodesktop}\BG Sim"; Filename: "{app}\runtime\node.exe"; Parameters: """{app}\src\launcher.js"""; WorkingDir: "{app}"; IconFilename: "{app}\bgsim.ico"; Flags: runminimized; Tasks: desktopicon

[Run]
Filename: "{app}\runtime\node.exe"; Parameters: """{app}\src\launcher.js"""; WorkingDir: "{app}"; Description: "{cm:LaunchProgram,BG Sim}"; Flags: postinstall nowait skipifsilent runminimized

[UninstallRun]
; stop a running BG Sim before its files are removed
Filename: "{app}\runtime\node.exe"; Parameters: """{app}\src\launcher.js"" --quit"; WorkingDir: "{app}"; Flags: runhidden waituntilterminated; RunOnceId: "QuitBgSim"
