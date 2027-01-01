// Starts a code on the full store as after an update, and times the stocks opened at once: node opened.mjs CODE DATA PORT SYMBOLS...
import {spawn} from 'node:child_process'; import {DatabaseSync} from 'node:sqlite'; import {createRequire} from 'node:module'; const {chromium}=createRequire(process.cwd()+'/')('playwright-core');
const [code,data,port,...syms]=process.argv.slice(2), site=`http://localhost:${port}`;
const d=new DatabaseSync(data+'/stock-desk.sqlite'); d.exec("UPDATE prices SET reading='1 old'; UPDATE published SET built='2026-12-31T00:04:19Z'"); d.close();
const t0=Date.now(), app=spawn('node',['--no-warnings','src/server/main.ts'],{cwd:code,env:{...process.env,DATA_DIR:data,PORT:port,SEC:'0'},stdio:'ignore'});
for(;;){try{await fetch(site);break;}catch{await new Promise(r=>setTimeout(r,50));}}
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']}), t=await b.newPage();
for(const [n,s] of syms.entries()){ const a=Date.now(); if(!n) await t.goto(`${site}/#${s}`,{waitUntil:'commit'}); else await t.evaluate(x=>{location.hash=x},s);
  const w=async f=>{try{await t.waitForFunction(f,s,{timeout:60000,polling:50});return Date.now()-a;}catch{return 'never';}};
  console.log(code.split('/').at(-1),s,'name',await w(x=>document.querySelector('#title')?.textContent.startsWith(x+' ')),'years',await w(()=>/20\d\d/.test(document.querySelector('#years')?.textContent??'')),'chart',await w(()=>!!document.querySelector('#chartside:not(.waiting) #legend span')),'at',Date.now()-t0); }
await b.close(); app.kill(); setTimeout(()=>process.exit(),1500);
