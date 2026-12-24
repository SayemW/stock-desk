// The first download as a stranger has it: node packaging/stranger.mjs Stock-Desk-Mac.dmg | Stock-Desk-Windows.exe
// Marked as coming from the internet, opened by a double click, and then the clicks past what the system says, as far
// as they go without a password. Takes pictures of what the system and the installer say, never of the app.
// Yahoo is cut off on this machine first, for good: the pictures are open to all, and no price may be in them.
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
/** The mouse itself, from the app's place in the window to that of the folder. */
const DRAG=`ObjC.import('CoreGraphics');
const post=(kind,x,y)=>{ $.CGEventPost($.kCGHIDEventTap,$.CGEventCreateMouseEvent(null,kind,{x,y},$.kCGMouseButtonLeft)); delay(0.03); };
post($.kCGEventMouseMoved,350,378); delay(0.5);
post($.kCGEventLeftMouseDown,350,378); delay(0.7);
for(let i=1;i<=60;i++) post($.kCGEventLeftMouseDragged,350+5*i,378);
delay(1.2);
post($.kCGEventLeftMouseUp,650,378); 'dragged'`;
/** Presses what has this name in a window of that program. */
const press=(process,name)=>say('osascript','-e',`with timeout of 50 seconds
tell application "System Events" to tell process "${process}"
  repeat with one in (entire contents of window 1)
    try
      if role of one is "AXButton" and (name of one is "${name}" or description of one is "${name}") then
        click one
        return "pressed"
      end if
    end try
  end repeat
end tell
end timeout
return "not found"`);
if(mac) {
  say('sw_vers');
  execFileSync('xattr',['-w','com.apple.quarantine',`0083;${Math.floor(Date.now()/1000).toString(16)};Safari;`,zip]);
  say('open',zip);
  for(let i=0;i<60&&!existsSync('/Volumes/Stock Desk');i++) await sleep(1000);
  await sleep(6000);
  await picture('1-the-file-opened');
  // As a person drags it. The mark goes along.
  say('osascript','-l','JavaScript','-e',DRAG);
  const app='/Applications/Stock Desk.app';
  for(let i=0;i<45&&!existsSync(app);i++) await sleep(1000);
  await sleep(8000);
  await picture('1b-after-the-drag');
  if(existsSync(app)) console.log('PASS: dragged onto Applications');
  else {
    console.log('The drag did nothing here: copied and marked by hand');
    execFileSync('ditto',['/Volumes/Stock Desk/Stock Desk.app',app]);
    execFileSync('xattr',['-w','com.apple.quarantine',`0083;${Math.floor(Date.now()/1000).toString(16)};Safari;`,app]);
  }
  say('xattr','-p','com.apple.quarantine',app);
  say('codesign','--verify','--deep','--strict',app);
  say('open',app);
  await sleep(12000);
  await picture('2-first-double-click');
  press('CoreServicesUIAgent','Done');
  await sleep(2000);
  say('open','x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Security');
  await sleep(10000);
  await picture('3-privacy-and-security');
  press('System Settings','Open Anyway');
  await sleep(5000);
  await picture('4-open-anyway');
  press('CoreServicesUIAgent','Open Anyway');
  await sleep(5000);
  await picture('5-after-that');
} else {
  const find=name=>`Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes; $c=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty,'${name}'); $e=[System.Windows.Automation.AutomationElement]::RootElement.FindFirst([System.Windows.Automation.TreeScope]::Descendants,$c); if($e){ $p=$null; if($e.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern,[ref]$p)){ $p.Invoke(); 'pressed' } else { 'there, but not to be pressed' } } else { 'not found' }`;
  ps('(Get-CimInstance Win32_OperatingSystem).Caption');
  ps(`Set-Content -Path '${zip}' -Stream Zone.Identifier -Value "[ZoneTransfer]\`r\`nZoneId=3"`);
  say('explorer.exe',zip);
  await sleep(20000);
  await picture('1-first-double-click');
  ps(find('More info'));
  await sleep(3000);
  await picture('2-more-info');
  ps(find('Run anyway'));
  await sleep(10000);
  await picture('3-the-installer');
  ps(`Get-Process | Where-Object { $_.ProcessName -match 'smartscreen|Stock' } | Format-Table ProcessName`);
}
