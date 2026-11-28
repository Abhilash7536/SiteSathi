import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { launch, until } from './chromium.mjs';

const directory=await mkdtemp(join(tmpdir(),'sitesathi-browser-ops-'));
const port=process.env.OPERATIONS_TEST_PORT||'39821';
const url='http://127.0.0.1:'+port;
const server=spawn(process.execPath,['dist/server.mjs'],{env:{...process.env,HOST:'127.0.0.1',PORT:port,PUBLIC_ORIGIN:'',VERCEL:'',SUPABASE_URL:'',SUPABASE_SERVICE_ROLE_KEY:'',SITESATHI_DB_PATH:join(directory,'state.sqlite')},windowsHide:true,stdio:'inherit'});
const stopped=once(server,'exit');
let browser;
try {
  await until(async()=>fetch(url+'/healthz',{signal:AbortSignal.timeout(1500)}).then(r=>r.ok).catch(()=>false),'server ready');
  console.log('Server ready; opening browser');
  browser=await launch();
  console.log('Browser ready; opening workspace');
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  // Some managed browsers cannot reach a sibling loopback listener. In that
  // environment the relay loads the production bundle and forwards its API
  // requests to the same production HTTP listener using this Node process.
  if(process.env.E2E_NODE_RELAY==='1') {
    const assets=await readdir('dist/web/assets');
    const script=await readFile('dist/web/assets/'+assets.find(s=>s.endsWith('.js')),'utf8');
    const css=await readFile('dist/web/assets/'+assets.find(s=>s.endsWith('.css')),'utf8');
    await browser.evaluate((css)=>{
      const root=document.createElement('div');root.id='root';document.body.appendChild(root);
      const style=document.createElement('style');style.textContent=css;document.head.appendChild(style);
      window.requests=[];window.replies=new Map();
      window.fetch=(path,options={})=>new Promise(resolve=>{
        const id=String(window.requests.length)+Math.random();
        window.replies.set(id,resolve);
        window.requests.push({id,path,options:{method:options.method,headers:options.headers,body:options.body}});
      });
    },css);
    let cookie='';
    let polling=false;
    const relay=setInterval(async()=>{
      if(polling)return;
      polling=true;
      try {
        const requests=await browser.evaluate(()=>window.requests.splice(0));
        for(const req of requests) {
          const r=await fetch(new URL(req.path,url),{...req.options,headers:{...req.options.headers,cookie,origin:url}});
          if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
          const body=await r.text();
          await browser.evaluate((id,body,status)=>{window.replies.get(id)(new Response(body,{status}));window.replies.delete(id);},req.id,body,r.status);
        }
      } catch { clearInterval(relay); } finally {polling=false;}
    },40);
    relay.unref();
    await browser.send('Runtime.evaluate',{expression:script});
  } else {
    await Promise.race([browser.send('Page.navigate',{url}),new Promise((_,reject)=>{const timeout=setTimeout(()=>reject(Error('Browser navigation timed out.')),15000);timeout.unref();})]);
  }
  console.log('Workspace loaded');
  const click=async (label,selector='button')=>until(()=>browser.evaluate((label,selector)=>{
    const button=[...document.querySelectorAll(selector)].find(el=>el.textContent.trim()===label&&!el.disabled&&el.getClientRects().length);
    if(!button)return false;button.click();return true;
  },label,selector),label);
  const saved=async()=>until(()=>browser.evaluate(()=>document.querySelector('.operations [role="status"]')?.textContent==='Record saved.'),'saved record');
  async function field(label,value) {
    await until(()=>browser.evaluate((label,value)=>{
      const el=[...document.querySelectorAll('.op-editor label')].find(n=>[...n.childNodes].filter(c=>c.nodeType===3).map(c=>c.textContent).join('').trim()===label)?.querySelector('input,select');
      if(!el) return false;
      const proto=el.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value);
      el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));
      return true;
    },label,value),'field '+label);
  }
  async function reviewSave() {
    await click('Review entry','.op-editor button');
    await click('Confirm and save','.op-editor button');
    await saved();
  }
  await click('Open dashboard');
  console.log('Dashboard entered');
  await click('Labour','nav button');
  await click('Register worker','.operations button');
  await field('Worker name','Asha Das');await field('Role','Mason');await field('Daily wage rate (₹)','800');
  await click('Review entry','.op-editor button');
  assert.equal(await browser.evaluate(async()=>(await (await fetch('/api/site')).json()).workers.length),0);
  await click('Confirm and save','.op-editor button');await saved();
  await click('Mark attendance','.operations button');await reviewSave();
  await click('Record payment','.operations button');await field('Payment amount (₹)','250');await reviewSave();
  await click('Expenses','nav button');await click('Record expense','.operations button');
  await field('Amount (₹)','450');await field('Description','Tile transport');await field('Payment status','unpaid');await reviewSave();
  await click('Mark expense paid','.operations button');await reviewSave();
  await click('Progress & safety','nav button');await click('Add activity','.operations button');
  await field('Construction activity','Check slab formwork');await field('Daily progress note (optional)','East wing complete');await reviewSave();
  await click('Update activity','.operations button');await field('New status','done');await reviewSave();
  await click('Record incident','.operations button');await field('Worker name','Asha Das');await field('Incident description','Trip at entry');await reviewSave();
  await click('Update follow-up','.operations button');await reviewSave();
  await click('Inventory','nav button');
  await until(()=>browser.evaluate(()=>{
    const form=document.querySelector('input[name="supplier"]')?.form;
    if(!form)return false;
    for(const [key,value] of Object.entries({supplier:'Sharma',material:'Cement',expected:'100',received:'95',damaged:'3'}))form.elements.namedItem(key).value=value;
    form.requestSubmit();return true;
  }),'delivery form');
  await click('Confirm and save','.review button');
  await until(()=>browser.evaluate(()=>document.querySelector('.register')?.innerText.includes('Sharma')),'confirmed delivery');
  await click('Record consumption','.operations button');await field('Quantity used','12');await reviewSave();
  assert.ok(await browser.evaluate(()=>document.querySelector('.op-metrics')?.innerText.includes('80 bags')));
  await click('Reports','nav button');
  await until(()=>browser.evaluate(()=>document.querySelector('.operations')?.innerText.includes('Tile transport')),'daily report');
  const snapshot=await browser.evaluate(async()=>(await (await fetch('/api/site')).json()));
  assert.equal(snapshot.attendance[0].earned,800);assert.equal(snapshot.payments[0].amount,250);
  assert.equal(snapshot.expenses[0].status,'paid');assert.equal(snapshot.tasks[0].status,'done');
  assert.equal(snapshot.incidents[0].status,'closed');assert.deepEqual(browser.errors,[]);
  assert.equal(snapshot.consumptions[0].quantity,12);
  console.log('PASS · browser operations: registration, pre-save review, attendance, payment, expense settlement, progress notes, safety follow-up, stock consumption and daily report.');
} catch(error) {
  if(browser)console.error('Browser state:',await browser.evaluate(()=>document.body.innerText.slice(-2000)),browser.errors);
  throw error;
} finally {
  if(browser)await browser.close();
  server.kill();await stopped;await rm(directory,{recursive:true,force:true});
}
