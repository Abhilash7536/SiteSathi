import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { browserHeaders, siteEndpoint } from './transport';

const web = resolve('dist/web');
const types: Record<string, string> = { '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.png':'image/png' };
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url || '/', 'http://localhost').pathname;
    if (path === '/api/site' || path === '/api/team') return await siteEndpoint(req, res, path);
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { ...browserHeaders, allow:'GET, HEAD' }).end();
      return;
    }
    if (path === '/healthz') {
      res.writeHead(200, { ...browserHeaders, 'content-type':'application/json' }).end('{"status":"ok"}');
      return;
    }
    const file = resolve(web, '.' + (path === '/' ? '/index.html' : path));
    if (!file.startsWith(web + sep) || !types[extname(file)]) {
      res.writeHead(404, browserHeaders).end();
      return;
    }
    const body = await readFile(file);
    res.writeHead(200, { ...browserHeaders, 'content-type':types[extname(file)],
      'cache-control':path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException)?.code === 'ENOENT';
    if (!res.headersSent) res.writeHead(missing ? 404 : 500, browserHeaders);
    res.end();
  }
});
server.requestTimeout = 30000;
server.headersTimeout = 15000;
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);
server.listen(port, host, () => console.log('SiteSathi listening at http://' + host + ':' + port));

