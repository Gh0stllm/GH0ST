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
const wallet = {id:'wallet-intro',name:'GH0ST Wallet',motif:'wallet',steps:[
  {label:'Review the payment',detail:'Check the recipient, amount and network on your phone.'},
  {label:'Sign on Android',detail:'Your phone binds those details to a post-quantum signature.'},
  {label:'Verify on Robinhood',detail:'The smart account checks the signature. Changing the recipient or amount invalidates it.'}
]};
function steps(p) {
  return '<ol class="stages">'+p.steps.map((s,i)=>'<li><button type="button" class="stage" data-stage="'+i+'" aria-pressed="'+(i===0)+'"><span class="step-no" aria-hidden="true">0'+(i+1)+'</span><span><strong>'+esc(s.label)+'</strong><small>'+esc(s.detail)+'</small></span></button></li>').join('')+'</ol>';
}
function entry(p) {
  return '<section class="entry" id="project-'+p.id+'" aria-labelledby="title-'+p.id+'"><details><summary><h4 id="title-'+p.id+'">'+esc(p.name)+'</h4><span class="plus" aria-hidden="true"></span></summary><div class="project-body"><p>'+esc(p.description)+'</p><div class="demo project-demo" data-id="'+p.id+'"><div class="demo-drawing"><div class="drawing-meta"><span>'+esc(p.name)+'</span><span>Walkthrough</span></div><svg viewBox="0 0 480 230" aria-hidden="true"></svg></div>'+steps(p)+'</div><a class="inline-link" href="'+esc(p.href)+'">Explore '+esc(p.name)+' ↗</a></div></details></section>';
}
function field(){
  const columns=[1020,820,650,445,245,20], arrows=[], points=[];
  const y=(d,i)=>240+((i+.5)/2**(5-d)-.5)*680;
  for(let layer=0; layer<5; layer++){
    const rows=[];
    for(let i=0;i<2**(5-layer);i++){
      const x=columns[layer],end=columns[layer+1],startY=y(layer,i),endY=y(layer+1,Math.floor(i/2)),bend=(x-end)*.48;
      const seg=' C'+(x-bend)+' '+startY+' '+(end+bend)+' '+endY+' '+end+' '+endY;
      rows.push(seg); points.push('<path class="wire" d="M'+x+' '+startY+seg+'"/>');
      if(i%2===0)points.push('<circle cx="'+end+'" cy="'+endY+'" r="2.4"/>');
    }
    arrows.push(rows);
  }
  for(const [n,leaf] of [2,13,27].entries()){
    let i=leaf,d='M'+columns[0]+' '+y(0,leaf);
    for(const rows of arrows){d+=rows[i];i=Math.floor(i/2)}
    points.push('<path class="flow" style="--delay:-'+(n*3.9+1.5)+'s" pathLength="100" d="'+d+'"/>');
  }
  return '<svg viewBox="0 0 950 540" preserveAspectRatio="xMidYMid slice">'+points.join('')+'</svg>';
}
const directory = families.map((fam,i)=>'<div class="family" data-family="'+esc(fam)+'"><h3>'+esc(fam)+'</h3>'+catalog.filter(p=>p.family===fam).map(entry).join('')+'</div>').join('');
const filterNames=['All projects',...families];
const filters=filterNames.map((f,i)=>'<button type="button" data-filter="'+esc(i?f:'')+'" aria-pressed="'+(!i)+'">'+esc(f)+'</button>').join('');
const logo=read('../../research/gh0st-wallet/site/wallet/assets/wallet-dots.svg').replace('<svg ','<svg id="dot-wallet" role="img" aria-label="GH0ST Wallet dot logo" ');
const data = Object.fromEntries([wallet,...catalog].map(p=>[p.id,p]));
const html=read('index.template.html').replace('{{FIELD}}',field()).replace('{{LOGO}}',logo).replace('{{WALLET_STEPS}}',steps(wallet)).replace('{{FILTERS}}',filters).replace('{{PROJECTS}}',directory);
fs.mkdirSync(path.join(root,'dist'),{recursive:true});
write('index.html',html);
write('protocol-home.css',read('home.css')+'\n'+read('art.css'));
write('protocol-home.js',read('art.js')+'\n;(()=>{const projects='+JSON.stringify(data).replace(/</g,'\\u003c')+';\n'+read('home.js')+'\n})();');
write('observatory.html',read('observatory.html'));
console.log(catalog.length+' projects, '+families.length+' families');
