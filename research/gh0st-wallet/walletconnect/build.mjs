import {build} from 'esbuild';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const dir=path.dirname(fileURLToPath(import.meta.url)), dest=path.resolve(dir,'../android/app/src/main/assets/walletconnect');
mkdirSync(dest,{recursive:true});
const result=await build({absWorkingDir:dir,entryPoints:['index.mjs'],outfile:path.join(dest,'bridge.js'),bundle:true,minify:true,metafile:true,platform:'browser',target:['chrome80'],format:'iife',define:{'process.env.NODE_ENV':'"production"'},legalComments:'eof'});
const unique=new Set(); const licenses=[];
for(const input of Object.keys(result.metafile.inputs)){
  const parts=input.split('node_modules/'); if(parts.length<2)continue;
  const trail=parts.pop().split('/');const name=trail[0].startsWith('@')?trail.slice(0,2).join('/'):trail[0];
  const pkgdir=path.join(dir,parts.join('node_modules/'),'node_modules',name);
  if(!existsSync(path.join(pkgdir,'package.json')))continue;
  const pkg=JSON.parse(readFileSync(path.join(pkgdir,'package.json')));const key=name+'@'+pkg.version;if(unique.has(key))continue;unique.add(key);
  let license='';for(const entry of ['LICENSE','LICENSE.md','LICENSE.txt','LICENSE-MIT','license','COPYING']){if(existsSync(path.join(pkgdir,entry))){license=readFileSync(path.join(pkgdir,entry),'utf8');break;}}
  licenses.push(key+'  '+(typeof pkg.license==='string'?pkg.license:'')+'\n'+license);
}
writeFileSync(path.join(dest,'NOTICES.txt'),licenses.sort().join('\n\n'));
