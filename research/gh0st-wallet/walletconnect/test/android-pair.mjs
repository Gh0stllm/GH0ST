// Use a disposable Android emulator only. Supply an instrumentation driver via GH0ST_WC_ANDROID_DRIVER.
import {readFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {Core} from '@walletconnect/core';
import {SignClient} from '@walletconnect/sign-client';
const exec=promisify(execFile),driver=process.env.GH0ST_WC_ANDROID_DRIVER||fileURLToPath(new URL('./android-driver.py',import.meta.url));
const id=(await readFile(new URL('../../android/app/src/main/assets/walletconnect/project-id.txt',import.meta.url),'utf8')).trim();
const data=new Map(), storage={getKeys:async()=>[...data.keys()],getEntries:async()=>[...data.entries()],getItem:async k=>data.get(k),setItem:async(k,v)=>{data.set(k,v);},removeItem:async k=>{data.delete(k);}};
async function control(op,input=''){
 const p=exec('python3',[driver,op],{timeout:65000});p.child.stdin.end(input);try{const r=await p;console.log(r.stdout.trim());}catch(e){console.error((e.stdout||'').slice(-1250));throw Error('Android fixture '+op+' failed.');}
}
try{
 const core=new Core({projectId:id,storage,customStoragePrefix:'android-test-peer',logger:'silent',telemetryEnabled:false});
 const client=await SignClient.init({core,logger:'silent',metadata:{name:'GH0ST pairing check',url:'https://gh0st.fyi',description:'Test wallet connection',icons:[]}});
 const {uri}=await client.connect({optionalNamespaces:{eip155:{chains:['eip155:4663'],methods:['eth_sendTransaction'],events:[]}}});
 await control('open',uri);await control('wait');process.exit(0);
}catch(e){console.error(e.name+': '+e.message);process.exit(1);}
