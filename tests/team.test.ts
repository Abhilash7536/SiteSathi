import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { GET, POST } from '../server/team-route';
import { GET as getSite, POST as saveSite } from '../app/api/site/route';

const directory = mkdtempSync(join(tmpdir(), 'sitesathi-team-'));
const path = join(directory, 'ledger.sqlite');
before(() => {
  Object.assign(process.env, { SITESATHI_DB_PATH:path, SUPABASE_URL:'', SUPABASE_SERVICE_ROLE_KEY:'', VERCEL:'' });
});
after(() => rmSync(directory, {recursive:true,force:true}));
const origin = 'https://sitesathi.example';
const password = 'persistence-and-privacy';
function request(cookie='', payload?:unknown, extra:Record<string,string>={}) {
  return new Request(origin + '/api/team', { method: payload === undefined ? 'GET':'POST',
    headers: {origin, cookie, 'content-type':'application/json',...extra}, body: JSON.stringify(payload) });
}
const cookieOf = (r:Response) => r.headers.get('set-cookie')!.split(';')[0];
async function create(username:string) {
  const response = await POST(request('', {action:'create',siteName:'Pune site',name:'Site owner',username,password}));
  assert.equal(response.status,200,await response.clone().text());
  assert.match(response.headers.get('set-cookie')!,/HttpOnly/);
  assert.match(response.headers.get('set-cookie')!,/Secure/);
  assert.equal((await response.json()).user.role,'owner');
  return cookieOf(response);
}
test('invitation grants one member shared access, with isolated teams and revocable login', async () => {
  const owner = await create('Mansi');
  const team = {'x-site-mode':'team'};
  assert.equal((await getSite(request('',undefined,team))).status,401);
  const invite = (await (await POST(request(owner, {action:'invite'}))).json()).invite;
  const signup = { action:'join', username:'arun', name:'Arun', password, invite };
  const joined = await POST(request('',signup));
  assert.equal(joined.status,200);
  assert.equal((await joined.json()).user.role,'member');
  const member = cookieOf(joined);
  assert.equal((await POST(request('',{...signup,username:'neha'}))).status,400);
  assert.equal((await POST(request(member,{action:'invite'}))).status,403);
  const delivery={kind:'delivery',supplier:'Sharma',expected:100,received:95,damaged:3,date:'2026-11-28',reference:'SLIP-100'};
  const results=await Promise.all([owner,member].map(cookie=>saveSite(request(cookie,{...delivery,id:randomUUID()},team))));
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  assert.equal((await saveSite(request(member,{...delivery,id:randomUUID(),supplier:' SHARMA ',reference:'slip-100',received:93},team))).status,409);
  assert.equal((await saveSite(request(member,{...delivery,id:randomUUID(),reference:'SLIP-101'},team))).status,200);
  assert.equal((await (await getSite(request(owner,undefined,team))).json()).deliveries.length,2);
  const wage = {kind:'wage',id:randomUUID(),worker:'Mohan',amount:1500,paid:300};
  const write = await saveSite(request(owner,{kind:'batch',id:randomUUID(),username:'arun',commands:[{...wage,username:'arun'}]},team));
  assert.equal(write.status,200);
  assert.equal((await write.json()).activity[0].username,'mansi');
  assert.equal((await (await getSite(request(member,undefined,team))).json()).wages[0].amount,1500);
  assert.equal((await getSite(request(member,undefined,{...team,'x-site-username':'mansi'}))).status,409);
  assert.equal((await (await getSite(request(await create('other-site'),undefined,team))).json()).wages.length,0);
  assert.equal((await (await getSite(request(member))).json()).wages.length,0);
  assert.equal((await POST(request(member,{action:'logout'}))).status,200);
  assert.equal((await getSite(request(member,undefined,team))).status,401);
  assert.equal((await (await GET(request(member))).json()).user,null);
  const login = await POST(request('',{action:'login',username:'ARUN',password}));
  assert.equal(login.status,200);
  assert.equal((await (await GET(request(cookieOf(login)))).json()).site.name,'Pune site');
});
test('validates credentials, origins, expiry, duplicate usernames and hosted availability',async () => {
  const owner = await create('expiry-owner');
  assert.equal((await POST(request('',{action:'create',siteName:'Elsewhere',name:'Me',username:'expiry-owner',password}))).status,409);
  assert.equal((await POST(request(owner,{action:'invite'},{origin:'https://other.example'}))).status,403);
  assert.equal((await POST(request('',{action:'login',username:'expiry-owner',password:'long-but-wrong'}))).status,401);
  assert.equal((await POST(request('',{action:'create',siteName:'x',name:'X',username:'bad name',password}))).status,400);
  const token = (await (await POST(request(owner,{action:'invite'}))).json()).invite;
  const db = new DatabaseSync(path);
  db.prepare('UPDATE team_invites SET expires_at = 1').run();
  db.close();
  assert.equal((await POST(request('',{action:'join',username:'late',name:'Late user',password,invite:token}))).status,400);
  process.env.VERCEL = '1';
  try {
    assert.equal((await GET(request(owner))).status,503);
    assert.equal((await getSite(request(owner,undefined,{'x-site-mode':'team'}))).status,503);
  } finally { process.env.VERCEL = ''; }
});
test('throttles repeated attempts for the same login',async () => {
  let status = 0;
  for (let i=0;i<10 && status!==429;i++) status=(await POST(request('',{action:'login',username:'guess-me',password}))).status;
  assert.equal(status,429);
});
