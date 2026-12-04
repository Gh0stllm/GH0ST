(() => {
  const root=document.documentElement;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const theme=document.querySelector('#theme');
  function setTheme(value) {
    root.dataset.theme=value;
    theme.querySelector('.theme-label').textContent=value==='dark'?'Dark':'Light';
    theme.setAttribute('aria-label','Switch to '+(value==='dark'?'light':'dark')+' theme');
    document.querySelector('meta[name="theme-color"]').content=value==='dark'?'#0d1214':'#f8f5ec';
  }
  setTheme(root.dataset.theme);
  theme.onclick=()=>{
    const value=root.dataset.theme==='dark'?'light':'dark';
    setTheme(value);
    try{localStorage.setItem('gh0st-wallet-theme',value)}catch{}
  };
  const logo = document.querySelector('#dot-wallet');
  const dots = [...logo.querySelectorAll('circle')].map((el,i) => ({
    el, x:el.cx.baseVal.value, y:el.cy.baseVal.value,
    angle:i*2.39996, dx:0, dy:0, vx:0, vy:0
  }));
  let pointer=null, pulse=null, frame=0, lastFrame=0, visible=false, introduced=false;
  function animate(now) {
    frame=0;
    if (!visible || document.hidden || reduced.matches || root.dataset.motion === 'paused') return;
    const dt=Math.min(2,Math.max(.25,(now-lastFrame)/16.67));
    lastFrame=now;
    let moving=false;
    if(pulse && now-pulse.time>1500)pulse=null;
    for(const dot of dots){
      let tx=0,ty=0;
      if(pointer){
        const ax=dot.x-pointer.x,ay=dot.y-pointer.y,d=Math.hypot(ax,ay);
        const force=115*Math.max(0,1-d/230)**2;
        tx+=force*(d>1?ax/d:Math.cos(dot.angle));ty+=force*(d>1?ay/d:Math.sin(dot.angle));
      }
      if(pulse){
        const ax=dot.x-pulse.x,ay=dot.y-pulse.y,d=Math.hypot(ax,ay);
        const wave=(now-pulse.time)*1.05-d;
        if(wave>=0 && wave<220){
          const force=Math.sin(wave*Math.PI/220)*pulse.strength;
          tx+=force*(d>1?ax/d:Math.cos(dot.angle));ty+=force*(d>1?ay/d:Math.sin(dot.angle));
        }
      }
      if(Math.abs(tx-dot.dx)+Math.abs(ty-dot.dy)+Math.abs(dot.vx)+Math.abs(dot.vy)<.09){
        if(dot.vx || dot.vy){
          dot.dx=tx;dot.dy=ty;dot.vx=0;dot.vy=0;
          if(tx||ty)dot.el.setAttribute('transform','translate('+tx.toFixed(2)+' '+ty.toFixed(2)+')');
          else dot.el.removeAttribute('transform');
        }
        continue;
      }
      dot.vx=(dot.vx+(tx-dot.dx)*.115*dt)*Math.pow(.72,dt);
      dot.vy=(dot.vy+(ty-dot.dy)*.115*dt)*Math.pow(.72,dt);
      dot.dx+=dot.vx*dt;dot.dy+=dot.vy*dt;
      dot.el.setAttribute('transform','translate('+dot.dx.toFixed(2)+' '+dot.dy.toFixed(2)+')');moving=true;
    }
    if(moving||pulse)frame=requestAnimationFrame(animate);
  }
  function wake(){if(!frame && visible && !document.hidden && !reduced.matches){lastFrame=performance.now();frame=requestAnimationFrame(animate)}}
  function localPoint(e){
    const matrix=logo.getScreenCTM();
    return matrix?new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse()):null;
  }
  function ripple(point,strength){if(point){pulse={x:point.x,y:point.y,strength,time:performance.now()};wake()}}
  logo.addEventListener('pointermove',e=>{if(e.pointerType!=='touch'||e.buttons){pointer=localPoint(e);wake()}});
  logo.addEventListener('pointerdown',e=>{pointer=localPoint(e);ripple(pointer,52)});
  function release(){pointer=null;wake()}
  logo.addEventListener('pointerleave',release);logo.addEventListener('pointercancel',release);
  logo.addEventListener('pointerup',e=>{if(e.pointerType!=='mouse')release()});
  document.querySelector('#dot-ripple').onclick=()=>ripple({x:625,y:625},60);
  function reset(){
    cancelAnimationFrame(frame);frame=0;pointer=null;pulse=null;
    for(const dot of dots){dot.dx=dot.dy=dot.vx=dot.vy=0;dot.el.removeAttribute('transform')}
  }
  new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting;
    if(!visible){reset();return}
    if(!introduced&&!reduced.matches){introduced=true;ripple({x:325,y:860},26)}
  }).observe(logo);
  reduced.addEventListener('change',reset);
  document.addEventListener('wallet-motion-change',reset);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)reset()});

  const tree=document.querySelector('#tree');
  const ns='http://www.w3.org/2000/svg';
  const layers=Array.from({length:5},(_,depth)=>{
    const count=2**depth;
    return Array.from({length:count},(_,i)=>({x:30+(i+.5)*420/count,y:24+depth*46}));
  });
  function svg(tag,attrs){
    const el=document.createElementNS(ns,tag);
    for(const [name,val] of Object.entries(attrs))el.setAttribute(name,val);
    tree.append(el);return el;
  }
  const nodes=[],edges=[];
  for(let depth=1;depth<layers.length;depth++){
    layers[depth].forEach((p,i)=>{
      const parent=layers[depth-1][Math.floor(i/2)],mid=(p.y+parent.y)/2;
      const d='M'+p.x+' '+p.y+' C'+p.x+' '+mid+' '+parent.x+' '+mid+' '+parent.x+' '+parent.y;
      edges.push({el:svg('path',{d,class:'twig'}),d,depth,i});
    });
  }
  layers.forEach((row,depth)=>row.forEach((p,i)=>nodes.push({el:svg('circle',{cx:p.x,cy:p.y,r:depth===0?7:depth===4?3.8:5,class:'node'}),depth,i})));
  function drawTree(step,changed){
    tree.querySelectorAll('.trace').forEach(e=>e.remove());
    const leaf=changed?11:5;
    for(const item of [...edges,...nodes]){
      const lit=step===0?item.depth===4:item.i===(leaf>>(4-item.depth));
      item.el.classList.toggle('lit',lit);
      if(lit&&item.d&&step>0)svg('path',{d:item.d,pathLength:100,class:'trace'});
    }
  }
  const steps=[
    ['Read the','payment.','The phone binds the account, chain, asset, recipient, amount, nonce and expiry into one fingerprint. Here the original amount is 0.01 ETH.','PAYMENT'],
    ['Sign the','fingerprint.','SLH-DSA uses layers of hash trees. The diagram follows one illustrative path. The signature carries the information a verifier needs to check that the signing key approved this fingerprint.','HASH PATH'],
    ['Check the','signature.','This browser checks the sample with the wallet’s post-quantum algorithm and public key. Change just the amount to see whether the original signature still works.','VERIFICATION']
  ];
  const panel=document.querySelector('.lab-visual'), copy=document.querySelector('#lab-copy');
  const amount=document.querySelector('#lab-amount'),result=document.querySelector('#lab-result'),digest=document.querySelector('#digest');
  const next=document.querySelector('#lab-next'),tamper=document.querySelector('#tamper');
  let selected=0,changed=false,request=0,resources;
  async function check(ticket){
    result.textContent='Checking signature…';
    try{
      resources??=Promise.all([import('./assets/verify-example.js'),fetch('/wallet/assets/example-payment.json').then(r=>{if(!r.ok)throw Error();return r.json()})]);
      const [verifier,fixture]=await resources;
      if(ticket!==request)return;
      const checked=verifier.checkExample(fixture,changed);
      digest.textContent='Payment digest · '+checked.digest;
      result.textContent=checked.valid?'Signature accepted':'Signature rejected';
      panel.classList.toggle('rejected',!checked.valid);
      panel.dataset.verdict=checked.valid?'accepted':'rejected';
    }catch{if(ticket===request){resources=null;result.textContent='Verification unavailable';digest.textContent='Select Verify to try again.'}}
  }
  function show(step){
    selected=step;const ticket=++request;
    const [title,em,body,label]=steps[step];
    document.querySelectorAll('[data-step]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.step)===step)));
    copy.querySelector('h3').replaceChildren(document.createTextNode(title+' '),Object.assign(document.createElement('em'),{textContent:em}));
    copy.querySelector('p').textContent=body;
    panel.dataset.phase=step;delete panel.dataset.verdict;panel.classList.remove('rejected');
    document.querySelector('#diagram-label').textContent=label;
    amount.textContent=changed?'0.02 ETH':'0.01 ETH';
    tamper.hidden=step!==2;tamper.textContent=changed?'Restore 0.01 ETH':'Change amount to 0.02 ETH';
    next.textContent=['See how it signs →','Verify the signature →','Start again ↺'][step];
    digest.textContent=step===0?'Sample account · Robinhood Chain 4663':'SLH-DSA-SHA2-128s · 7,856-byte signature';
    result.textContent=step===0?'Original payment':'Sample signed';
    drawTree(step,changed);
    if(step===2)check(ticket);
  }
  document.querySelectorAll('[data-step]').forEach(b=>b.onclick=()=>{changed=false;show(Number(b.dataset.step))});
  next.onclick=()=>{changed=false;show((selected+1)%3)};
  tamper.onclick=()=>{changed=!changed;show(2)};
  show(0);
  const appear=new IntersectionObserver(entries=>entries.forEach(e=>{if(e.isIntersecting){
    if(!reduced.matches)e.target.classList.add('enters');appear.unobserve(e.target);
  }}),{threshold:.08});
  document.querySelectorAll('.section-top,.showcase,.scan-row,.journal li,.install-steps li,.shot-grid figure,.lab-foot p,.guide-item').forEach(el=>appear.observe(el));
})();

function openInstallGuide(){
  const target=document.getElementById(location.hash.slice(1));
  if(target?.classList.contains('install-card')){
    target.open=true;
    target.scrollIntoView({block:'start',behavior:'instant'});
  }
}
window.addEventListener('hashchange',openInstallGuide);
document.querySelectorAll('a[href^="#install-"]').forEach(link=>{
  link.addEventListener('click',()=>{document.getElementById(link.hash.slice(1)).open=true});
});
openInstallGuide();
const viewer=document.querySelector('#shot-view');
document.querySelectorAll('.shot-link').forEach(link=>link.addEventListener('click',event=>{
  if(event.ctrlKey || event.metaKey || event.shiftKey || !viewer.showModal)return;
  event.preventDefault();
  const caption=link.querySelector('img').alt;
  document.querySelector('#shot-caption').textContent=caption;
  document.querySelector('#shot-image').alt=caption;
  document.querySelector('#shot-image').src=link.href;
  viewer.showModal();
}));
viewer.querySelector('button').onclick=()=>viewer.close();
viewer.addEventListener('click',event=>{if(event.target===viewer)viewer.close()});

// Forked routes converge from the edge of the composition to a single root.
(() => {
  const field = document.querySelector('.proof-field');
  const drawing = field.querySelector('svg');
  const control = document.querySelector('#field-motion');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const ns = 'http://www.w3.org/2000/svg';
  function mark(tag, attributes) {
    const node = document.createElementNS(ns, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    drawing.append(node);
    return node;
  }
  // The irregular spacing gives the wallet mark a clear pocket of negative space.
  const columns = [1000, 790, 652, 500, 300, 38];
  const origin = 259;
  const yAt = (depth, index) => origin + ((index + .5) / (2 ** (5 - depth)) - .5) * 708;
  const routes = [];
  for (let depth = 0; depth < columns.length - 1; depth++) {
    const row = [];
    for (let i = 0; i < 2 ** (5 - depth); i++) {
      const x = columns[depth], end = columns[depth + 1];
      const y = yAt(depth, i), nextY = yAt(depth + 1, Math.floor(i / 2));
      const bend = (x - end) * .48;
      const d = 'M' + x + ' ' + y + ' C' + (x - bend) + ' ' + y + ' ' + (end + bend) + ' ' + nextY + ' ' + end + ' ' + nextY;
      row.push(d.slice(d.indexOf(' C')));
      mark('path', {d, class:'field-wire'});
      if (i % 2 === 0) mark('circle', {cx:end, cy:nextY, r:depth < 3 ? 2 : 3, class:'field-junction'});
    }
    routes.push(row);
  }
  [2, 13, 27].forEach((leaf, i) => {
    let index = leaf;
    let d = 'M' + columns[0] + ' ' + yAt(0, leaf);
    for (const row of routes) {
      d += row[index];
      index = Math.floor(index / 2);
    }
    const pulse = mark('path', {d, pathLength:100, class:'field-pulse'});
    pulse.style.animationDelay = (-i * 3.9 - 1.5) + 's';
  });
  let paused = false, visible = true;
  try { paused = localStorage.getItem('gh0st-wallet-pause-field') === 'yes'; } catch {}
  function refresh() {
    control.hidden = reducedMotion.matches;
    document.documentElement.dataset.motion = paused ? 'paused' : 'active';
    field.dataset.running = String(!control.hidden && document.documentElement.dataset.theme === 'dark' && visible && !document.hidden && !paused);
    control.textContent = paused ? 'Play motion' : 'Pause motion';
  }
  control.onclick = () => {
    paused = !paused;
    document.dispatchEvent(new Event('wallet-motion-change'));
    try { localStorage.setItem('gh0st-wallet-pause-field', paused ? 'yes' : 'no'); } catch {}
    refresh();
  };
  new MutationObserver(refresh).observe(document.documentElement, {attributes:true, attributeFilter:['data-theme']});
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; refresh(); }).observe(field);
  reducedMotion.addEventListener('change', refresh);
  document.addEventListener('visibilitychange', refresh);
  refresh();
})();

const visibleMotion = new IntersectionObserver(entries => {
  for (const entry of entries) entry.target.classList.toggle('motion-visible', entry.isIntersecting && !document.hidden);
});
const movingPanels = document.querySelectorAll('.lab-visual,.tour-visual');
for (const panel of movingPanels) visibleMotion.observe(panel);
document.addEventListener('visibilitychange', () => {
  for (const panel of movingPanels) {
    visibleMotion.unobserve(panel);
    panel.classList.remove('motion-visible');
    if (!document.hidden) visibleMotion.observe(panel);
  }
});
