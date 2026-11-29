import assert from 'node:assert/strict';
import { until } from './chromium.mjs';

export function mockSpeech() {
  window.SpeechRecognition = class {
    start() {
      window.__recognizer = this;
      this.starts = (this.starts || 0) + 1;
      if (window.__denySpeech) setTimeout(() => { this.onerror({error:'not-allowed'}); this.onend(); }, 0);
    }
    stop() { this.onend?.(); }
    abort() { this.onend?.(); }
  };
}

export async function workflows(browser, url, mobile) {
  const { evaluate } = browser;
  const click = (name, selector='button') => until(() => evaluate((name,selector) => {
    const el = [...document.querySelectorAll(selector)].find(el =>
      (el.getAttribute('aria-label') || el.textContent.trim()) === name && !el.disabled && el.getClientRects().length);
    if (!el) return false;
    el.click();
    return true;
  },name,selector),name);
  const fill = (selector,value) => evaluate((selector,value) => {
    const el = document.querySelector(selector);
    if (!el) throw Error('Missing field '+selector);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,value);
    el.dispatchEvent(new Event('input',{bubbles:true}));
  },selector,value);
  const command = async value => {
    await fill('[aria-label="Voice or typed command"]',value);
    await click('Send command');
  };
  const state = () => evaluate(async()=> (await (await fetch('/api/site',{cache:'no-store'})).json()));
  const waitState = (condition,description) => until(async()=>condition(await state()),description);
  const reply = (regex) => until(async()=> regex.test(await evaluate(()=> document.querySelector('.transcript [aria-live]')?.textContent || '')),String(regex));
  const nav = async name => {
    if (mobile) await click('Open navigation');
    await click(name,'nav button');
  };
  const onPage = expected => until(async()=> (await evaluate(()=>document.body.innerText)).includes(expected),expected);
  const speak = async transcript => {
    await click('Start recording');
    await onPage('Listening');
  assert.equal(await evaluate(()=>{
    const rec=window.__recognizer;
    rec.onerror({error:'no-speech'}); rec.onend();
    return rec.starts;
  }),2,'early silence restarts recognition once');
    await evaluate(transcript=> {
      const result = Object.assign([{transcript}],{isFinal:true});
      window.__recognizer.onresult({resultIndex:0,results:[result]});
      window.__recognizer.stop();
    },transcript);
  };
  await browser.install(mockSpeech);
  await browser.open(url);
  await click('Open dashboard');
  assert.equal(await evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'No horizontal overflow');
  await speak('Sharma se 100 cement bags aane the, 92 aaye aur 3 damaged hain');
  await reply(/89/);
  assert.equal((await state()).deliveries.length,0);
  await click('Start recording');
  await onPage('Listening');
  const correctionSegment = (parts) => evaluate(parts => {
    const results = parts.map(transcript => Object.assign([{transcript}],{isFinal:true}));
    window.__recognizer.onresult({resultIndex:results.length-1,results});
  },parts);
  await correctionSegment(['Nahi, 92 nahi,']);
  await onPage('Listening');
  await correctionSegment(['Nahi, 92 nahi,','95 bags aaye hain.']);
  await until(async()=>/Missing\s+5\s+Excess\s+0\s+Usable\s+92/u.test(
    await evaluate(()=>document.querySelector('[aria-label="Delivery draft"]').innerText)
  ),'corrected delivery preview');
  assert.equal((await state()).deliveries.length,0);
  await speak('Haan, save kar do');
  await waitState(s=>s.deliveries.length===1,'delivery saved');
  assert.deepEqual((( { expected,received,damaged })=>[expected,received,damaged])((await state()).deliveries[0]),[100,95,3]);
  await speak('Monday subah 10 baje supplier ko call karna yaad dilana');
  await reply(/10:00|10 am/i);
  assert.equal((await state()).reminders.length,0);
  await click('Confirm and save');
  await waitState(s=>s.reminders.length===1,'reminder saved');
  const monday=(await state()).reminders[0];
  await speak('Monday ki jagah Tuesday subah 11 baje kar do');
  await reply(/11:00|11 am/i);
  assert.equal((await state()).reminders[0].dueAt,monday.dueAt);
  await click('Confirm and save');
  await waitState(s=>s.reminders.length===1 && s.reminders[0].id===monday.id && s.reminders[0].dueAt!==monday.dueAt,'rescheduled original reminder');
  const localDate = new Date(Date.parse((await state()).reminders[0].dueAt)+330*60000);
  assert.deepEqual([localDate.getUTCDay(),localDate.getUTCHours(),localDate.getUTCMinutes()],[2,11,0]);
  await speak('Ramesh ki total majdoori 4200 rupaye hai aur 2000 de diye hain');
  await reply(/2,?200/);
  await command('cancel');
  await until(()=>evaluate(()=>!document.querySelector('[aria-label="Proposed entry"]')),'cancelled wage draft');
  assert.equal((await state()).wages.length,0);
  await command('Ramesh ki total majdoori 4200 rupaye hai aur 2000 de diye hain');
  await click('Confirm and save');
  await waitState(s=>s.wages.length===1,'wage saved');
  await browser.open(url);
  await onPage('Site overview');
  await command('Ramesh ko kitne paise dene baaki hain?');
  await reply(/2,?200/);
  await nav('Inventory');
  await onPage('Sharma');
  await nav('Reminders');
  await click('Go back one screen');
  await onPage('Delivery register');
  await evaluate(()=>window.history.back());
  await onPage('Site overview');
  await evaluate(()=>window.history.forward());
  await onPage('Delivery register');
  await nav('Labour');
  await fill('[name="worker"]','Mina');
  await fill('[name="amount"]','750');
  await fill('[name="paid"]','800');
  await click('Save wage');
  assert.equal((await state()).wages.length,1);
  await fill('[name="paid"]','300');
  await click('Save wage');
  await evaluate(()=>{
    const send=window.fetch;
    window.__attempts=[];
    window.fetch=async (path,options={})=>{
      const response=await send(path,options);
      if(options.method==='POST') {
        window.__attempts.push(JSON.parse(options.body).id);
        if(window.__attempts.length===1) throw Error('Connection lost after saving');
      }
      return response;
    };
  });
  await click('Confirm and save');
  await onPage('Connection lost after saving');
  await click('Confirm and save');
  await waitState(s=>s.wages.length===2,'manual wage saved');
  const attempts=await until(async()=>{const ids=await evaluate(()=>window.__attempts);return ids.length===2 && ids;},'retry');
  assert.ok(attempts[0]);
  assert.equal(attempts[0],attempts[1]);
  await nav('Reminders');
  await fill('[name="title"]','Material inspection');
  await fill('[name="due"]','2030-06-24T10:30');
  await click('Save reminder');
  await click('Confirm and save');
  await waitState(s=>s.reminders.length===2,'manual reminder saved');
  await click('Reschedule Material inspection');
  await fill('.inlineForm input','2030-06-25T11:00');
  await click('Review change');
  await click('Confirm and save');
  await waitState(s=>s.reminders.some(r=>r.title==='Material inspection' && r.dueAt==='2030-06-25T05:30:00.000Z'),'manual reschedule');
  await nav('Overview');
  await evaluate(()=>{ window.__denySpeech=true; });
  await click('Start recording');
  await until(async()=>/permission|denied|microphone access/i.test(await evaluate(()=>document.body.innerText)),'permission denied feedback');
  await evaluate(()=>{window.SpeechRecognition=undefined;window.webkitSpeechRecognition=undefined;});
  await click('Start recording');
  await onPage('Voice input is unavailable');
  await command('Ramesh ko kitne paise dene baaki hain?');
  await reply(/2,?200/);
  const isolated = await (await fetch(url+'/api/site')).json();
  assert.deepEqual([isolated.wages.length,isolated.reminders.length,isolated.deliveries.length],[0,0,0]);
  assert.deepEqual(browser.errors,[]);
}
