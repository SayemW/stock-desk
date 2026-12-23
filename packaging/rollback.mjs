// No persistent keys, releases, owner profiles or update feeds in this experiment.
import assert from 'node:assert/strict';
import {generateKeyPairSync, sign} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {chosen, revert, signedDescription, stage} from '../desktop/versions.ts';

const vault=mkdtempSync(join(tmpdir(),'desk-update-'));
const {publicKey, privateKey}=generateKeyPairSync('ed25519');
const zip=resolve('packaging/dist', 'Stock-Desk-'+process.platform+'-'+process.arch+'.zip');
const mac=process.platform==='darwin';
const windows=process.platform==='win32';
const node=(file,...args)=>execFileSync(process.execPath,[file,...args],{stdio:'inherit'});
function bundle(sequence, version) {
  const file='desktop/dist/app/package.json';
  const manifest=JSON.parse(readFileSync(file,'utf8'));
  writeFileSync(file,JSON.stringify({...manifest,version}));
  node('packaging/build.mjs');
  if(!mac&&!windows) {
    rmSync(zip,{force:true});
    execFileSync('zip',['-q','-y','-r',zip,'.'],{cwd:'packaging/dist/Stock Desk-linux-'+process.arch});
  }
  const archive=readFileSync(zip);
  const signature=sign(null,signedDescription(sequence,archive),privateKey);
  return {sequence,archive,signature};
}
function start(slot, version) {
  const binary=join(slot,mac?'Stock Desk.app/Contents/MacOS/Stock Desk':windows?'Stock Desk.exe':'Stock Desk');
  execFileSync(process.execPath,['packaging/measure.mjs','--window-only'],{
    env:{...process.env,TEST_BINARY:binary,WANT_VERSION:version},stdio:'inherit',timeout:75000,
  });
}
function unpack(archive,slot) {
  if(mac) {
    execFileSync('ditto',['-x','-k',archive,slot]);
    execFileSync('codesign',['--verify','--strict','--deep',join(slot,'Stock Desk.app')]);
  } else if(windows) execFileSync('7z',['x',archive,'-o'+slot]);
  else execFileSync('unzip',['-q',archive,'-d',slot]);
}
try {
  await stage(vault,publicKey,bundle(1,'0.1.0'),async (archive,slot)=>{
    unpack(archive,slot);
    start(slot,'0.1.0');
  });
  const original=await chosen(vault);
  const update=bundle(2,'0.1.1');
  update.archive[0]^=1;
  await assert.rejects(stage(vault,publicKey,update,async()=>assert.fail()),/Untrusted/);
  update.archive[0]^=1;
  await assert.rejects(stage(vault,publicKey,update,async(archive,slot)=>{
    unpack(archive,slot);
    // Remove the entry point to model an incomplete install.
    const base=mac?'Stock Desk.app/Contents/Resources':'resources';
    rmSync(join(slot,base,'app/main.mjs'));
    await import('node:fs/promises').then(fs=>fs.access(join(slot,base,'app/main.mjs')));
  }),{code:'ENOENT'});
  assert.equal(await chosen(vault),original);
  start(original,'0.1.0');
  await stage(vault,publicKey,update,async (archive,slot)=>{
    unpack(archive,slot);
    start(slot,'0.1.1');
  });
  assert.notEqual(await chosen(vault),original);
  await revert(vault);
  assert.equal(await chosen(vault),original);
  start(await chosen(vault),'0.1.0');
  console.log('PASS: bad signature, incomplete install, new version and rollback.');
} finally {
  rmSync(vault,{recursive:true,force:true,maxRetries:5});
}
