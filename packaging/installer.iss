; The Windows installer: for one person, without admin rights. packaging/download.mjs calls it with the version and folders.
[Setup]
AppId=StockDesk
AppName=Stock Desk
AppVersion={#Version}
AppVerName=Stock Desk
VersionInfoVersion={#Version}
DefaultDirName={localappdata}\Programs\Stock Desk
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
DisableWelcomePage=yes
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
WizardStyle=modern
SetupIconFile=icon\icon.ico
UninstallDisplayIcon={app}\Stock Desk.exe
UninstallDisplayName=Stock Desk
Compression=lzma2/max
SolidCompression=yes
CloseApplications=force
RestartApplications=no
OutputDir=dist
OutputBaseFilename=Stock-Desk-Windows

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktop"; Description: "Put it on the desktop too"

[InstallDelete]
; Files that a newer version no longer has.
Type: filesandordirs; Name: "{app}\resources"

[Files]
Source: "{#Folder}\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Icons]
Name: "{userprograms}\Stock Desk"; Filename: "{app}\Stock Desk.exe"
Name: "{userdesktop}\Stock Desk"; Filename: "{app}\Stock Desk.exe"; Tasks: desktop

[Run]
Filename: "{app}\Stock Desk.exe"; Description: "Open Stock Desk"; Flags: nowait postinstall skipifsilent

[Code]
{ The app that runs may be a newer version beside the installed one, which holds none of the installed files. }
procedure EndApp;
var Code: Integer;
begin
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/IM "Stock Desk.exe"', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Sleep(2000);
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /T /IM "Stock Desk.exe"', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Sleep(500);
end;

procedure CurUninstallStepChanged(Step: TUninstallStep);
var Mine: String;
begin
  Mine := ExpandConstant('{userappdata}\Stock Desk');
  if Step = usUninstall then EndApp;
  if (Step = usPostUninstall) and DirExists(Mine) then begin
    { Newer versions that it fetched. Nothing of the person's is in there. }
    DelTree(Mine + '\versions', True, True, True);
    if SuppressibleMsgBox('Stock Desk is removed. Delete your lists, notes and the downloaded prices as well?' + #13#10 + #13#10 + 'Choose No to find them again if you install it another time.', mbConfirmation, MB_YESNO or MB_DEFBUTTON2, IDNO) = IDYES then
      DelTree(Mine, True, True, True);
  end;
end;
