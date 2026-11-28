import { createHash, randomBytes } from 'node:crypto';
import { OperationsError } from '../../../lib/operations';
import { parseOperation, SiteError } from '../../../lib/site-model';
import { siteState } from '../../../lib/site-store';
import { requireTeam } from '../../../lib/team';

async function handle(request: Request, write: boolean) {
  const headers = new Headers({ 'cache-control': 'private, no-store', vary: 'Cookie, X-Site-Mode' });
  try {
    const demo = request.headers.get('x-site-mode') === 'demo';
    const team = request.headers.get('x-site-mode') === 'team' ? requireTeam(request) : null;
    const name = demo ? 'sitesathi_demo' : 'sitesathi_site';
    const raw = (request.headers.get('cookie') ?? '').split(';').map(v => v.trim()).find(v => v.startsWith(name + '='))?.slice(name.length + 1);
    const existing = !!raw && /^[a-f0-9]{64}$/.test(raw);
    const token = existing ? raw : randomBytes(32).toString('hex');
    const scope = team?.scope ?? createHash('sha256').update(name + ':' + token).digest('hex');
    let operation: ReturnType<typeof parseOperation> | undefined;
    if (write) {
      const url = new URL(request.url);
      if (request.headers.get('origin') !== url.origin || request.headers.get('sec-fetch-site') === 'cross-site')
        throw new SiteError(403, 'Open SiteSathi to save a record.');
      if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json')
        throw new SiteError(415, 'Expected JSON.');
      if (!existing && !team) throw new SiteError(401, 'Reload the site to start a session.');
      const body = await request.text();
      if (Buffer.byteLength(body) > 16384) throw new SiteError(413, 'This entry is too large.');
      let record: unknown;
      try { record = JSON.parse(body); } catch { throw new SiteError(400, 'Invalid JSON.'); }
      operation = parseOperation(record);
      if (!demo && (operation.kind === 'seedDemo' || operation.kind === 'resetDemo'))
        throw new SiteError(403, 'Demo actions require a demo workspace.');
    }
    const state = await siteState(scope, operation, team?.username);
    if (!existing && !team)
      headers.set('set-cookie', name + '=' + token + '; Path=/; Max-Age=31536000; HttpOnly; SameSite=Strict' + (new URL(request.url).protocol === 'https:' ? '; Secure' : ''));
    return Response.json(state, { headers });
  } catch (error) {
    const known = error instanceof SiteError || error instanceof OperationsError;
    return Response.json({ error: known ? error.message : 'Site storage is unavailable. Try again.' }, { status: known ? error.status : 503, headers });
  }
}
export function GET(request: Request) { return handle(request, false); }
export function POST(request: Request) { return handle(request, true); }
