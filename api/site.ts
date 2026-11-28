import { GET, POST } from '../app/api/site/route';
export default {
  fetch(request: Request) {
    if (request.method === 'GET') return GET(request);
    if (request.method === 'POST') return POST(request);
    return new Response(null, { status: 405, headers: { Allow: 'GET, POST' } });
  }
};
