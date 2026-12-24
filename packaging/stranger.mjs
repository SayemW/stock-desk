// The first download as a stranger has it: node packaging/stranger.mjs Stock-Desk-Mac.dmg | Stock-Desk-Windows.exe
// Marked as coming from the internet, opened by a double click, and then the clicks past what the system says, as far
// as they go without a password. Takes pictures of what the system and the installer say, never of the app.
// Yahoo is cut off on this machine first, for good: the pictures are open to all, and no price may be in them.
import {execFileSync, spawnSync} from 'node:child_process';
import {appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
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
const say=(command,...args)=>{ const {stdout,stderr,status}=spawnSync(command,args,{encoding:'utf8',timeout:60000}); console.log('$',command,args.join(' ').slice(0,200),'->',status,'\n'+(stdout+stderr).trim().slice(0,6000)); return stdout?.trim()??''; };
/** What wasn't there to be seen or pressed. Any of it, and the trial is red. */
const missing=[];
const must=(what,isThere)=>{ console.log(isThere?'SEEN:':'NOT SEEN:',what); if(!isThere) missing.push(what); };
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
/** The mouse itself, from the app's place in the window to that of the folder, wherever the window has opened. */
const MOUSE=`ObjC.import('CoreGraphics');
const post=(kind,x,y)=>{ $.CGEventPost($.kCGHIDEventTap,$.CGEventCreateMouseEvent(null,kind,{x,y},$.kCGMouseButtonLeft)); delay(0.03); };`;
const DRAG=`${MOUSE}
const {x,y}=Application('Finder').finderWindows[0].bounds(), from=x+150, to=x+450, at=y+218;
post($.kCGEventMouseMoved,from,at); delay(0.5);
post($.kCGEventLeftMouseDown,from,at); delay(0.8);
for(let i=1;i<=60;i++) post($.kCGEventLeftMouseDragged,from+(to-from)*i/60,at);
delay(1.5);
post($.kCGEventLeftMouseUp,to,at); 'dragged from '+[from,at]`;
const click=(x,y)=>say('osascript','-l','JavaScript','-e',`${MOUSE} post($.kCGEventMouseMoved,${x},${y}); delay(0.3); post($.kCGEventLeftMouseDown,${x},${y}); delay(0.1); post($.kCGEventLeftMouseUp,${x},${y}); 'clicked'`);
/** All that a window has, for the log, where a button isn't found by its name. */
const all=process=>say('osascript','-e',`with timeout of 50 seconds
set found to ""
tell application "System Events" to tell process "${process}"
  repeat with one in (entire contents of window 1)
    try
      set found to found & (role of one) & " | " & (name of one as text) & " | " & (description of one as text) & " | " & ((position of one) as text) & linefeed
    end try
  end repeat
end tell
return found
end timeout`);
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
  // The first look at an app takes the system a while on these machines.
  await sleep(45000);
  await picture('2-first-double-click');
  let isDone=press('CoreServicesUIAgent','Done').includes('pressed');
  // Its buttons don't always have their names. By the pictures of macOS 15 on a screen of 1920 x 1080, Done is here.
  if(!isDone) { all('CoreServicesUIAgent'); click(900,411); await sleep(3000); await picture('2b-after-done'); }
  await sleep(2000);
  say('open','x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Security');
  await sleep(10000);
  await picture('3-privacy-and-security');
  const isThere=press('System Settings','Open Anyway').includes('pressed');
  if(!isThere) all('System Settings');
  must('Open Anyway in the settings, pressed',isThere);
  await sleep(5000);
  await picture('4-open-anyway');
  if(!press('CoreServicesUIAgent','Open Anyway').includes('pressed')) all('CoreServicesUIAgent');
  await sleep(5000);
  await picture('5-after-that');
} else {
  const find=name=>`Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes; $c=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty,'${name}'); $e=[System.Windows.Automation.AutomationElement]::RootElement.FindFirst([System.Windows.Automation.TreeScope]::Descendants,$c); if($e){ $p=$null; if($e.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern,[ref]$p)){ $p.Invoke(); 'pressed' } else { 'there, but not to be pressed' } } else { 'not found' }`;
  ps('(Get-CimInstance Win32_OperatingSystem).Caption');
  // Windows 11 greets a new person with questions of its own, over everything else.
  for(const name of ['Next','Next','Next','Accept','Accept']) { ps(find(name)); await sleep(2500); }
  await picture('0-before');
  ps(`Set-Content -Path '${zip}' -Stream Zone.Identifier -Value "[ZoneTransfer]\`r\`nZoneId=3"`);
  say('explorer.exe',zip);
  await sleep(20000);
  await picture('1-first-double-click');
  must('More info, pressed',ps(find('More info'))==='pressed');
  await sleep(3000);
  await picture('2-more-info');
  must('Run anyway, pressed',ps(find('Run anyway'))==='pressed');
  await sleep(10000);
  await picture('3-the-installer');
  ps(`Get-Process | Where-Object { $_.ProcessName -match 'smartscreen|Stock' } | Format-Table ProcessName`);
}
const files=readdirSync(out).map(name=>readFileSync(join(out,name)));
must('A change from picture to picture',files.every((one,i)=>!files.some((other,j)=>j<i&&one.equals(other))));
if(missing.length) throw new Error('Not seen: '+missing.join('; '));
console.log('PASS: every step was seen');
