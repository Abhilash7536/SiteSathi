import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GET, POST } from '../app/api/site/route';
test('confirmed secondary mutations are atomic, isolated and safe to retry through the site API', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sitesathi-ops-'));
    const config = ['SITESATHI_DB_PATH', 'VERCEL', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'];
    const original = new Map(config.map(key => [key, process.env[key]]));
    for (const key of config)
        delete process.env[key];
    process.env.SITESATHI_DB_PATH = join(dir, 'ledger.sqlite');
    const origin = 'http://localhost:3000';
    const url = origin + '/api/site';
    try {
        const opened = await GET(new Request(url));
        const cookie = opened.headers.get('set-cookie')!.split(';')[0];
        const send = (payload: Record<string, unknown>) => POST(new Request(url, { method: 'POST', headers: { cookie, origin, 'content-type': 'application/json' }, body: JSON.stringify({ ...payload, confirmed: true }) }));
        const date = '2026-11-27';
        const worker = { id: crypto.randomUUID(), kind: 'worker', worker: 'Asha', role: 'Mason', rate: 800 };
        assert.equal((await send(worker)).status, 200);
        assert.equal((await send(worker)).status, 200);
        assert.equal((await send({ ...worker, id: crypto.randomUUID() })).status, 409);
        const attend = { id: crypto.randomUUID(), kind: 'attendance', worker: 'Asha', date, status: 'present' };
        assert.equal((await send(attend)).status, 200);
        const pay = { id: crypto.randomUUID(), kind: 'payment', worker: 'Asha', amount: 500, date };
        const repeated = await Promise.all([send(pay), send(pay)]);
        assert.ok(repeated.every(r => r.status === 200));
        assert.equal((await send({ ...pay, amount: 400 })).status, 409);
        assert.equal((await send({ ...pay, id: crypto.randomUUID(), amount: 301 })).status, 400);
        const read = await GET(new Request(url, { headers: { cookie } }));
        const state = await read.json();
        assert.equal(state.workers.length, 1);
        assert.equal(state.attendance[0].earned, 800);
        assert.equal(state.payments.length, 1);
        assert.equal(state.activity.length, 3);
        assert.equal((await (await GET(new Request(url))).json()).workers.length, 0);
    }
    finally {
        for (const [key, value] of original) {
            if (value === undefined)
                delete process.env[key];
            else
                process.env[key] = value;
        }
        rmSync(dir, { recursive: true, force: true });
    }
});
