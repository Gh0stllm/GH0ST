export const chain = 'eip155:4663';
export const supportedMethods = ['eth_sendTransaction'];
const supportedEvents = ['chainChanged', 'accountsChanged'];

export function pairingUri(text) {
  if (typeof text !== 'string' || text.length > 2048) throw Error('Invalid WalletConnect link.');
  const match = /^wc:([a-fA-F0-9]{64})@2\?([^\s#]+)$/.exec(text.trim());
  if (!match) throw Error('Use a fresh WalletConnect v2 pairing link.');
  const p = new URLSearchParams(match[2]);
  for (const name of ['symKey','relay-protocol','expiryTimestamp']) {
    if (p.getAll(name).length > 1) throw Error('The pairing link contains repeated fields.');
  }
  if (p.get('relay-protocol') !== 'irn' || !/^[a-fA-F0-9]{64}$/.test(p.get('symKey') || ''))
    throw Error('The pairing link has an unsupported relay or key.');
  if (p.has('expiryTimestamp') && (!/^\d{1,12}$/.test(p.get('expiryTimestamp')) ||
      Number(p.get('expiryTimestamp')) <= Date.now()/1000)) throw Error('Pairing link expired.');
  return text.trim();
}
export function peerIdentity(metadata, verify) {
  let origin=''; try { const u=new URL(metadata?.url); if (u.protocol==='https:'&&!u.username&&!u.password) origin=u.origin; } catch {}
  const state=verify?.verified?.validation;
  if(!origin || state==='INVALID' || verify?.verified?.isScam===true) throw Error('The dapp identity was rejected.');
  if(state==='VALID' && verify?.verified?.origin && verify.verified.origin!==origin) throw Error('The verified and advertised origins differ.');
  return {origin, verified:state==='VALID' && verify?.verified?.origin===origin};
}
export function allowedNamespaces(proposal, account, activeChain=chain) {
  if(![chain,'eip155:1'].includes(activeChain))throw Error('Unsupported network.');
  if(!/^0x[0-9a-fA-F]{40}$/.test(account || '') || /^0x0{40}$/i.test(account)) throw Error('A smart account is required.');
  const necessary=proposal.requiredNamespaces || {}, optional=proposal.optionalNamespaces || {};
  const methods=new Set(), events=new Set();
  let compatible=false;
  for(const [group,required] of [[necessary,true],[optional,false]]) {
    for(const [key,ns] of Object.entries(group)) {
      const eip=key==='eip155' || key===activeChain;
      if(!eip){ if(required) throw Error('The dapp requires another network.'); continue; }
      const chains=ns.chains || (key===activeChain?[activeChain]:[]);
      if(!Array.isArray(chains)||!Array.isArray(ns.methods)||!Array.isArray(ns.events))throw Error('Invalid network permissions.');
      if(required && chains.some(c=>c!==activeChain))throw Error('The dapp requires another network.');
      if(chains.length && !chains.includes(activeChain))continue;
      compatible=true;
      for (const method of ns.methods) {
        if(supportedMethods.includes(method))methods.add(method);
        else if(required)throw Error('The dapp requires an unsupported signing method.');
      }
      for(const event of ns.events) {
        if(supportedEvents.includes(event))events.add(event);
        else if(required)throw Error('The dapp requires an unsupported event.');
      }
    }
  }
  if(!compatible)throw Error('The dapp did not propose the selected network.');
  return {eip155:{accounts:[activeChain+':'+account],chains:[activeChain],methods:[...methods],events:[...events]}};
}
export function sessionAccount(session, activeChain=chain){
  const n=session.namespaces?.eip155;
  if(!n || Object.keys(session.namespaces).length!==1 || !Array.isArray(n.accounts)||n.accounts.length!==1 || !n.accounts[0].startsWith(activeChain+':')) return null;
  const a=n.accounts[0].slice(activeChain.length+1);
  return /^0x[0-9a-fA-F]{40}$/.test(a)?a.toLowerCase():null;
}
export function validateRequest(session, event, account, activeChain=chain) {
  if(![chain,'eip155:1'].includes(activeChain))throw Error('Unsupported network.');
  const p=event.params, req=p?.request;
  if(!session || !sessionAccount(session,activeChain) || sessionAccount(session,activeChain)!==account?.toLowerCase())throw Error('Session account changed.');
  if(p.chainId!==activeChain)throw Error('Request uses another network.');
  if(!supportedMethods.includes(req?.method)||!session.namespaces.eip155.methods.includes(req.method))throw Error('Method was not approved.');
  if(!Array.isArray(req.params)||req.params.length!==1||typeof req.params[0]!=='object'||req.params[0]===null||Array.isArray(req.params[0]))throw Error('Malformed payment request.');
  if(req.params[0].from?.toLowerCase()!==account.toLowerCase())throw Error('Wrong payment account.');
  if(typeof req.params[0].to!=='string' || !/^0x[0-9a-fA-F]{40}$/.test(req.params[0].to))throw Error('A payment recipient is required.');
  if(req.params[0].chainId!==undefined){
    try{if(BigInt(req.params[0].chainId)!==BigInt(activeChain.split(':')[1]))throw Error();}catch{throw Error('Wrong payment network.');}
  }
  if(JSON.stringify(req.params).length>12000)throw Error('Request is too large.');
  return req;
}
