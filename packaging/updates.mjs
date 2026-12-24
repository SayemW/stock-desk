// An installed app takes an update from this computer by itself, opens it the next time, and goes back from one that
// broke later. Its keys are made here and gone afterwards.
import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {generateKeyPairSync, sign} from 'node:crypto';
import {createReadStream, existsSync, mkdirSync, renameSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {describe, newestOf, packageOf} from '../desktop/description.ts';
import {program} from '../desktop/launch.ts';
import {unpack} from '../desktop/updates.ts';
import {chosen} from '../desktop/versions.ts';

const began=Date.now(), base=mkdtempSync(join(tmpdir(),'desk-updates-')), feed=join(base,'feed'), profile=join(base,'profile');
mkdirSync(feed);
const server=createServer((req,res)=>{
  const file=join(feed,req.url.slice(1).split('?')[0]);
  if(!existsSync(file)) return res.writeHead(404).end();
  createReadStream(file).pipe(res.writeHead(200));
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const open=key=>key.export({format:'der',type:'spki'}).toString('base64');
const updates={generation:1,first:open(publicKey),spare:open(generateKeyPairSync('ed25519').publicKey),feed:`http://127.0.0.1:${server.address().port}/`};
const system=process.platform+'-'+process.arch, zip=resolve('packaging/dist','Stock-Desk-'+system+'.zip');

// Fine as long as it's only tried; at its first real start it spoils the data and ends.
const SPOILS=`import {writeFileSync} from 'node:fs'; import {join} from 'node:path'; import {app} from 'electron';
if(process.env.STOCK_DESK_TRIAL) await import('./real.mjs');
else { const at=app.getPath('userData'); writeFileSync(join(at,'data','mine'),'spoilt'); writeFileSync(join(at,'Local Storage','mine'),'spoilt'); writeFileSync(join(at,'server-port'),'1'); process.exit(3); }`;
/** Packs version 0.N.0; a broken one ends before it shows anything. */
function pack(number,broken=false) {
  const env={...process.env,DESKTOP_UPDATES:JSON.stringify(updates),DESKTOP_VERSION:`0.${number}.0`};
  execFileSync(process.execPath,['desktop/build.mjs'],{env,stdio:'inherit'});
  const main='desktop/dist/app/main.mjs';
  if(broken==='later') renameSync(main,'desktop/dist/app/real.mjs');
  if(broken) writeFileSync(main,broken==='later'?SPOILS:'process.exit(3);');
  execFileSync(process.execPath,['packaging/build.mjs'],{stdio:'inherit'});
  if(process.platform==='linux') {
    rmSync(zip,{force:true});
    execFileSync('zip',['-q','-1','-y','-r',zip,'.'],{cwd:'packaging/dist/Stock Desk-'+system});
  }
  return readFileSync(zip);
}
function offer(number,archive) {
  const version=`0.${number}.0`, text=describe(version,1,system,archive), signature=sign(null,Buffer.from(text),privateKey).toString('base64');
  for(const [name,content] of [[packageOf(version,system),archive],[newestOf(system,1),JSON.stringify({text,signature})]]) {
    mkdirSync(dirname(join(feed,name)),{recursive:true});
    writeFileSync(join(feed,name),content);
  }
}
const until=async (what,test,ms=120000)=>{
  for(const end=Date.now()+ms;Date.now()<end;await sleep(100)) if(await test()) return;
  assert.fail('Waited in vain: '+what);
};

const installed=join(base,'installed'), versions=join(profile,'versions'), opened=join(profile,'opened-version');
/** Opens the app as a person does, until the version is there; `then` runs while it's open. */
async function openAs(version,then=async()=>{}) {
  rmSync(opened,{force:true});
  const start=Date.now(), app=spawn(program(installed),['--user-data-dir='+profile],{stdio:'inherit'});
  const gone=new Promise(done=>app.once('exit',()=>done(true)));
  await until('version '+version,()=>existsSync(opened)&&readFileSync(opened,'utf8')===version);
  console.log('Opened',version,'after ms',Date.now()-start);
  await then();
  // The one that runs may have been opened by the installed one, which has ended by then.
  const port=Number(readFileSync(join(profile,'server-port'),'utf8'));
  if(app.exitCode===null&&app.signalCode===null) await sleep(1000);
  if(app.exitCode===null&&app.signalCode===null) app.kill();
  // The installed one may still say that it went back, with another version open beside it.
  try { endOthers(); } catch { /* It was the installed one alone. */ }
  // Whatever still stands there would keep this script from ending, too.
  if(!await Promise.race([gone,sleep(5000)])) { console.log('Ended by force'); app.kill('SIGKILL'); }
  await until('its end',()=>fetch(`http://127.0.0.1:${port}/`).then(()=>false,()=>true),30000);
  await sleep(1500);
}
function endOthers() {
  if(process.platform==='win32') execFileSync('taskkill',['/F','/T','/IM','Stock Desk.exe'],{stdio:'ignore'});
  else execFileSync('pkill',['-f','--',versions+'/version-']);
}
const slots=()=>existsSync(versions)?readdirSync(versions).filter(n=>n.startsWith('version-')):[];

try {
  const first=join(base,'first.zip');
  writeFileSync(first,pack(1));
  mkdirSync(installed);
  await unpack(first,installed);
  await openAs('0.1.0');
  assert.deepEqual(slots(),[],'nothing published, nothing taken');
  writeFileSync(join(profile,'a-list'),'kept');

  offer(2,pack(2));
  await openAs('0.1.0',()=>until('the update',async()=>await chosen(versions).catch(()=>null)!==null));
  const second=await chosen(versions);
  console.log('Taken by itself, MB',Math.round(statSync(join(feed,packageOf('0.2.0',system))).size/1e6));

  offer(3,pack(3,true));
  await openAs('0.2.0',async()=>{
    // It's fetched and tried, and not taken.
    await until('the broken one',async()=>slots().length>1);
    await until('its removal',async()=>slots().length===1);
  });
  assert.equal(await chosen(versions),second);

  // One that only shows at its first real start that it's broken, when it has the person's data already.
  const mine=[join(profile,'data','mine'),join(profile,'Local Storage','mine')], port=join(profile,'server-port');
  assert.equal(existsSync(join(versions,'before-update')),false,'the copy goes once the new version is up');
  for(const file of mine) writeFileSync(file,'kept');
  const before=readFileSync(port,'utf8');
  offer(4,pack(4,'later'));
  await openAs('0.2.0',()=>until('the spoiling one',async()=>await chosen(versions)!==second));
  await openAs('0.2.0');
  assert.deepEqual([...mine,port].map(file=>readFileSync(file,'utf8')),['kept','kept',before]);
  assert.equal(await chosen(versions),second);
  console.log('The data is as it was before the version that spoilt it');

  // Broken later. That one that hangs is given up after a minute is in the tests.
  const inside=process.platform==='darwin'?'Stock Desk.app/Contents/Resources':'resources';
  rmSync(join(feed,newestOf(system,1)));
  writeFileSync(join(second,inside,'app/main.mjs'),'process.exit(3);');
  await openAs('0.1.0');
  assert.equal(await chosen(versions),null);
  assert.equal(readFileSync(join(profile,'a-list'),'utf8'),'kept');
  console.log('PASS: taken by itself, opened the next time, a broken one refused, and back from one that broke later. Seconds',Math.round((Date.now()-began)/1000));
} finally {
  server.close();
  try { endOthers(); } catch { /* None was left. */ }
  rmSync(base,{recursive:true,force:true,maxRetries:10,retryDelay:300});
}
