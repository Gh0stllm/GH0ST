import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
const target=new URL('./wallet/downloads/',import.meta.url);
await mkdir(target,{recursive:true});
for(const line of (await readFile(new URL('download-checksums.txt',target),'utf8')).trim().split('\n')){
  const match=/^([0-9a-f]{64})  (gh0st-wallet-[a-z0-9.-]+\.(apk|zip|crx))$/.exec(line);
  if(!match)throw Error('Invalid release manifest');
  const [,expected,file]=match;
  const path=new URL(file,target);
  let bytes,missing=false;
  try{bytes=await readFile(path)}catch(error){if(error.code!=='ENOENT')throw error;missing=true}
  if(missing){
    const response=await fetch('https://gh0st.fyi/wallet/downloads/'+file);
    if(!response.ok)throw Error('Download failed for '+file);
    bytes=Buffer.from(await response.arrayBuffer());
  }
  if(createHash('sha256').update(bytes).digest('hex')!==expected)throw Error('Checksum mismatch for '+file);
  if(missing)await writeFile(path,bytes,{flag:'wx'});
  console.log('Verified '+file);
}
