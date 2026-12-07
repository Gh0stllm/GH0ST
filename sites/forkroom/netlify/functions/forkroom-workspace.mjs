// The public GH0ST domain and the original Forkroom use the same workspace.
// Construct a new request so cookies and hosting-provider identity stay on their own domains.
const upstream = new URL('https://forkroom-agent-studio.abhijith-8240.chatgpt.site/api/workspace');
const path = '/forkroom/api/workspace';
const privacy = {
  'Cache-Control': 'private, no-store',
  'Netlify-CDN-Cache-Control': 'no-store',
  'CDN-Cache-Control': 'no-store',
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};
const response = (status, error) => Response.json({error}, {status, headers:privacy});
const bodyLimit = 320000; // 80,000 UTF-16 code units in the upstream request validator.
async function requestBody(request) {
  if (Number(request.headers.get('content-length')) > bodyLimit) return null;
  const chunks = [];
  let length = 0;
  const stream = request.body?.getReader();
  if (!stream) return new Uint8Array();
  for (;;) {
    const {done, value} = await stream.read();
    if (done) break;
    length += value.byteLength;
    if (length > bodyLimit) { await stream.cancel(); return null; }
    chunks.push(value);
  }
  return Buffer.concat(chunks, length);
}

export async function workspace(request, send = fetch) {
  const url = new URL(request.url);
  if (url.pathname !== path) return response(404, 'Unknown workspace route.');
  if (!['GET', 'POST'].includes(request.method)) return response(405, 'Use GET or POST.');
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) return response(403, 'Open Forkroom on its own site.');
  const authorization = request.headers.get('authorization');
  const guest = authorization?.match(/^Bearer (fr_guest_[0-9a-f]{64})$/)?.[1];
  if (authorization && !guest || request.method === 'POST' && !guest)
    return response(401, 'Open your guest workspace to save changes.');
  const target = new URL(upstream);
  for (const key of ['agent', 'v']) {
    const value = url.searchParams.get(key);
    if (value !== null) {
      if (value.length > 128) return response(400, 'Invalid workspace reference.');
      target.searchParams.set(key, value);
    }
  }
  const headers = {Accept:'application/json', Origin:upstream.origin};
  if (guest) headers['X-Forkroom-Guest'] = guest;
  try {
    let body;
    if (request.method === 'POST') {
      if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
        return response(415, 'Send application/json.');
      headers['Content-Type'] = 'application/json';
      body = await requestBody(request);
      if (body === null) return response(413, 'This change is too large.');
    }
    const result = await send(target, {method:request.method, headers, body, redirect:'error', signal:AbortSignal.timeout(20000)});
    if (!/^application\/json\b/i.test(result.headers.get('content-type') || '')) {
      await result.body?.cancel();
      return response(502, 'The workspace is temporarily unavailable.');
    }
    return new Response(result.body, {status:result.status, headers:privacy});
  } catch {
    return response(502, 'The workspace is temporarily unavailable. Refresh to check your saved changes.');
  }
}
export default request => workspace(request);
export const config = {path:'/forkroom/api/workspace'};
