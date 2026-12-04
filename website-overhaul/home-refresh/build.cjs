const fs = require('node:fs');
const path = require('node:path');
const root = __dirname;
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const write = (name, data) => fs.writeFileSync(path.join(root, 'dist', name), data);
const esc = value => String(value).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const catalog = require('./catalog.cjs');
const families = [...new Set(catalog.map(p=>p.family))];
const ids = new Set();
for (const p of catalog) {
  if (!/^[a-z0-9-]+$/.test(p.id) || ids.has(p.id) || !p.name || p.steps.length !== 3 || !p.steps.every(s=>s.label && s.detail) || !/^(https:\/\/|\/(?!\/))/.test(p.href)) throw Error('Invalid project '+p.id);
  ids.add(p.id);
}
function steps(p) {
  return '<ol class="stages">'+p.steps.map((s,i)=>'<li><button type="button" class="stage" data-stage="'+i+'" aria-pressed="'+(i===0)+'"><span class="step-no" aria-hidden="true">0'+(i+1)+'</span><span><strong>'+esc(s.label)+'</strong><small>'+esc(s.detail)+'</small></span></button></li>').join('')+'</ol>';
}
function entry(p) {
  return '<section class="entry" id="project-'+p.id+'" aria-labelledby="title-'+p.id+'"><details><summary><h4 id="title-'+p.id+'">'+esc(p.name)+'</h4><span class="plus" aria-hidden="true"></span></summary><div class="project-body"><p>'+esc(p.description)+'</p><div class="demo project-demo" data-id="'+p.id+'"><div class="demo-drawing"><div class="drawing-meta"><span>'+esc(p.name)+'</span><span>Walkthrough</span></div><svg viewBox="0 0 480 230" aria-hidden="true"></svg></div>'+steps(p)+'</div><a class="inline-link" href="'+esc(p.href)+'">Explore '+esc(p.name)+' ↗</a></div></details></section>';
}
const mark = read('../../research/gh0st-wallet/site/wallet/assets/wallet-dots.svg').replace('<svg ', '<svg class="brand-mark" aria-hidden="true" ');
const directory = families.map((fam,i)=>'<div class="family" data-family="'+esc(fam)+'"><h3>'+esc(fam)+'</h3>'+catalog.filter(p=>p.family===fam).map(entry).join('')+'</div>').join('');
const filterNames=['All projects',...families];
const filters=filterNames.map((f,i)=>'<button type="button" data-filter="'+esc(i?f:'')+'" aria-pressed="'+(!i)+'">'+esc(f)+'</button>').join('');
const data = Object.fromEntries(catalog.map(p=>[p.id,p]));
const html=read('index.template.html').replaceAll('{{MARK}}',()=>mark).replace('{{WALLET_STEPS}}',steps(data.wallet)).replace('{{COUNT}}',String(catalog.length)).replace('{{FILTERS}}',filters).replace('{{PROJECTS}}',directory);
fs.mkdirSync(path.join(root,'dist'),{recursive:true});
write('index.html',html);
write('protocol-home.css',read('home.css')+'\n'+read('art.css')+'\n'+read('resonance.css'));
write('protocol-home.js',read('art.js')+'\n;(()=>{const projects='+JSON.stringify(data).replace(/</g,'\\u003c')+';\n'+read('home.js')+'\n'+read('resonance.js')+'\n})();');
write('observatory.html',read('observatory.html'));
console.log(catalog.length+' projects, '+families.length+' families');
