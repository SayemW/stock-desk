// What a person downloads first, from the finished packages: node packaging/download.mjs
//   Mac: one .dmg for both chips, with the app beside the Applications folder. It needs `node packaging/build.mjs universal` before.
//   Windows: one .exe that installs for the person alone. It needs `node packaging/build.mjs` before.
// Later versions come by the app itself, as the smaller packages of each system.
import {execFileSync} from 'node:child_process';
import {appendFileSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';

const run=(command,...args)=>execFileSync(command,args,{encoding:'utf8',stdio:['ignore','pipe','inherit']});
const base=mkdtempSync(join(tmpdir(),'desk-download-'));
const LARGEST=220e6;

/** Finder keeps the places of the two icons and the picture behind them in the disk image. */
const LAYOUT=`tell application "Finder" to tell disk "Stock Desk"
  open
  set current view of container window to icon view
  set toolbar visible of container window to false
  set statusbar visible of container window to false
  set bounds of container window to {200, 160, 800, 560}
  set o to icon view options of container window
  set arrangement of o to not arranged
  set icon size of o to 112
  set text size of o to 13
  set background picture of o to file ".picture:behind.tiff"
  set position of item "Stock Desk.app" of container window to {150, 190}
  set position of item "Applications" of container window to {450, 190}
  update without registering applications
  delay 2
  close
end tell`;

async function dmg() {
  const file='packaging/dist/Stock-Desk-Mac.dmg', stage=join(base,'stage'), draft=join(base,'draft.dmg'), disk='/Volumes/Stock Desk';
  mkdirSync(join(stage,'.picture'),{recursive:true});
  // As it is, with its links and its signature.
  run('ditto','packaging/dist/Stock Desk-darwin-universal/Stock Desk.app',join(stage,'Stock Desk.app'));
  symlinkSync('/Applications',join(stage,'Applications'));
  run('tiffutil','-cathidpicheck','packaging/dmg/behind.png','packaging/dmg/behind@2x.png','-out',join(stage,'.picture/behind.tiff'));
  run('hdiutil','create','-volname','Stock Desk','-srcfolder',stage,'-fs','HFS+','-format','UDRW','-ov',draft);
  run('hdiutil','attach',draft,'-readwrite','-noverify','-noautoopen');
  try {
    await sleep(2000);
    run('osascript','-e',LAYOUT);
    run('codesign','--verify','--deep','--strict',join(disk,'Stock Desk.app'));
    run('sync');
  } finally { await detach(disk); }
  run('hdiutil','convert',draft,'-format','ULMO','-ov','-o',file);
  return file;
}
/** Finder or the search may still be looking at it. */
async function detach(disk) {
  for(let i=0;;i++) try { return run('hdiutil','detach',disk,...(i>5?['-force']:[])); } catch(error) { if(i>8) throw error; await sleep(2000); }
}

function installer() {
  const {version}=JSON.parse(readFileSync('desktop/dist/app/package.json','utf8'));
  run(join(process.env['ProgramFiles(x86)'],'Inno Setup 6','ISCC.exe'),'/Qp','/DVersion='+version,'/DFolder='+resolve('packaging/dist/Stock Desk-win32-x64'),'packaging\\installer.iss');
  return 'packaging/dist/Stock-Desk-Windows.exe';
}

const file=process.platform==='darwin'?await dmg():installer(), {size}=statSync(file);
const name=process.platform==='darwin'?'mac':'windows', sum=createHash('sha256').update(readFileSync(file)).digest('hex');
console.log(file,size,'bytes, SHA-256',sum);
if(size>LARGEST) throw new Error('Too large to be the first download');
if(process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT,`${name}=${sum}\n`);
