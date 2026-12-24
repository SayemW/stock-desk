// Sends one made-up report from the real app, through its own window: node packaging/report.mjs sent|offline
// It never says where to: the log is public.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium} from 'playwright-core';

const wanted=process.argv[2], profile=mkdtempSync(join(tmpdir(),'desk-report-')), program=readFileSync('packaging/dist/executable.txt','utf8').trim();
assert.ok(['sent','offline'].includes(wanted));
// No prices are fetched for this: the app's server finds nobody behind this proxy. The report goes by the window's own way.
const env={...process.env,HTTPS_PROXY:'http://127.0.0.1:9',HTTP_PROXY:'http://127.0.0.1:9',https_proxy:'http://127.0.0.1:9',http_proxy:'http://127.0.0.1:9',NO_PROXY:'127.0.0.1,localhost',NODE_USE_ENV_PROXY:'1'};
const app=spawn(program,['--user-data-dir='+profile,'--remote-debugging-port=0',...(process.platform==='linux'?['--no-sandbox']:[])],{stdio:'ignore',env});
async function page() {
  for(let i=0;i<200;i++,await sleep(300)) try {
    const port=readFileSync(join(profile,'DevToolsActivePort'),'utf8').split('\n')[0];
    const browser=await chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:3000}), tab=browser.contexts()[0]?.pages()[0];
    if(tab) { await tab.waitForSelector('#app-update',{state:'attached',timeout:30000}); return tab; }
    await browser.close();
  } catch { /* Not there yet. */ }
  throw new Error('No window');
}
try {
  const tab=await page(), dialog=tab.locator('#bug-dialog');
  await tab.click('#bug');
  await dialog.getByLabel('What went wrong?').fill(`A trial from the ${process.platform} app, please ignore.`);
  assert.equal(await dialog.locator('.review').isVisible(),false,'the app has no address: it offers GitHub\'s form');
  console.log((await dialog.locator('small').innerText()).replaceAll('\n',' | '));
  const said=()=>dialog.getByRole('status').innerText();
  await dialog.locator('.send').click();
  for(let i=0;i<200&&['','Sending'].includes(await said());i++) await sleep(200);
  const words=await said();
  console.log('It says:',words);
  if(wanted==='sent') assert.match(words,/^Sent, thank you/);
  else { assert.equal(words,'No connection. Your text is still here.'); assert.match(await dialog.getByLabel('What went wrong?').inputValue(),/please ignore/); }
} finally { app.kill(); }
await sleep(1000);
process.exit(0);
