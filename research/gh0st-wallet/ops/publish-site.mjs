import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {publishRoute} from '../../site-release/overlay.mjs';
const root = new URL('../', import.meta.url);
const apk='gh0st-wallet-robinhood-0.8.1-dev.apk';
const zip='gh0st-wallet-chrome-robinhood-0.8.2.zip';
const crx=zip.replace('.zip','.crx');
const shots=['android-downloads','android-prompt','android-allow','android-update','android-installed','android-home-new','chrome-extensions','chrome-home','chrome-connect','chrome-swap','crx-preferences','crx-details','crx-transfer','crx-swap'];
const binaryLimits={
  ['downloads/'+apk]:24800407,['downloads/'+zip]:300000,['downloads/'+crx]:300000,
  'downloads/gh0st-wallet-chrome-robinhood-0.8.1.zip':258317,'downloads/gh0st-wallet-chrome-robinhood-0.8.1.crx':259166,
  'assets/wallet-original.png':999143,
  ...Object.fromEntries(shots.map(name=>['assets/install/'+name+'.png',950000])),
  ...Object.fromEntries(['hero','wallet-mark','swap','desktop'].map(n=>['assets/'+n+'.webp',600000]))
};
const filenames=['index.html','wallet-site.css','wallet-site.js','downloads/download-checksums.txt','assets/font-licenses.txt','assets/wallet-dots.svg','studio.css','studio.js','appearance.js','assets/example-payment.json','assets/verify-example.js','assets/verification-licenses.txt','reports/clamav.txt','reports/yara.txt','assets/install/dfpnicihnaphmlnkpimnommebanggchk.json',...['grotesk','editorial','mono'].map(n=>'assets/'+n+'.woff2'),...Object.keys(binaryLimits)];
async function validate(get){
  const sums=get('downloads/download-checksums.txt').toString().trim().split('\n');
  assert.equal(sums.length,3);
  for(const [version,name] of [['0.8.1',apk],['0.8.2',zip],['0.8.2',crx]]){
    const bytes=get('downloads/'+name);
    assert(bytes.equals(await readFile(new URL('releases/'+version+'/'+name,root))));
    const line=createHash('sha256').update(bytes).digest('hex')+'  '+name;
    assert(sums.includes(line));
    assert((await readFile(new URL('releases/'+version+'/SHA256SUMS.txt',root),'utf8')).split('\n').includes(line));
    assert(get('reports/yara.txt').toString().includes(line));
    assert(get('reports/clamav.txt').toString().includes(name+': OK'));
  }
}
await publishRoute({slug:'wallet',label:'Post-Quantum Wallet',root,siteDirectory:'site/wallet/',filenames,binaryLimits,validate},...process.argv.slice(2));
