// The menu in the real app: up to date, a slow download, then "Restart now", which comes back as the newer version on the same stock.
import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {generateKeyPairSync, sign} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync} from 'node:fs';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium} from 'playwright-core';
import {program} from '../desktop/launch.ts';
import {unpack} from '../desktop/updates.ts';
import {signedDescription} from '../desktop/versions.ts';

const base=mkdtempSync(join(tmpdir(),'desk-look-')), profile=join(base,'profile'), installed=join(base,'installed');
let offer=null, archive=null;
const server=createServer(async (req,res)=>{
  if(!offer) return res.writeHead(404).end();
  if(req.url.includes('.json')) return res.end(JSON.stringify(offer));
  res.writeHead(200);
  // Slow enough to be seen.
  for(let at=0;at<archive.length;at+=archive.length/20) { res.write(archive.subarray(Math.floor(at),Math.floor(at+archive.length/20))); await sleep(700); }
  res.end();
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const updates={key:publicKey.export({format:'der',type:'spki'}).toString('base64'),feed:`http://127.0.0.1:${server.address().port}/`};
const system=process.platform+'-'+process.arch, zip=resolve('packaging/dist','Stock-Desk-'+system+'.zip');
function pack(number) {
  execFileSync(process.execPath,['desktop/build.mjs'],{env:{...process.env,DESKTOP_UPDATES:JSON.stringify(updates),DESKTOP_SEQUENCE:String(number)},stdio:'inherit'});
  const about='desktop/dist/app/package.json';
  writeFileSync(about,JSON.stringify({...JSON.parse(readFileSync(about,'utf8')),version:`0.${number}.0`}));
  execFileSync(process.execPath,['packaging/build.mjs'],{stdio:'ignore'});
  if(process.platform==='linux') { rmSync(zip,{force:true}); execFileSync('zip',['-q','-1','-y','-r',zip,'.'],{cwd:'packaging/dist/Stock Desk-'+system}); }
  return readFileSync(zip);
}
const first=join(base,'first.zip');
writeFileSync(first,pack(1)); mkdirSync(installed); await unpack(first,installed);
const second=pack(2);
const start=()=>spawn(program(installed),['--user-data-dir='+profile,'--remote-debugging-port=0'],{stdio:'ignore'});
// Each program takes a port of its own: the one that opens another still has its port for a moment.
const port=()=>readFileSync(join(profile,'DevToolsActivePort'),'utf8').split('\n')[0];
async function page() {
  for(let i=0;i<150;i++,await sleep(200)) try {
    const browser=await chromium.connectOverCDP('http://127.0.0.1:'+port(),{timeout:3000}), tab=browser.contexts()[0]?.pages()[0];
    if(tab) { await tab.waitForSelector('#app-update',{state:'attached',timeout:20000}); return {browser,tab}; }
    await browser.close();
  } catch(error) { if(i===149) throw error; /* Not there yet. */ }
  throw new Error('No window');
}
const says=(tab,words)=>tab.waitForFunction(wanted=>new RegExp(wanted).test(document.querySelector('#app-update')?.innerText??''),words,{timeout:60000,polling:50}).catch(async error=>{ console.log('State:',await tab.evaluate(async ()=>[await window.stockDeskApp.howFar(),document.querySelector('#app-update')?.outerHTML,document.querySelector('#more').matches(':popover-open')])); throw error; });
const T0=Date.now(), at=words=>console.log(Math.round((Date.now()-T0)/1000)+' s',words);
const seen=async (tab,name)=>{ at(name+': '+(await tab.evaluate(()=>document.querySelector('#app-update').innerText)).replace(/\s+/g,' ')); };
function endAll(...force) {
  try {
    if(process.platform==='win32') execFileSync('taskkill',['/F','/T','/IM','Stock Desk.exe'],{stdio:'ignore'});
    else execFileSync('pkill',[...force,'-f','--','--user-data-dir='+profile]);
  } catch { /* None left. */ }
}
const end=async (browser)=>{ await Promise.race([browser.close().catch(()=>{}),sleep(3000)]); endAll(); await sleep(2500); };
/** What stands under the app's name at the top of a Mac's screen. */
function macMenu() {
  if(process.platform!=='darwin') return;
  try { at('Menu of the Mac: '+execFileSync('osascript',['-e','tell application "System Events" to tell process "Stock Desk" to get name of every menu item of menu 1 of menu bar item 2 of menu bar 1'],{encoding:'utf8',timeout:15000}).trim()); }
  catch(error) { at('Menu of the Mac not read: '+error.message.slice(0,200)); }
}
try {
  start();
  let {browser,tab}=await page();
  await tab.click('#more-button'); await says(tab,'Up to date'); await seen(tab,'Nothing newer'); macMenu();
  assert.deepEqual(await tab.evaluate(()=>Object.keys(window.stockDeskApp).sort()),['howFar','look','restart']);
  await tab.evaluate(()=>window.stockDeskApp.restart());
  await sleep(500); assert.equal(await tab.evaluate(()=>1),1,'without a newer one a restart does nothing');
  await end(browser);

  archive=second;
  offer={sequence:2,version:'0.2.0',file:'v2.zip',size:second.length,signature:sign(null,signedDescription(2,second),privateKey).toString('base64')};
  start();
  ({browser,tab}=await page());
  await tab.evaluate(()=>{ location.hash='MSFT'; });
  await tab.click('#more-button',{timeout:8000}).catch(error=>console.log('Menu not clicked:',error.message));
  await says(tab,'Getting version 0.2.0'); await seen(tab,'On the way');
  await says(tab,'ready'); await seen(tab,'There');
  const began=Date.now();
  await tab.click('#app-update button',{timeout:8000,noWaitAfter:true}).catch(error=>at('Not clicked: '+error.message)); at('Clicked');
  await Promise.race([browser.close().catch(()=>{}),sleep(3000)]); at('Let go');
  for(const until=Date.now()+40000;Date.now()<until&&readFileSync(join(profile,'opened-version'),'utf8')!=='0.2.0';) await sleep(100);
  at('Opened version: '+readFileSync(join(profile,'opened-version'),'utf8'));
  ({browser,tab}=await page());
  console.log('Open again after ms',Date.now()-began);
  assert.equal(await tab.evaluate(()=>location.hash),'#MSFT');
  assert.equal(existsSync(join(profile,'reopen')),false);
  await tab.click('#more-button'); await says(tab,'0.2.0'); await seen(tab,'After the restart');
  await end(browser);
  console.log('PASS');
} finally {
  server.close(); endAll('-9');
}
process.exit(process.exitCode??0);
