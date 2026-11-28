import { managedRelay } from './managed-relay.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch, until } from './chromium.mjs';
import { workflows } from './workflows.mjs';
import { teamWorkflows } from './team.mjs';

const directory = await mkdtemp(join(process.env.QA_TEMP_DIR || tmpdir(),'sitesathi-e2e-'));
const port = process.env.E2E_PORT || '3217';
const url = 'http://127.0.0.1:'+port;
const server = spawn(process.execPath,['dist/server.mjs'],{windowsHide:true,stdio:'inherit',
  env:{...process.env,HOST:'127.0.0.1',PORT:port,VERCEL:'',PUBLIC_ORIGIN:'',SUPABASE_URL:'',
    SUPABASE_SERVICE_ROLE_KEY:'',SITESATHI_DB_PATH:join(directory,'state.sqlite')}});
const closed = once(server,'exit');
async function desktopOrMobile(mobile=false) {
  const browser=await launch();
  await browser.send('Emulation.setDeviceMetricsOverride',{width:mobile?390:1440,height:mobile?844:900,mobile,deviceScaleFactor:1});
  browser.install=fn=>browser.send('Page.addScriptToEvaluateOnNewDocument',{source:'('+fn.toString()+')()'});
  browser.open=async url=>{
    await browser.send('Page.navigate',{url});
    await until(()=>browser.evaluate(()=>document.readyState==='complete' && !!document.querySelector('#root')),'loaded page');
  };
  if(process.env.E2E_NODE_RELAY==='1') await managedRelay(browser,url);
  return browser;
}
try {
  await until(()=>fetch(url+'/healthz',{signal:AbortSignal.timeout(1000)}).then(r=>r.ok).catch(()=>false),'server');
  for(const mobile of [false,true]) {
    const browser = await desktopOrMobile(mobile);
    try {
      console.log('Running '+(mobile?'mobile':'desktop')+' scenarios');
      await workflows(browser,url,mobile);
      console.log('PASS '+(mobile?'mobile':'desktop')+' delivery, wage, reminder, reload, session isolation and simulated recognition workflows.');
    } catch(error) {
      console.error(await browser.evaluate(()=>document.body.innerText.slice(-3500)));
      throw error;
    } finally { await browser.close(); }
  }
  const owner=await desktopOrMobile();
  try {
    const member=await desktopOrMobile();
    try {
      await teamWorkflows(owner,member,url);
      console.log('PASS team creation, invitation, shared records, logout, login and theme persistence.');
    } catch(error) {
      for(const b of [owner,member]) console.error(await b.evaluate(()=>document.body.innerText.slice(-2500)));
      throw error;
    } finally { await member.close(); }
  } finally { await owner.close(); }
} finally {
  server.kill();
  await closed;
  await rm(directory,{recursive:true,force:true,maxRetries:3,retryDelay:100});
}
