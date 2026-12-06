import {WalletKit} from '@reown/walletkit';
import {Core} from '@walletconnect/core';
import {allowedNamespaces, chain, pairingUri, peerIdentity, validateRequest, sessionAccount} from './policy.mjs';
const metadata={name:'GH0ST Post-Quantum Wallet',description:'A Robinhood Chain wallet for payments, swaps and token approvals with post-quantum signatures.',url:'https://gh0st.fyi',icons:[]};
const reject=(code,message)=>({code,message});
const fresh=(t)=>Number.isFinite(t)&&Date.now()<t*1000;
const timeoutExpiry=(req,session)=>Math.min(session.expiry,Number(req.params.request.expiryTimestamp)||Math.floor(Number(req.id)/1000000)+300);
export async function createEngine(projectId, notify, options={}) {
  if(!/^[a-f0-9]{32}$/i.test(projectId))throw Error('Enter your Reown project ID.');
  const activeChain=options.chain??chain;
  if(![chain,'eip155:1'].includes(activeChain))throw Error('Unsupported network.');
  const ethereum=activeChain==='eip155:1';
  const ns=(proposal,address)=>allowedNamespaces(proposal,address,activeChain);
  const own=session=>sessionAccount(session,activeChain);
  const check=(session,event,address)=>validateRequest(session,event,address,activeChain);
  const core=options.core || new Core({projectId,logger:'silent',telemetryEnabled:false,customStoragePrefix:ethereum?'gh0st-eth-v1':'gh0st-rh-v1'});
  const kit=await WalletKit.init({core,metadata:ethereum?{...metadata,description:'GH0ST Ethereum smart account wallet.'}:metadata,name:ethereum?'gh0st-eth-wallet':'gh0st-rh-wallet',signConfig:{disableRequestQueue:true}});
  const identities=new Map();
  let account='',serial=0,notice='',online=null;
  const requests=()=>kit.getPendingSessionRequests() || [];
  const sessions=()=>kit.getActiveSessions() || {};
  const proposals=()=>kit.getPendingSessionProposals() || {};
  const getSession=(topic)=>Object.values(sessions()).find(s=>s.topic===topic);
  const getProposal=(id)=>Object.values(proposals()).find(p=>String(p.id)===String(id));
  const getRequest=(topic,id)=>requests().find(r=>r.topic===topic&&String(r.id)===String(id));
  function details(p){
    const peer=peerIdentity(p.proposer.metadata,identities.get(p.id));
    if(p.requests && Object.keys(p.requests).length) throw Error('The proposal requires an unsupported bundled action.');
    const n=ns(p,account||'0x0000000000000000000000000000000000000001');
    return {id:String(p.id),expiry:p.expiryTimestamp,peer,methods:n.eip155.methods};
  }
  function snapshot(){
    try{
      const ss=Object.values(sessions()).filter(s=>fresh(s.expiry));
      const ps=Object.values(proposals()).filter(p=>fresh(p.expiryTimestamp)).flatMap(p=>{
        try{return [details(p)];}catch{return [];}
      });
      const rs=requests().flatMap(r=>{
        const s=getSession(r.topic);
        if(!s || !fresh(s.expiry) || !fresh(timeoutExpiry(r,s)))return [];
        try{
          const peer=peerIdentity(s.peer.metadata,r.verifyContext);
          const request=check(s,r,own(s));
          return [{id:String(r.id),topic:r.topic,account:own(s),expiry:timeoutExpiry(r,s),peer,method:request.method,params:request.params}];
        }catch{return [];}
      });
      notify({kind:'snapshot',serial:++serial,connected:online??Boolean(core.relayer.connected),notice,proposals:ps,requests:rs,
        sessions:ss.flatMap(s=>{try{return [{topic:s.topic,peer:peerIdentity(s.peer.metadata),account:own(s),expiry:s.expiry}];}catch{return [];}})});
    }catch{notify({kind:'error',message:'Session state is unavailable. Reopen WalletConnect.'});}
  }
  async function respond(topic,id,result,error){
    const r=getRequest(topic,id);if(!r)return;
    await kit.respondSessionRequest({topic,response:error?{id:r.id,jsonrpc:'2.0',error}:{id:r.id,jsonrpc:'2.0',result}});snapshot();
  }
  kit.on('session_proposal',async e=>{
    identities.set(e.id,e.verifyContext);
    try{details(e.params);}catch(reason){
      notice=reason.message;await kit.rejectSession({id:e.id,reason:reject(5100,notice)}).catch(()=>{});identities.delete(e.id);
    }snapshot();
  });
  kit.on('session_request',async e=>{
    try{
      const s=getSession(e.topic);peerIdentity(s?.peer.metadata,e.verifyContext);
      check(s,e,own(s||{}));if(!fresh(s.expiry))throw Error('Session expired.');
    }catch(err){notice=err.message;await respond(e.topic,e.id,null,reject(4200,notice)).catch(()=>{});}
    snapshot();
  });
  kit.on('session_delete',snapshot);kit.on('proposal_expire',snapshot);kit.on('session_request_expire',snapshot);
  core.relayer.on('relayer_connect',()=>{online=true;snapshot();});
  core.relayer.on('relayer_disconnect',()=>{online=false;snapshot();});
  return {
    kit,core,snapshot,
    async command(c){
      switch(c.op){
        case 'sync':{
          account=c.account||'';
          if(account){
            const stale=Object.values(sessions()).filter(s=>own(s)!==account.toLowerCase());
            await Promise.allSettled(stale.map(s=>kit.disconnectSession({topic:s.topic,reason:reject(6000,'Wallet account changed.')})));
          }
          break;
        }
        case 'lock':{
          account='';
          await Promise.allSettled([
            ...Object.values(proposals()).map(p=>kit.rejectSession({id:p.id,reason:reject(5000,'Wallet locked.')})),
            ...requests().map(r=>respond(r.topic,r.id,null,reject(4001,'Wallet locked.')))
          ]);
          break;
        }
        case 'pair':await kit.pair({uri:pairingUri(c.uri)});break;
        case 'approve':{
          const p=getProposal(c.id);if(!p||!fresh(p.expiryTimestamp))throw Error('Proposal expired.');
          details(p);
          if(!account || c.account.toLowerCase()!==account.toLowerCase())throw Error('Wallet account changed.');
          await kit.approveSession({id:p.id,namespaces:ns(p,c.account)});identities.delete(p.id);break;
        }
        case 'decline':{
          const p=getProposal(c.id);if(p){await kit.rejectSession({id:p.id,reason:reject(5000,'User declined the session.')});identities.delete(p.id);}break;
        }
        case 'disconnect':if(getSession(c.topic)) await kit.disconnectSession({topic:c.topic,reason:reject(6000,'Disconnected by wallet.')});break;
        case 'answer':{
          const r=getRequest(c.topic,c.id);if(!r)break;
          const s=getSession(c.topic);
          if(c.error) await respond(c.topic,c.id,null,reject(Number(c.error.code),String(c.error.message).slice(0,220)));
          else {
            if(!s||!fresh(timeoutExpiry(r,s)))throw Error('Request expired.');
            check(s,r,account);
            if(!/^0x[a-f0-9]{64}$/i.test(c.result))throw Error('Missing transaction hash.');
            await respond(c.topic,c.id,c.result,null);
          }
          break;
        }
        default:throw Error('Unknown session action.');
      }
      snapshot();
    }
  };
}
