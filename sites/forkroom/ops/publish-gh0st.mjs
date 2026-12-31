// Run from the GH0ST operator checkout. GH0ST_PUBLISH_HELPERS may point to the
// existing PenTest ops directory when the release tools are checked out separately.
import { createHash } from 'node:crypto';
import { lstat,mkdir,mkdtemp,readFile,readdir,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { isDeepStrictEqual as same } from 'node:util';

const root=fileURLToPath(new URL('../',import.meta.url));
const ops=resolve(process.env.GH0ST_PUBLISH_HELPERS || join(root,'../../../output/gh0st-pentest-web/ops'));
const {check,domain,installed,siteId,session,site}=await import(pathToFileURL(join(ops,'netlify.mjs')).href);
const {baseState,filesOf,finishUploads,functionalMetadata,functionsOf,getDeploy,guardProduction,legacyBundle,legacyReads,noOtherRuntimes,pack,portable,productionSmoke,reviewURL}=await import(pathToFileURL(join(ops,'publish.mjs')).href);
const records=join(root,'.sites-runtime/netlify-forkroom');
const name='forkroom-workspace', route='/forkroom/api/workspace', prefix='/forkroom/';
const prod='https://'+domain;
const sum=(alg,data)=>createHash(alg).update(data).digest('hex');
const idRE=/^[a-f0-9]{24}$/;
// Netlify accepts content-addressed artifact uploads on short burst limits.
// Queue those repeatable PUTs; deploy creation and promotion must never retry here.
function paceUploads(api) {
  let tail=Promise.resolve();
  return (method,...args)=>{
    if(method!=='PUT') return api(method,...args);
    const next=tail.then(async()=>{
      for(let i=0;;i++){
        try{return await api(method,...args);}
        catch(e){if(!e.message.endsWith(' returned 429') || i>=3)throw e;await wait(11000*(i+1));}
      }
    });
    tail=next.then(()=>wait(500),()=>{});
    return next;
  };
}
async function assets() {
  const out=[];
  async function collect(dir,parent) {
    for (const entry of (await readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))) {
      check(/^[a-z\d][a-z\d._-]*$/i.test(entry.name),'Unexpected file name in the Forkroom build.');
      const file=join(dir,entry.name), relative=parent+entry.name;
      if(entry.isDirectory()) { await collect(file,relative+'/'); continue; }
      check(entry.isFile() && (relative===relative.toLowerCase() || /-LICENSE$/.test(relative)), 'Use lowercase public asset paths: '+relative);
      check(/\.(?:html|js|mjs|css|woff2|webp|wasm|svg)$/.test(relative) || /-LICENSE$/.test(relative),'Unexpected build file: '+relative);
      const data=await readFile(file);
      check(data.length>0 && data.length<32*1024*1024,'Empty or oversized static file: '+relative);
      out.push({path:prefix+relative.toLowerCase(),data,digest:sum('sha1',data)});
    }
  }
  await collect(join(root,'dist-forkroom'),'');
  check(new Set(out.map(a=>a.path)).size===out.length,'Case-colliding static asset names.');
  const html=out.find(x=>x.path===prefix+'index.html')?.data.toString();
  check(html?.includes('GH0ST') && html.includes('/forkroom/'),'Missing built Forkroom entrypoint.');
  return out;
}
async function archive() {
  const {zipFunctions}=await import(installed('@netlify/zip-it-and-ship-it'));
  const temp=await mkdtemp(join(tmpdir(),'forkroom-gateway-'));
  try {
    const [fn,...others]=await zipFunctions(join(root,'netlify/functions'),temp,{basePath:root,repositoryRoot:root,
      config:{[name]:{nodeVersion:'22.x',nodeBundler:'esbuild'}}});
    check(!others.length && fn.name===name && fn.runtimeAPIVersion===2 && fn.invocationMode==='stream' &&
      same(fn.routes.map(r=>r.literal),[route]),'Unexpected gateway archive routes or runtime.');
    const bytes=await readFile(fn.path);
    const build_data=fn.buildData ?? {bootstrapVersion:fn.bootstrapVersion,runtimeAPIVersion:fn.runtimeAPIVersion};
    return {name,bytes,sha:sum('sha256',bytes),runtime:fn.runtimeVersion,invocation:fn.invocationMode,
      config:{routes:fn.routes,priority:fn.priority,build_data}};
  } finally {await rm(temp,{recursive:true,force:true});}
}
async function preserved(base){
  const legacy=await legacyBundle(base);
  // PenTest's ZIP contains build-tool source metadata relative to its original
  // working directory. Require the exact live digest before allowing any upload.
  const cwd=process.cwd();
  let existing;
  try {process.chdir(resolve(ops,'../../..'));existing=await pack();} finally {process.chdir(cwd);}
  const p=base.functions.pentest;
  check(p.d===existing.sha && p.s===existing.bytes.length && p.r===existing.runtime && p.im===existing.invocation,'Missing exact production PenTest archive.');
  check(Object.values(base.functions).every(f=>f.n==='pentest' || f.n===name || legacy.has(f.d)), 'An existing function needs its original archive.');
  return {legacy,existing};
}
function payload(base,bundle,items,draft) {
  const files={...base.files};
  for(const a of items) files[a.path]=a.digest;
  return {draft,async:false,files,functions:{...Object.fromEntries(Object.entries(base.functions).map(([n,f])=>[n,f.d])),[name]:bundle.sha},
    functions_config:{...Object.fromEntries(Object.entries(base.functions).map(([n,f])=>[n,portable(f)])),[name]:bundle.config},
    function_schedules:base.schedules};
}
async function staticRequest(origin,path,digest){
  const r=await fetch(new URL(path,origin),{redirect:'error',signal:AbortSignal.timeout(20000)});
  check(r.ok && sum('sha1',Buffer.from(await r.arrayBuffer()))===digest,'Hosted bytes differ: '+path);
}
async function publicRead(origin){
  const r=await fetch(origin+route+'?agent=watcher&v=1',{redirect:'error',signal:AbortSignal.timeout(24000)});
  check(r.ok && /no-store/i.test(r.headers.get('cache-control')||'') && !r.headers.get('set-cookie') &&
    (await r.json()).id==='watcher','The signed-out Watcher workspace read failed with HTTP '+r.status+'.');
}
async function finish(api,d,existing,items,legacy){
  try {
    return await finishUploads(paceUploads(api),d.id,{...existing,assets:items},d,{legacy});
  } catch(e) {
    // Dedupe and publication can finish between two resumed uploads. At that
    // point Netlify closes the upload endpoint. Reconcile this ID before retry.
    if(!/ returned 422$|deployment is pending/.test(e.message)) throw e;
    for(let i=0;i<20;i++){
      const state=await getDeploy(api,d.id);
      if(state.state==='ready')return state;
      if(['failed','error'].includes(state.state))throw e;
      await wait(1500);
    }
    throw e;
  }
}
async function checkEntry(origin,digest) {
  const bare=new URL('/forkroom',origin);
  const r=await fetch(bare,{redirect:'manual',signal:AbortSignal.timeout(20000)});
  if (r.status===200) {
    check(sum('sha1',Buffer.from(await r.arrayBuffer()))===digest,'Bare /forkroom served another page.');
    return;
  }
  const location=r.headers.get('location');
  await r.body?.cancel();
  check([301,302,307,308].includes(r.status) && location && new URL(location,bare).href===origin+prefix,
    'Bare /forkroom did not open the studio.');
}
async function verify(api,d,base,bundle,items,draft) {
  check(d.site_id===siteId && d.state==='ready' && d.context===(draft?'deploy-preview':'production'),'Unexpected Netlify publication state.');
  noOtherRuntimes(d);
  const actual=functionsOf(d),prior={...base.functions}, proxy=actual[name];
  delete actual[name];delete prior[name];
  check(same(functionalMetadata(actual),functionalMetadata(prior)), 'An existing function or route changed.');
  check(proxy?.d===bundle.sha && proxy?.r===bundle.runtime && proxy?.im===bundle.invocation &&
    proxy?.bd?.runtimeAPIVersion===2 && same(proxy?.ro?.map(r=>r.l),[route]),'Gateway function mismatch.');
  check(same(await filesOf(api,d.id),payload(base,bundle,items,draft).files), 'The static file inventory differs.');
  for(const k of ['function_schedules','functions_region','functions_region_overrides','blobs_region','framework','entry_path'])
    check(same(d[k],base.deploy[k]), 'A live setting changed: '+k);
  if (!draft) check(same(d.database_branch_id,base.deploy.database_branch_id),'Production database association changed.');
  const origin=reviewURL(d);
  await Promise.all([staticRequest(origin,'/',base.files['/index.html']),publicRead(origin),
    checkEntry(origin,items.find(a=>a.path===prefix+'index.html').digest),...items.map(a=>staticRequest(origin,
    a.path===prefix+'index.html'?prefix:a.path,a.digest))]);
}
async function saved(file){
  try{return JSON.parse(await readFile(join(records,file+'.json'),'utf8'));}
  catch(e){if(e.code==='ENOENT')return null;throw e;}
}
async function save(file,value){
  await mkdir(records,{mode:0o700,recursive:true});
  const prev=await saved(file);
  if(prev) {check(same(value,prev),'Release record differs: '+file);return;}
  await writeFile(join(records,file+'.json'),JSON.stringify(value)+'\n',{mode:0o600,flag:'wx'});
}
async function begin(api,base,bundle,items,draft,tag){
  const title='Forkroom '+(draft?'preview ':'production ')+tag, file=(draft?'preview-':'production-')+tag;
  const progress=await saved(file);
  if(progress){check(idRE.test(progress.id) && progress.title===title,'Invalid release record.');return getDeploy(api,progress.id);}
  const intent=await saved(file+'-intent');
  let d;
  if(intent) {
    check(intent.title===title && intent.base===base.id,'Conflicting release intent.');
    const {body:all}=await api('GET','/api/v1/sites/'+siteId+'/deploys?per_page=100');
    const matches=all.filter(x=>x.site_id===siteId&&x.title===title);
    check(matches.length===1,'Reconcile the existing deployment request: '+title);
    d=await getDeploy(api,matches[0].id);
  } else {
    check((await site(api)).head===base.id,'Site changed before creating the release.');
    await save(file+'-intent',{title,base:base.id});
    ({body:d}=await api('POST','/api/v1/sites/'+siteId+'/deploys?title='+encodeURIComponent(title),payload(base,bundle,items,draft)));
  }
  check(d.site_id===siteId && idRE.test(d.id) && d.context===(draft?'deploy-preview':'production'),'Unexpected new deployment identity.');
  await save(file,{id:d.id,title});return d;
}
async function main(){
  const [cmd,arg,...more]=process.argv.slice(2);
  check(!more.length && ['plan','draft','promote'].includes(cmd) && (cmd==='promote'?idRE.test(arg):!arg),'Usage: publish-gh0st.mjs plan | draft | promote <verified-draft-id>');
  const api=await session(),draft=cmd!=='promote',state=await site(api),review=arg?await saved('review-'+arg):null;
  if(arg)check(review?.id===arg && review.site===siteId,'Missing preview release receipt.');
  const base=await baseState(api,review?.base||state.head);
  check(base.context==='production' && !base.deploy.locked && !base.deploy.branch && !base.deploy.framework &&
    !base.deploy.entry_path && !base.deploy.database_migrations?.files?.length,'Unsupported production release state.');
  const [items,bundle]=await Promise.all([assets(),archive()]);
  const sig=sum('sha256',JSON.stringify([base.id,bundle.sha,items.map(a=>[a.path,a.digest])]));
  const {legacy,existing}=await preserved(base);
  legacy.set(bundle.sha,bundle);
  const summary={base:base.id,baseFiles:Object.keys(base.files).length,functions:Object.keys(base.functions),forkroomFiles:items.length,route};
  if(cmd==='plan'){console.log(JSON.stringify(summary));return;}
  if(arg){
    check(review.sig===sig,'Build changed since the preview was verified.');
    await verify(api,await getDeploy(api,arg),base,bundle,items,true);
  }
  const tag=arg || sig.slice(0,24);
  const d=await begin(api,base,bundle,items,draft,tag);
  console.log(JSON.stringify({id:d.id,base:base.id,context:d.context}));
  try{
    check([base.id,d.id].includes((await site(api)).head),'Another publisher advanced during preparation.');
    const ready=await finish(api,d,existing,items,legacy);
    await verify(api,ready,base,bundle,items,draft);
    check((await site(api)).head===(draft?base.id:d.id),'Unexpected production head during verification.');
    if(draft) await save('review-'+d.id,{id:d.id,base:base.id,sig,site:siteId});
    else {
      await Promise.all([publicRead(prod),checkEntry(prod,items.find(a=>a.path===prefix+'index.html').digest),
        staticRequest(prod,prefix,items.find(a=>a.path===prefix+'index.html').digest),
        staticRequest(prod,'/',base.files['/index.html']),legacyReads(prod),productionSmoke()]);
      check((await site(api)).head===d.id,'Production changed during the live checks.');
    }
    console.log(JSON.stringify({...summary,verified:true,live:!draft,id:d.id,url:(draft?reviewURL(ready):prod)+prefix}));
  } catch(e) {await guardProduction(api,base,[d.id]);throw e;}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
