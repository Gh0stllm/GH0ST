import test from 'node:test';
import assert from 'node:assert/strict';
import {workspace} from '../netlify/functions/forkroom-workspace.mjs';
const url = 'https://gh0st.fyi/forkroom/api/workspace';
const guest = 'fr_guest_' + 'a'.repeat(64);

test('passes only the Forkroom credential, supported inputs and JSON response', async () => {
  let forwarded;
  const send = async (u, opts) => {
    forwarded = new Request(u, opts);
    return Response.json({id:'ok'}, {headers:{'set-cookie':'secret=1','access-control-allow-origin':'*'}});
  };
  const incoming = new Request(url + '?agent=watcher&v=1&token=unrelated', {method:'POST', body:'{"action":"fork"}',
    headers:{origin:'https://gh0st.fyi',authorization:'Bearer '+guest,cookie:'browser=secret','content-type':'application/json',
      'x-forkroom-guest':'discarded','oai-authenticated-user-id':'discarded','x-forwarded-for':'discarded'}});
  const r=await workspace(incoming, send);
  assert.equal(forwarded.url,'https://forkroom-agent-studio.abhijith-8240.chatgpt.site/api/workspace?agent=watcher&v=1');
  assert.deepEqual([...forwarded.headers.keys()].sort(), ['accept','content-type','origin','x-forkroom-guest']);
  assert.equal(forwarded.headers.get('x-forkroom-guest'),guest);
  assert.equal(await forwarded.text(),'{"action":"fork"}');
  assert.deepEqual(await r.json(),{id:'ok'}); assert.equal(r.headers.get('set-cookie'),null);
  assert.equal(r.headers.get('access-control-allow-origin'),null); assert.match(r.headers.get('cache-control'),/no-store/);
});

test('foreign origins, unrelated bearer tokens and unsigned writes are rejected before forwarding', async () => {
  let calls=0;
  const send=async()=>{calls++;return Response.json({});};
  for(const [options,status] of [
    [{method:'POST'},401],[{headers:{authorization:'Bearer unrelated'}},401],
    [{headers:{origin:'https://other.example'}},403],[{method:'DELETE'},405],
    [{method:'POST',headers:{authorization:'Bearer '+guest,'content-type':'text/plain'},body:'{}'},415]
  ]) assert.equal((await workspace(new Request(url,options),send)).status,status);
  assert.equal(calls,0);
  assert.equal((await workspace(new Request(url),send)).status,200);
  assert.equal(calls,1);
});
