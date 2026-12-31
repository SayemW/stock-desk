// Installs the first download as a person would and opens it; on Windows it's uninstalled again.
//   node packaging/first.mjs packaging/dist/Stock-Desk-Mac.dmg
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';

const file=resolve(process.argv[2]), run=(command,...args)=>execFileSync(command,args,{encoding:'utf8',stdio:['ignore','pipe','inherit'],timeout:240000});
function open(program) {
  mkdirSync('packaging/dist',{recursive:true});
  writeFileSync('packaging/dist/executable.txt',program);
  execFileSync(process.execPath,['packaging/measure.mjs','--window-only'],{stdio:'inherit',timeout:90000});
}
if(process.platform==='darwin') {
  const disk='/Volumes/Stock Desk', place=mkdtempSync(join(tmpdir(),'applications-')), app=join(place,'Stock Desk.app');
  run('hdiutil','attach',file,'-nobrowse','-readonly');
  try {
    assert.equal(readlinkSync(join(disk,'Applications')),'/Applications');
    assert.ok(lstatSync(join(disk,'.DS_Store')).size>0,'the window has its layout');
    run('ditto',join(disk,'Stock Desk.app'),app);
  } finally { run('hdiutil','detach',disk); }
  run('codesign','--verify','--deep','--strict',app);
  assert.deepEqual(run('lipo','-archs',join(app,'Contents/MacOS/Stock Desk')).trim().split(' ').sort(),['arm64','x86_64']);
  open(join(app,'Contents/MacOS/Stock Desk'));
} else {
  const {APPDATA,LOCALAPPDATA}=process.env, place=join(LOCALAPPDATA,'Programs/Stock Desk'), entry=join(APPDATA,'Microsoft/Windows/Start Menu/Programs/Stock Desk.lnk'), mine=join(APPDATA,'Stock Desk');
  const install=()=>run(file,'/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART');
  install();
  assert.ok(existsSync(entry),'the start menu has it');
  open(join(place,'Stock Desk.exe'));
  mkdirSync(join(mine,'versions/version-abc'),{recursive:true});
  writeFileSync(join(mine,'a-list'),'kept');
  writeFileSync(join(place,'resources/old-file'),'');
  install();
  assert.ok(!existsSync(join(place,'resources/old-file')),'a newer one over it leaves nothing old');
  run(join(place,'unins000.exe'),'/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART');
  // It goes on in a copy of itself, after the first one has ended.
  for(let i=0;i<60&&(existsSync(place)||existsSync(join(mine,'versions')));i++) await sleep(1000);
  assert.deepEqual([place,entry,join(mine,'versions')].map(existsSync),[false,false,false],'nothing of the program is left');
  assert.equal(readFileSync(join(mine,'a-list'),'utf8'),'kept','what is the person\'s stays');
}
console.log('PASS: installed and opened from',process.argv[2]);
