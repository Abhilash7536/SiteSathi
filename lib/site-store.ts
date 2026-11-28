import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { applyOperation, emptyLedger, SiteError, type Ledger, type parseOperation, type SiteState } from './site-model';

type Mutation = ReturnType<typeof parseOperation>;
type Snapshot = { revision: number; ledger: Ledger };
const emptySnapshot = (): Snapshot => ({ revision: 0, ledger: emptyLedger() });

function local(site: string, mutation?: Mutation, username?: string): Ledger {
  const path = resolve(process.env.SITESATHI_DB_PATH || 'data/sitesathi.sqlite');
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  try {
    db.exec(`PRAGMA busy_timeout=5000;
      PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS site_ledgers (
        site_key TEXT PRIMARY KEY, revision INTEGER NOT NULL, ledger TEXT NOT NULL
      );`);
    if (mutation) db.exec('BEGIN IMMEDIATE');
    const current = db.prepare('SELECT ledger FROM site_ledgers WHERE site_key = ?').get(site);
    const ledger: Ledger = Object.assign(emptyLedger(), current ? JSON.parse(String(current.ledger)) : {});
    if (mutation && applyOperation(ledger, mutation, username)) {
      db.prepare(`INSERT INTO site_ledgers (site_key, revision, ledger) VALUES (?, 1, ?)
        ON CONFLICT(site_key) DO UPDATE SET revision = revision + 1, ledger = excluded.ledger`)
        .run(site, JSON.stringify(ledger));
    }
    if (mutation) db.exec('COMMIT');
    return ledger;
  } finally {
    // Closing an open transaction rolls it back, including a partially failed mutation.
    db.close();
  }
}

async function hosted(url: string, key: string, site: string, mutation?: Mutation) {
  async function rpc(name: string, args: Record<string, unknown>) {
    const res = await fetch(new URL('/rest/v1/rpc/' + name, url), {
      method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(10_000),
      headers: { apikey: key, authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      body: JSON.stringify(args),
    });
    if (!res.ok) throw new SiteError(503, 'Site storage is unavailable. Try again.');
    return res.json();
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    const current: Snapshot = await rpc('sitesathi_read', { p_site: site }) ?? emptySnapshot();
    current.ledger = Object.assign(emptyLedger(), current.ledger);
    if (!mutation || !applyOperation(current.ledger, mutation)) return current.ledger;
    const saved = await rpc('sitesathi_save', { p_site: site, p_revision: current.revision, p_ledger: current.ledger });
    if (saved === true) return current.ledger;
  }
  throw new SiteError(503, 'Another update is in progress. Try again.');
}

export async function siteState(site: string, mutation?: Mutation, username?: string): Promise<SiteState> {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if ((url || key || process.env.VERCEL) && !(url && key))
    throw new SiteError(503, 'Hosted site storage is not configured.');
  const ledger = url && key ? await hosted(url, key, site, mutation) : local(site, mutation, username);
  const { receipts: _privateReceipts, ...state } = ledger;
  return { ...state, reminders: state.reminders.map(r => ({ ...r, overdue: !r.completed && Date.parse(r.dueAt) < Date.now() })) };
}
