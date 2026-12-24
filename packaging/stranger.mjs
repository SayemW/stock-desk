// The first download as a stranger has it: marked as coming from the internet, unpacked by the system's own means and
// opened by a double click. Takes pictures of what the system says. Nothing is clicked.
// Yahoo is cut off on this machine first, for good: the pictures are open to all, and no price may be in them. node packaging/stranger.mjs ZIP
import {execFileSync, spawnSync} from 'node:child_process';
import {appendFileSync, copyFileSync, existsSync, mkdirSync, writeFileSync} from 'node:fs';
import {homedir, tmpdir} from 'node:os';
import {basename, join, resolve} from 'node:path';
import {lookup} from 'node:dns/promises';
import {setTimeout as sleep} from 'node:timers/promises';

const mac=process.platform==='darwin', out=resolve('pictures'), downloads=join(homedir(),'Downloads'), zip=join(downloads,basename(process.argv[2]));
mkdirSync(out,{recursive:true}); mkdirSync(downloads,{recursive:true});
copyFileSync(process.argv[2],zip);
const YAHOO=['query1.finance.yahoo.com','query2.finance.yahoo.com','finance.yahoo.com','fc.yahoo.com','streamer.finance.yahoo.com','yahoo.com','www.yahoo.com'];
const names='\n'+YAHOO.flatMap(name=>['0.0.0.0 '+name,':: '+name]).join('\n')+'\n';
if(!process.env.CI) throw new Error('Only on a machine that is thrown away');
if(mac) {
  const file=join(tmpdir(),'names'); writeFileSync(file,names);
  execFileSync('sudo',['sh','-c','cat "$0" >> /etc/hosts; dscacheutil -flushcache; killall -HUP mDNSResponder',file]);
} else {
  appendFileSync(join(process.env.SystemRoot,'System32','drivers','etc','hosts'),names.replaceAll('\n','\r\n'));
  execFileSync('ipconfig',['/flushdns']);
}
await sleep(3000);
for(const name of YAHOO) {
  const found=await lookup(name,{all:true}).catch(()=>[]);
  if(found.some(({address})=>address!=='0.0.0.0'&&address!=='::')) throw new Error(name+' is still known here');
  if(await fetch(`https://${name}/`,{signal:AbortSignal.timeout(5000)}).then(()=>true,()=>false)) throw new Error(name+' still answers');
}
console.log('Yahoo is cut off');
const say=(command,...args)=>{ const {stdout,stderr,status}=spawnSync(command,args,{encoding:'utf8',timeout:60000}); console.log('$',command,args.join(' ').slice(0,200),'->',status,'\n'+(stdout+stderr).trim().slice(0,1500)); };
const ps=text=>say('powershell','-NoProfile','-Command',text);
const isOpen=()=>mac?spawnSync('pgrep',['-f','Stock Desk Helper']).status===0
  :/Stock Desk/.test(spawnSync('tasklist',['/FI','IMAGENAME eq Stock Desk.exe'],{encoding:'utf8'}).stdout);
const endApp=()=>mac?spawnSync('pkill',['-f','Stock Desk.app']):spawnSync('taskkill',['/F','/T','/IM','Stock Desk.exe']);
/** Only of what the system says: where it let the app through, that's written down, the app is ended, and there's no picture. */
async function picture(name) {
  if(isOpen()) { console.log('The system let the app through: no picture'); return endApp(); }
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
  say('osascript','-e','tell application "System Events" to get name of every process whose visible is true');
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
  ps(`Get-Process | Where-Object { $_.MainWindowTitle -or $_.ProcessName -match 'smartscreen|Stock' } | Format-Table ProcessName`);
}
