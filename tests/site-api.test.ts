import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GET, POST } from '../app/api/site/route';

const endpoint = 'http://localhost:3000/api/site';
const directory = mkdtempSync(join(tmpdir(), 'sitesathi-'));
const request = (cookie = '') => new Request(endpoint, { headers: { cookie } });
function post(cookie: string, data: unknown, origin = 'http://localhost:3000') {
  return POST(new Request(endpoint, {
    method: 'POST', headers: { cookie, origin, 'content-type': 'application/json' },
    body: JSON.stringify(data),
  }));
}
async function newSite() {
  const response = await GET(request());
  assert.equal(response.status, 200);
  assert.match(response.headers.get('set-cookie')!, /HttpOnly/);
  return response.headers.get('set-cookie')!.split(';')[0];
}
before(() => {
  process.env.SITESATHI_DB_PATH = join(directory, 'site.sqlite');
  process.env.SUPABASE_URL = '';
  process.env.SUPABASE_SERVICE_ROLE_KEY = '';
  process.env.VERCEL = '';
});
after(() => {

  rmSync(directory, { recursive: true, force: true });
});

describe('site API', () => {
  it('saves once across retries, prevents ID reuse, and isolates two sites', async () => {
    const cookie = await newSite();
    const delivery = { kind: 'delivery', id: randomUUID(), supplier: 'Shah', expected: 20, received: 18, damaged: 1 };
    assert.equal((await post(cookie, delivery)).status, 200);
    assert.equal((await (await post(cookie, delivery)).json()).deliveries.length, 1);
    assert.equal((await post(cookie, { ...delivery, received: 17 })).status, 409);
    assert.equal((await (await GET(request(cookie))).json()).deliveries[0].received, 18);
    assert.deepEqual((await (await GET(request(await newSite()))).json()).deliveries, []);
  });
  it('rejects external writes, impossible quantities, and fractional paise', async () => {
    const cookie = await newSite();
    const wage = { kind: 'wage', id: randomUUID(), worker: 'Arun', amount: 100, paid: 25 };
    assert.equal((await post(cookie, wage, 'https://example.org')).status, 403);
    assert.equal((await post(cookie, { ...wage, paid: 101 })).status, 400);
    assert.equal((await post(cookie, { ...wage, paid: 4.123 })).status, 400);
    assert.equal((await post(cookie, { kind: 'delivery', id: randomUUID(), supplier: 'Test', expected: 10, received: 3, damaged: 4 })).status, 400);
    assert.equal((await (await post(cookie, wage)).json()).wages[0].paid, 25);
  });
  it('reschedules a reminder and ignores a replay after a later reschedule', async () => {
    const cookie = await newSite();
    const id = randomUUID();
    const initial = { kind: 'reminder', id, title: 'Check delivery', dueAt: '2028-04-03T09:00:00Z' };
    const change = { kind: 'reschedule', id, requestId: randomUUID(), dueAt: '2028-04-04T09:00:00Z' };
    assert.equal((await post(cookie, change)).status, 404);
    assert.equal((await post(cookie, initial)).status, 200);
    assert.equal((await post(cookie, change)).status, 200);
    const later = { ...change, requestId: randomUUID(), dueAt: '2028-04-06T09:00:00Z' };
    assert.equal((await post(cookie, later)).status, 200);
    assert.equal((await (await post(cookie, change)).json()).reminders[0].dueAt, '2028-04-06T09:00:00.000Z');
  });
});
it('keeps demo seeding and reset out of the live ledger', async () => {
  const demo = { 'x-site-mode': 'demo' };
  const liveCookie = await newSite();
  const action = (kind: string) => ({ kind, id: randomUUID() });
  assert.equal((await post(liveCookie, action('resetDemo'))).status, 403);
  const session = await GET(new Request(endpoint, { headers: demo }));
  const cookie = session.headers.get('set-cookie')!.split(';')[0];
  async function demoPost(kind: string) {
    const response = await POST(new Request(endpoint, { method: 'POST',
      headers: { ...demo, cookie, origin: 'http://localhost:3000', 'content-type':'application/json' },
      body: JSON.stringify(action(kind)) }));
    assert.equal(response.status, 200);
    return response.json();
  }
  const seed = await demoPost('seedDemo');
  assert.equal(seed.deliveries.length, 1);
  assert.equal(seed.attendance.length, 1);
  assert.equal(seed.deliveries[0].usable, 47);
  assert.equal((await demoPost('seedDemo')).wages.length, seed.wages.length);
  assert.equal((await demoPost('resetDemo')).deliveries.length, 0);
  assert.equal((await (await GET(request(liveCookie))).json()).deliveries.length, 0);
});
it('commits related commands once or rolls them all back', async () => {
  const cookie = await newSite();
  const wage = { kind: 'wage', id: randomUUID(), worker: 'Sona', amount: 500, paid: 0 };
  const payment = { kind: 'payment', id: randomUUID(), worker: 'Sona', amount: 500, date: '2028-01-01' };
  const batch = { kind: 'batch', id: randomUUID(), commands: [wage, payment] };
  assert.equal((await post(cookie, { ...batch, commands: [wage, {...payment, amount: 501}] })).status, 400);
  assert.equal((await (await GET(request(cookie))).json()).wages.length, 0);
  assert.equal((await post(cookie, batch)).status, 200);
  assert.equal((await (await post(cookie, batch)).json()).payments.length, 1);
  assert.equal((await post(cookie, { ...batch, commands: [wage] })).status, 409);
  for (const command of [batch, { kind:'resetDemo', id: randomUUID() }]) {
    assert.equal((await post(cookie, { ...batch, id: randomUUID(), commands: [command] })).status, 400);
  }
});
it('retries a hosted version conflict without mutating or duplicating the requested entries', async (t) => {
  const cookie = await newSite();
  process.env.SUPABASE_URL = 'https://storage.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key';
  t.after(() => {
    process.env.SUPABASE_URL = '';
    process.env.SUPABASE_SERVICE_ROLE_KEY = '';
  });
  let revision = 0;
  let stored: unknown;
  let saves = 0;
  t.mock.method(globalThis, 'fetch', async (url: URL, options: RequestInit) => {
    assert.equal(url.hostname, 'storage.invalid');
    assert.equal(new Headers(options.headers).get('apikey'), 'test-service-key');
    const body = JSON.parse(String(options.body));
    assert.match(body.p_site, /^[0-9a-f]{64}$/);
    if (url.pathname.endsWith('_read')) return Response.json(stored ? {revision, ledger: stored} : null);
    assert.equal(body.p_revision, revision);
    if (++saves === 1) return Response.json(false);
    revision++;
    stored = body.p_ledger;
    return Response.json(true);
  });
  const taskId = randomUUID();
  const batch = { kind:'batch', id:randomUUID(), commands:[
    {kind:'task', id:taskId, title:'Review slab', due:'2028-01-01', date:'2028-01-01', status:'open', note:''},
    {kind:'task-update', id:randomUUID(), taskId, status:'done', date:'2028-01-01', note:'Complete'},
  ]};
  assert.equal((await post(cookie, batch)).status, 200);
  const retry = await post(cookie, batch);
  assert.equal(retry.status, 200);
  assert.equal((await retry.json()).tasks[0].status, 'done');
  assert.equal(saves, 2);
});

it('fails closed on Vercel when hosted storage is missing', async () => {
  process.env.VERCEL = '1';
  try {
    const result = await GET(request());
    assert.equal(result.status, 503);
    assert.equal(result.headers.get('set-cookie'), null);
  } finally { process.env.VERCEL = ''; }
});
