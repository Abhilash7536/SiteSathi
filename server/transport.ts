import type { IncomingMessage, ServerResponse } from 'node:http';
import * as team from './team-route';
import { GET, POST } from '../app/api/site/route';

export const browserHeaders = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(), geolocation=(), microphone=(self)',
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
};

export async function siteEndpoint(req: IncomingMessage, res: ServerResponse, path: '/api/site' | '/api/team') {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.writeHead(405, { ...browserHeaders, allow: 'GET, POST' }).end();
    return;
  }
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (typeof value === 'string') headers.set(key, value);
  }
  headers.delete('x-sitesathi-peer');
  if (req.socket.remoteAddress) headers.set('x-sitesathi-peer', req.socket.remoteAddress);
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req) {
    length += Buffer.byteLength(chunk);
    if (length > 16384) {
      res.writeHead(413, browserHeaders).end();
      return;
    }
    chunks.push(Buffer.from(chunk));
  }
  const protocol = process.env.VERCEL || process.env.PUBLIC_ORIGIN?.startsWith('https://') ? 'https:' : 'http:';
  const origin = process.env.PUBLIC_ORIGIN || protocol + '//' + req.headers.host;
  const request = new Request(new URL(path, origin), {
    method: req.method, headers,
    body: req.method === 'POST' ? Buffer.concat(chunks).toString('utf8') : undefined
  });
  const handlers = path === '/api/team' ? team : { GET, POST };
  const response = await handlers[req.method === 'GET' ? 'GET' : 'POST'](request);
  res.writeHead(response.status, { ...browserHeaders, ...Object.fromEntries(response.headers) });
  res.end(await response.text());
}

