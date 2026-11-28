import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export async function until(check, description, timeout = 10000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = await check();
    if (value) return value;
    await sleep(80);
  }
  throw new Error('Timed out waiting for ' + description);
}

export async function launch() {
  const executable = process.env.BROWSER_PATH || [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/usr/bin/chromium', '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find(existsSync);
  assert.ok(executable, 'Set BROWSER_PATH to an installed Chromium browser.');
  const profile = await mkdtemp(join(process.env.QA_TEMP_DIR || tmpdir(), 'sitesathi-browser-'));
  const child = spawn(executable, ['--headless','--disable-gpu','--disable-extensions',
    '--no-first-run','--disable-breakpad','--remote-debugging-port=0','--user-data-dir=' + profile,
    'about:blank'], {windowsHide:true, stdio:'ignore'});
  const closed = new Promise(resolve => child.once('exit', resolve));
  let socket;
  async function close() {
    socket?.close();
    child.kill();
    await Promise.race([closed, sleep(2000)]);
    await rm(profile, {recursive:true, force:true, maxRetries:5, retryDelay:200}).catch(() => {});
  }
  try {
    const port = await until(async () => {
      if (child.exitCode !== null) throw Error('Browser exited with ' + child.exitCode);
      return (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split('\n')[0];
    }, 'Chromium debugging port');
    const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list', {signal:AbortSignal.timeout(6000)})).json();
    socket = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, {once:true});
      socket.addEventListener('error', reject, {once:true});
    });
    let sequence = 0;
    const pending = new Map();
    const events = new Map();
    const errors = [];
    socket.addEventListener('message', ({data}) => {
      const item = JSON.parse(data);
      events.get(item.method)?.(item.params);
      if (item.method === 'Runtime.exceptionThrown') errors.push(item.params.exceptionDetails.exception?.description || item.params.exceptionDetails.text);
      if (pending.has(item.id)) {
        const {resolve,reject,timer} = pending.get(item.id);
        clearTimeout(timer);
        pending.delete(item.id);
        if (item.error) reject(Error(item.error.message)); else resolve(item.result);
      }
    });
    function send(method, params = {}) {
      const id = ++sequence;
      return new Promise((resolve,reject) => {
        const timer=setTimeout(()=>{
          pending.delete(id);
          reject(Error('Browser timed out on '+method));
        },15000);
        pending.set(id,{resolve,reject,timer});
        socket.send(JSON.stringify({id,method,params}));
      });
    }
    async function evaluate(fn, ...args) {
      const expression = '(' + fn.toString() + ')(...' + JSON.stringify(args) + ')';
      const result = await send('Runtime.evaluate', {expression,returnByValue:true,awaitPromise:true});
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    }
    await send('Page.enable');
    await send('Runtime.enable');
    return {send, evaluate, close, errors, on:(method,handler)=>events.set(method,handler)};
  } catch (error) { await close(); throw error; }
}
