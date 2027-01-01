// Pictures for the README: node take.mjs OUT SITE
import {createRequire} from 'node:module'; const {chromium}=createRequire(process.cwd()+'/')('playwright-core');
const [out,site]=process.argv.slice(2);
const b=await chromium.launch({executablePath:process.env.BROWSER??'/usr/bin/google-chrome',args:['--no-sandbox']});
const c=await b.newContext({viewport:{width:1440,height:900},deviceScaleFactor:2,timezoneId:'America/New_York',locale:'en-US',colorScheme:'light',serviceWorkers:'block'});
await c.addInitScript(()=>{ if(!localStorage.getItem('stock-desk:screens')) localStorage.setItem('stock-desk:screens',JSON.stringify([{id:'mine',name:'Growth near the high',folder:'My screens',rules:[{measure:'epsChange0',min:25},{measure:'salesChange0',min:20},{measure:'offHigh',min:-10},{measure:'strength12',min:85},{measure:'avgVolume',min:500000},{measure:'price',min:15}]}])); });
// The app takes the system's own font, and this machine has none fit for a picture. Inter is near to a Mac's.
await c.route(/\.(css|js)(\?|$)/,async r=>{const a=await r.fetch(); await r.fulfill({response:a,body:(await a.text()).replaceAll('system-ui','Inter')});});
await c.grantPermissions(['notifications']); const t=await c.newPage(); t.setDefaultTimeout(8000);
const shot=async(name)=>{await t.mouse.move(700,5); await t.waitForTimeout(600); await t.screenshot({path:`${out}/${name}.png`});};
const step=async(name,f)=>{try{await f(); await shot(name); console.log(name,'ok');}catch(e){console.log(name,String(e).split('\n').slice(0,3).join(' ')); await shot(name+'-failed');}};
const strip=(name)=>t.locator('#strip button:visible',{hasText:name}).first().click();
await t.goto(site+'/#NVDA'); await t.waitForTimeout(9000);
await step('nvda',async()=>{});
await step('groups',async()=>{await t.locator('button:visible',{hasText:/^Reports$/}).first().click(); await t.waitForTimeout(700); await t.getByText(/^Industry groups/).locator('visible=true').first().click(); await t.waitForTimeout(6000);});
await step('alert',async()=>{await t.locator('button:visible',{hasText:/^Lists$/}).first().click(); await t.getByText('Watchlist',{exact:true}).locator('visible=true').last().click(); await t.waitForTimeout(1500); await strip('Alerts'); await t.waitForTimeout(800); const box=await t.locator('#chartside').boundingBox(); await t.mouse.click(box.x+box.width*.6,box.y+box.height*.33,{button:'right'}); const f=t.locator('input[type=text][aria-label="Price ($)"]:visible'); await f.fill(process.env.LEVEL??'170'); await f.press('Enter'); await t.waitForTimeout(1500); await t.keyboard.press('Escape'); await t.mouse.click(700,5); await t.waitForTimeout(4000);});
await step('screen',async()=>{await t.evaluate(()=>{localStorage.removeItem('panel'); localStorage.removeItem('stock-desk:alerts');}); await t.reload(); await t.waitForTimeout(4000); await t.locator('button:visible',{hasText:/^Screens$/}).first().click(); await t.waitForTimeout(700); const see=(x)=>t.getByText(x,{exact:true}).locator('visible=true').first(); if(!await see('Growth near the high').isVisible().catch(()=>false)) await see('My screens').click(); await see('Growth near the high').click(); await t.waitForTimeout(6000); await t.getByText('Composite',{exact:true}).locator('visible=true').last().click(); await t.waitForTimeout(1500); await t.getByText(process.env.OPEN??'Arista Networks, Inc.',{exact:true}).locator('visible=true').last().click(); await t.waitForTimeout(6000);});
await step('rules',async()=>{await t.locator('[aria-label^="More for Growth near"]').first().click(); await t.waitForTimeout(600); await t.getByText('Edit rules',{exact:true}).last().click(); await t.waitForTimeout(2500);});
await b.close();
