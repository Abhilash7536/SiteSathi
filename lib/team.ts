import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SiteError } from './site-model';

const DAY = 86400000;
const sessionName = 'sitesathi_team';
const digest = (value:string) => createHash('sha256').update(value).digest('hex');
const token = () => randomBytes(32).toString('hex');
type Member = { scope:string; siteName:string; username:string; name:string; role:'owner'|'member' };

function usingDb<T>(fn:(db:DatabaseSync)=>T):T {
  if (process.env.VERCEL || process.env.SUPABASE_URL || process.env.SUPABASE_SERVICE_ROLE_KEY)
    throw new SiteError(503, 'Team accounts require a server with persistent SQLite storage.');
  const file = resolve(process.env.SITESATHI_DB_PATH || 'data/sitesathi.sqlite');
  mkdirSync(dirname(file), {recursive:true, mode:0o700});
  const db = new DatabaseSync(file);
  try {
    db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS team_sites (scope TEXT PRIMARY KEY, name TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS team_users (username TEXT PRIMARY KEY, name TEXT NOT NULL,
        scope TEXT NOT NULL REFERENCES team_sites(scope), role TEXT NOT NULL CHECK(role IN ('owner','member')),
        salt TEXT NOT NULL, password_hash TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS team_sessions (digest TEXT PRIMARY KEY, username TEXT NOT NULL REFERENCES team_users(username), expires_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS team_invites (digest TEXT PRIMARY KEY, scope TEXT NOT NULL REFERENCES team_sites(scope), expires_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS team_limits (bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires_at INTEGER NOT NULL);`);
    return fn(db);
  } finally { db.close(); }
}
function transaction<T>(db:DatabaseSync, fn:()=>T):T {
  db.exec('BEGIN IMMEDIATE');
  try { const result = fn(); db.exec('COMMIT'); return result; }
  catch (error) { db.exec('ROLLBACK'); throw error; }
}
function sessionKey(request:Request) {
  const cookie = (request.headers.get('cookie') || '').split(';')
    .map(part => part.trim()).find(part => part.startsWith(sessionName+'='))?.slice(sessionName.length+1);
  return cookie && /^[0-9a-f]{64}$/.test(cookie) ? digest(cookie) : '';
}
function current(db:DatabaseSync, request:Request):Member|null {
  const row = db.prepare(`SELECT u.scope, t.name AS siteName, u.username, u.name, u.role
    FROM team_sessions s JOIN team_users u ON u.username=s.username JOIN team_sites t ON t.scope=u.scope
    WHERE s.digest=? AND s.expires_at>?`).get(sessionKey(request),Date.now());
  return row ? {scope:String(row.scope),siteName:String(row.siteName),username:String(row.username),
    name:String(row.name),role:row.role === 'owner' ? 'owner' : 'member'} : null;
}
export function requireTeam(request:Request) {
  return usingDb(db => {
    const user = current(db,request);
    if (!user) throw new SiteError(401,'Sign in to your team workspace.');
    const expected = request.headers.get('x-site-username');
    if (expected && expected.toLowerCase() !== user.username) throw new SiteError(409,'Your team session changed. Reload your workspace.');
    return {scope:user.scope,username:user.username,name:user.name};
  });
}
function publicState(member:Member|null) {
  if (!member) return {user:null};
  return {user:{username:member.username,name:member.name,role:member.role},site:{name:member.siteName}};
}
export const teamState = (request:Request) => usingDb(db => publicState(current(db,request)));
function cookie(request:Request, secret:string) {
  return sessionName + '=' + secret + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + (secret ? 30*DAY/1000 : 0)
    + (new URL(request.url).protocol === 'https:' ? '; Secure' : '');
}
function signIn(db:DatabaseSync,request:Request,member:Member) {
  const secret = token();
  db.prepare('DELETE FROM team_sessions WHERE digest=? OR expires_at<=?').run(sessionKey(request),Date.now());
  db.prepare('INSERT INTO team_sessions VALUES (?,?,?)').run(digest(secret),member.username,Date.now()+30*DAY);
  return {body:publicState(member),cookie:cookie(request,secret)};
}
function displayName(value:unknown,label:string) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length>100 || /[\u0000-\u001f\u007f]/.test(value))
    throw new SiteError(400,'Enter a valid '+label+' (1–100 characters).');
  return value.trim();
}
function usernameOf(value:unknown) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9._-]{3,40}$/.test(value))
    throw new SiteError(400,'Use 3–40 letters, numbers, periods, hyphens or underscores for the username.');
  return value.toLowerCase();
}
function limit(request:Request, action:string, principal:string) {
  usingDb(db => transaction(db,() => {
    const now=Date.now();
    db.prepare('DELETE FROM team_limits WHERE expires_at<=?').run(now);
    const buckets:[string,number][]=[
      ['all',240], ['peer:'+digest(request.headers.get('x-sitesathi-peer') || 'local'),60],
      [action+':'+digest(principal),action === 'invite' ? 15 : 8]
    ];
    for (const [bucket,max] of buckets) {
      const row=db.prepare('SELECT hits FROM team_limits WHERE bucket=?').get(bucket);
      if (row && Number(row.hits)>=max) throw new SiteError(429,'Too many attempts. Try again in 10 minutes.');
      db.prepare(`INSERT INTO team_limits VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET hits=hits+1`)
        .run(bucket,now+600000);
    }
  }));
}
let activeHashes=0;
async function passwordHash(password:string,salt:string) {
  if (activeHashes>=3) throw new SiteError(429,'Sign-in is busy. Try again shortly.');
  activeHashes++;
  try {
    return await new Promise<string>((accept,reject) =>
      scrypt(password,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024},(err,key) => err ? reject(err) : accept(key.toString('hex'))));
  } finally {activeHashes--;}
}
const dummySalt = randomBytes(16).toString('hex');

export async function teamAction(request:Request, data:Record<string,unknown>) {
  const {action} = data;
  if (action==='logout') {
    usingDb(db=>db.prepare('DELETE FROM team_sessions WHERE digest=?').run(sessionKey(request)));
    return {body:{user:null},cookie:cookie(request,'')};
  }
  if (action==='invite') {
    const identity=requireTeam(request);
    limit(request,'invite',identity.username);
    return usingDb(db=>transaction(db,()=>{
      const member=current(db,request);
      if (!member || member.role!=='owner') throw new SiteError(403,'Only the site owner can invite team members.');
      const invite=token(), expires=Date.now()+DAY;
      db.prepare('DELETE FROM team_invites WHERE expires_at<=?').run(Date.now());
      db.prepare('INSERT INTO team_invites VALUES (?,?,?)').run(digest(invite),member.scope,expires);
      return {body:{...publicState(member),invite,expiresAt:new Date(expires).toISOString()},cookie:undefined};
    }));
  }
  if (action!=='login' && action!=='create' && action!=='join') throw new SiteError(400,'Unknown team action.');
  const username=usernameOf(data.username);
  const password=data.password;
  if (typeof password!=='string' || password.length<10 || password.length>128)
    throw new SiteError(400,'Use a password of 10–128 characters.');
  limit(request,action,username);
  if (action==='login') {
    const row=usingDb(db=>db.prepare(`SELECT u.*,t.name AS siteName FROM team_users u JOIN team_sites t ON t.scope=u.scope WHERE username=?`).get(username));
    const result=await passwordHash(password,row ? String(row.salt) : dummySalt);
    if (!timingSafeEqual(Buffer.from(result),Buffer.from(row ? String(row.password_hash) : '0'.repeat(128))) || !row)
      throw new SiteError(401,'Username or password is incorrect.');
    const member:Member={scope:String(row.scope),siteName:String(row.siteName),username,name:String(row.name),role:row.role==='owner'?'owner':'member'};
    return usingDb(db=>transaction(db,()=>signIn(db,request,member)));
  }
  const name=displayName(data.name,'name');
  const siteName=action==='create' ? displayName(data.siteName,'site name') : '';
  if (action==='join' && (typeof data.invite!=='string' || !/^[a-f0-9]{64}$/.test(data.invite)))
    throw new SiteError(400,'Enter a valid, unused invitation.');
  const salt=randomBytes(16).toString('hex');
  const hash=await passwordHash(password,salt);
  return usingDb(db=>transaction(db,()=>{
    const member:Member={scope:token(),siteName,username,name,role:action==='create'?'owner':'member'};
    if (action==='join') {
      const key=digest(String(data.invite));
      const invite=db.prepare(`SELECT i.scope,t.name FROM team_invites i JOIN team_sites t ON t.scope=i.scope WHERE i.digest=? AND expires_at>?`).get(key,Date.now());
      if (!invite) throw new SiteError(400,'The invitation has expired or has already been used.');
      member.scope=String(invite.scope); member.siteName=String(invite.name);
      db.prepare('DELETE FROM team_invites WHERE digest=?').run(key);
    }
    if (db.prepare('SELECT 1 FROM team_users WHERE username=?').get(username)) throw new SiteError(409,'That username is already in use.');
    if (action==='create') db.prepare('INSERT INTO team_sites VALUES (?,?)').run(member.scope,siteName);
    db.prepare('INSERT INTO team_users VALUES (?,?,?,?,?,?)').run(username,name,member.scope,member.role,salt,hash);
    return signIn(db,request,member);
  }));
}
