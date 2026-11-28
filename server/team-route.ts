import { SiteError } from '../lib/site-model';
import { teamAction, teamState } from '../lib/team';

async function handle(request:Request,write:boolean) {
  const headers=new Headers({'cache-control':'private, no-store',vary:'Cookie'});
  try {
    if (!write) return Response.json(teamState(request),{headers});
    if (request.headers.get('origin')!==new URL(request.url).origin || request.headers.get('sec-fetch-site')==='cross-site')
      throw new SiteError(403,'Open SiteSathi to manage your team.');
    if (request.headers.get('content-type')?.split(';')[0].trim()!=='application/json') throw new SiteError(415,'Expected JSON.');
    const body=await request.text();
    if (Buffer.byteLength(body)>16384) throw new SiteError(413,'This request is too large.');
    let values:unknown;
    try {values=JSON.parse(body);} catch {throw new SiteError(400,'Invalid JSON.');}
    if (!values || Array.isArray(values) || typeof values!=='object') throw new SiteError(400,'Expected a team action.');
    const result=await teamAction(request,values as Record<string,unknown>);
    if (result.cookie) headers.set('set-cookie',result.cookie);
    return Response.json(result.body,{headers});
  } catch (error) {
    const known=error instanceof SiteError;
    if (known && error.status===429) headers.set('retry-after','600');
    return Response.json({error:known?error.message:'Team storage is unavailable. Try again.'},{status:known?error.status:503,headers});
  }
}
export function GET(request:Request) { return handle(request,false); }
export function POST(request:Request) { return handle(request,true); }
