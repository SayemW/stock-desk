// The first download as a stranger has it: marked as coming from the internet, unpacked by the system's own means and
// opened by a double click. Takes pictures of what the system says. Nothing is clicked: node packaging/stranger.mjs ZIP
import {execFileSync, spawnSync} from 'node:child_process';
import {copyFileSync, existsSync, mkdirSync} from 'node:fs';
import {homedir} from 'node:os';
import {basename, join, resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';

const mac=process.platform==='darwin', out=resolve('pictures'), downloads=join(homedir(),'Downloads'), zip=join(downloads,basename(process.argv[2]));
mkdirSync(out,{recursive:true}); mkdirSync(downloads,{recursive:true});
copyFileSync(process.argv[2],zip);
const say=(command,...args)=>{ const {stdout,stderr,status}=spawnSync(command,args,{encoding:'utf8',timeout:60000}); console.log('$',command,args.join(' ').slice(0,200),'->',status,'\n'+(stdout+stderr).trim().slice(0,1500)); };
const ps=text=>say('powershell','-NoProfile','-Command',text);
async function picture(name) {
  const file=join(out,`${name}.png`);
  if(mac) say('screencapture','-x',file);
  else ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $p=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($p).CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $p.Save('${file}')`);
}
if(mac) {
  say('sw_vers');
  execFileSync('xattr',['-w','com.apple.quarantine',`0083;${Math.floor(Date.now()/1000).toString(16)};Safari;`,zip]);
  say('open','-a','Archive Utility',zip);
  const app=join(downloads,'Stock Desk.app');
  for(let i=0;i<60&&!existsSync(app);i++) await sleep(1000);
  await sleep(8000);
  say('xattr','-p','com.apple.quarantine',app);
  say('spctl','--status');
  say('spctl','-a','-vv',app);
  say('codesign','-dv',app);
  say('open',app);
  await sleep(12000);
  await picture('1-first-double-click');
  say('osascript','-e','tell application "System Events" to get {name, description} of every window of (every process whose visible is true)');
  say('pgrep','-lf','Stock Desk');
  say('open','x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Security');
  await sleep(10000);
  await picture('2-privacy-and-security');
} else {
  ps('(Get-CimInstance Win32_OperatingSystem).Caption');
  ps(`Set-Content -Path '${zip}' -Stream Zone.Identifier -Value "[ZoneTransfer]\`r\`nZoneId=3"`);
  const folder=join(downloads,'Stock Desk');
  mkdirSync(folder,{recursive:true});
  // Explorer's own unpacking hands the mark on.
  ps(`$s=New-Object -ComObject Shell.Application; $s.NameSpace('${folder}').CopyHere($s.NameSpace('${zip}').Items(),20)`);
  const exe=join(folder,'Stock Desk.exe');
  for(let i=0;i<60&&!existsSync(exe);i++) await sleep(1000);
  ps(`Get-Content -Path '${exe}' -Stream Zone.Identifier`);
  ps(`Get-AuthenticodeSignature '${exe}' | Format-List Status`);
  ps(`Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer' | Select-Object SmartScreenEnabled | Format-List`);
  say('explorer.exe',exe);
  await sleep(20000);
  await picture('1-first-double-click');
  ps(`Get-Process | Where-Object { $_.MainWindowTitle -or $_.ProcessName -match 'smartscreen|Stock' } | Format-Table ProcessName,MainWindowTitle`);
}
