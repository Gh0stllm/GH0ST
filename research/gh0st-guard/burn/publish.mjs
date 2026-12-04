import assert from 'node:assert/strict';
import {publishRoute} from '../../site-release/overlay.mjs';
const profile={slug:'burn',root:new URL('./',import.meta.url),label:'Dev wallet PQ supply burn review',filenames:['app.js','key.js','index.html','style.css','contract.txt'],validate(get){
 assert(get('index.html').toString().includes('This last step is irreversible'));
 assert(get('app.js').toString().includes('gh0st.dev-burn.review.v1'));
 assert(get('contract.txt').toString().includes('asset.burnFrom(owner, amount)'));
}};
await publishRoute(profile,...process.argv.slice(2));
