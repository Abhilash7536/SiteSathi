import assert from 'node:assert/strict';
import { until } from './chromium.mjs';

function controls(browser) {
  const {evaluate}=browser;
  const click=name=>until(()=>evaluate(name=>{
    const button=[...document.querySelectorAll('button')].find(el=>
      (el.getAttribute('aria-label')||el.textContent.trim())===name && !el.disabled && el.getClientRects().length);
    if(!button) return false;
    button.click();
    return true;
  },name),name);
  const field=(label,value)=>until(()=>evaluate((label,value)=>{
    const element=[...document.querySelectorAll('input,select')].find(el=>
      el.getClientRects().length && (el.getAttribute('aria-label')===label || el.labels?.[0]?.childNodes[0]?.textContent.trim()===label));
    if(!element) return false;
    const isSelect=element.tagName==='SELECT';
    const proto=isSelect?HTMLSelectElement.prototype:HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto,'value').set.call(element,value);
    element.dispatchEvent(new Event(isSelect?'change':'input',{bubbles:true}));
    return true;
  },label,value),label);
  const text=()=>evaluate(()=>document.body.innerText);
  const sees=name=>until(async()=>(await text()).includes(name),name);
  return {click,field,sees,text};
}

export async function teamWorkflows(owner,member,url) {
  const a=controls(owner), b=controls(member);
  const suffix=crypto.randomUUID().slice(0,8);
  const ownerName='owner'+suffix, memberName='member'+suffix;
  const password='SiteQA!'+suffix+'4x';
  for(const browser of [owner,member]) {
    await browser.install(()=>{});
    await browser.open(url);
  }
  await a.click('Supervisor sign-in');
  await a.click('Create site');
  await a.field('Site name','River Annex');
  await a.field('Your name','Leena');
  await a.field('Username',ownerName);
  await a.field('Password',password);
  await a.click('Create shared site');
  await a.sees('Site overview');
  await a.click('Settings');
  await a.field('Theme','dark');
  const dark=()=>owner.evaluate(()=>document.documentElement.dataset.theme==='dark');
  await until(dark,'dark theme');
  await owner.open(url);
  await a.sees('Site overview');
  assert.equal(await dark(),true,'Dark theme persists after reload');
  await a.click('Settings');
  assert.equal(await owner.evaluate(()=>document.querySelector('option[value="dark"]').parentElement.value),'dark');
  await a.click('Generate invitation code');
  const code=await until(()=>owner.evaluate(()=>{
    const out=document.querySelector('[aria-label="Invitation code"]');
    return (out?.value||out?.textContent||'').trim() || false;
  }),'invitation code');
  await b.click('Supervisor sign-in');
  await b.click('Join site');
  await b.field('Invitation code',code);
  await b.field('Your name','Dev');
  await b.field('Username',memberName);
  await b.field('Password',password);
  await b.click('Join shared site');
  await b.sees('Site overview');
  await b.click('Reminders');
  await b.field('Reminder title','Joint pour inspection');
  await b.field('Due date and time','2030-08-02T15:00');
  await b.click('Save reminder');
  await b.click('Confirm and save');
  await b.sees('Saved to your workspace.');
  await owner.open(url);
  await a.click('Reminders');
  await a.sees('Joint pour inspection');
  await b.click('Settings');
  await b.click('Sign out');
  await until(()=>member.evaluate(async()=>{
    const response=await fetch('/api/site',{headers:{'x-site-mode':'team'}});
    return response.status===401;
  }),'revoked team access');
  await b.click('Reminders');
  await b.sees('No reminders yet.');
  assert.equal((await b.text()).includes('Joint pour inspection'),false);
  await b.click('Settings');
  await b.click('Sign in');
  await b.field('Username',memberName);
  await b.field('Password',password);
  await b.click('Sign in to site');
  await b.sees('Site overview');
  await b.click('Reminders');
  await b.sees('Joint pour inspection');
  assert.deepEqual(owner.errors,[]);
  assert.deepEqual(member.errors,[]);
}
