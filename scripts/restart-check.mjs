// Exercise the production HTTP boundary and SQLite persistence across two processes.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
const directory = await mkdtemp(join(tmpdir(),'sitesathi-restart-'));
const port = process.env.CHECK_PORT || '3196';
const origin = 'http://127.0.0.1:' + port;
let child;
async function start() {
  child = spawn(process.execPath, ['dist/server.mjs'], { stdio:['ignore','pipe','inherit'],
    env:{ ...process.env, HOST:'127.0.0.1', PORT:port, PUBLIC_ORIGIN:'', VERCEL:'', SUPABASE_URL:'', SUPABASE_SERVICE_ROLE_KEY:'', SITESATHI_DB_PATH:join(directory,'site.sqlite') } });
  for(let attempt=0; attempt<80; attempt++) {
    if(child.exitCode !== null) throw Error('Server exited before ready');
    try { if((await fetch(origin+'/healthz')).ok) return; } catch { /* Wait for server to bind. */ }
    await pause(100);
  }
  throw Error('Server startup timed out');
}
async function stop() {
  if(child && child.exitCode === null && child.signalCode === null) {
    const closed = once(child,'exit');
    child.kill(); await closed;
  }
}
try {
  await start();
  const page = await fetch(origin);
  assert.equal(page.status,200);
  assert.match(await page.text(),/SiteSathi/);
  const site = await fetch(origin+'/api/site');
  assert.equal(site.status,200);
  const cookie = site.headers.get('set-cookie').split(';')[0];
  const record = {kind:'delivery',id:crypto.randomUUID(),supplier:'Restart probe',expected:100,received:95,damaged:3};
  const write = await fetch(origin+'/api/site',{method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify(record)});
  assert.equal(write.status,200,await write.clone().text());
  await stop(); await start();
  const state = await (await fetch(origin+'/api/site',{headers:{cookie}})).json();
  assert.equal(state.deliveries.length,1);
  assert.equal(state.deliveries[0].received-state.deliveries[0].damaged,92);
  assert.equal((await (await fetch(origin+'/api/site')).json()).deliveries.length,0);
  console.log('PASS: keyless production startup, served UI, confirmed write, restart persistence and isolated new session.');
} finally { await stop(); await rm(directory,{recursive:true,force:true}); }

