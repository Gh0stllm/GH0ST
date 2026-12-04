const root=document.documentElement;
const $=(s,n=document)=>n.querySelector(s);
const all=(s,n=document)=>Array.from(n.querySelectorAll(s));
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const theme=$('#theme'),motion=$('#motion');
function save(key,value){try{localStorage.setItem(key,value)}catch{}}
function read(key){try{return localStorage.getItem(key)}catch{return null}}
function paintTheme(){
  const dark=root.dataset.theme==='dark';
  theme.setAttribute('aria-label',dark?'Switch to light theme':'Switch to dark theme');
  $('meta[name="theme-color"]').content=dark?'#0d1214':'#f8f5ec';
}
paintTheme();theme.onclick=()=>{root.dataset.theme=root.dataset.theme==='dark'?'light':'dark';save('gh0st-wallet-theme',root.dataset.theme);paintTheme()};
let userPaused=read('gh0st-wallet-pause-field')==='yes';
function paintMotion(){
  root.dataset.motion=userPaused||reduced.matches?'paused':'active';
  motion.textContent=userPaused?'Play motion':'Pause motion';
  document.dispatchEvent(new Event('wallet-motion-change'));
}
paintMotion();motion.onclick=()=>{userPaused=!userPaused;save('gh0st-wallet-pause-field',userPaused?'yes':'no');paintMotion()};
reduced.addEventListener('change',paintMotion);
const menu=$('#menu'), links=$('#mobile-links');
function closeMenu(){links.hidden=true;menu.setAttribute('aria-expanded','false')}
menu.onclick=()=>{links.hidden=!links.hidden;menu.setAttribute('aria-expanded',String(!links.hidden))};
links.addEventListener('click',closeMenu);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!links.hidden){closeMenu();menu.focus()}});
matchMedia('(min-width:741px)').addEventListener('change',closeMenu);

const logo=$('#dot-wallet'),dots=all('circle',logo).map(el=>({el,x:el.cx.baseVal.value,y:el.cy.baseVal.value}));let pointer=null,wave=null,frame=0;
function resetLogo(){
  cancelAnimationFrame(frame);frame=0;pointer=null;wave=null;
  for(const dot of dots)dot.el.removeAttribute('transform');
}
function draw(now){
  frame=0;
  if(root.dataset.motion==='paused'||document.hidden||!$('.hero').classList.contains('in-view')){resetLogo();return}
  if(wave&&now-wave.time>1650)wave=null;
  for(const dot of dots){
    let dx=0,dy=0;
    if(pointer){const x=dot.x-pointer.x,y=dot.y-pointer.y,d=Math.max(1,Math.hypot(x,y)),force=76*Math.max(0,1-d/230)**2;dx+=x/d*force;dy+=y/d*force}
    if(wave){const x=dot.x-wave.x,y=dot.y-wave.y,d=Math.max(1,Math.hypot(x,y)),phase=((now-wave.time)*.98-d)/245;
      if(phase>0&&phase<1){const force=Math.sin(phase*Math.PI)**2*wave.power;dx+=x/d*force;dy+=y/d*force}}
    if(Math.abs(dx)+Math.abs(dy)>.08)dot.el.setAttribute('transform','translate('+dx.toFixed(2)+' '+dy.toFixed(2)+')');
    else if(dot.el.hasAttribute('transform'))dot.el.removeAttribute('transform');
  }
  if(wave)frame=requestAnimationFrame(draw);
}
function wake(){if(!frame && root.dataset.motion==='active') frame=requestAnimationFrame(draw)}
function localPoint(e){const matrix=logo.getScreenCTM();return matrix?new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse()):null}
function ripple(point,power=52){if(!point||root.dataset.motion!=='active')return;wave={x:point.x,y:point.y,time:performance.now(),power};wake()}
logo.onpointermove=e=>{if(e.pointerType!=='touch'){pointer=localPoint(e);wake()}};
logo.onpointerleave=logo.onpointercancel=()=>{pointer=null;wake()};
logo.onpointerdown=e=>ripple(localPoint(e));
$('#ripple').onclick=()=>ripple({x:625,y:625});
document.addEventListener('wallet-motion-change',resetLogo);
let introduced=false;
const onScreen=new IntersectionObserver(entries=>{for(const {target,isIntersecting} of entries){
  target.classList.toggle('in-view',isIntersecting&&!document.hidden);
  if(target.classList.contains('hero')){
    if(isIntersecting&&!introduced&&!document.hidden){introduced=true;ripple({x:350,y:840},29)}
    if(!isIntersecting)resetLogo();
  }
}});
const observable=all('.hero,.wallet-band,.library,.evidence,.demo');
observable.forEach(el=>onScreen.observe(el));
document.addEventListener('visibilitychange',()=>{for(const el of observable){onScreen.unobserve(el);el.classList.remove('in-view');if(!document.hidden)onScreen.observe(el)}if(document.hidden)resetLogo()});

const demos=all('.demo'),states=new Map();
for(const demo of demos){
  const project=projects[demo.dataset.id],stageButtons=all('.stage',demo);
  function render(step){
    const index=(step+3)%3;
    states.get(demo).step=index;
    window.GhostDiagram.mount($('svg',demo),project,index);
    stageButtons.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));
  }
  const state={step:0,manual:false,render};states.set(demo,state);
  stageButtons.forEach((b,i)=>b.onclick=()=>{state.manual=true;render(i)});
  if(demo.closest('details'))demo.closest('details').addEventListener('toggle',()=>{
    if(demo.closest('details').open){
      render(state.step);
      const group=demo.closest('.family');
      all('details[open]',group).filter(other=>other!==demo.closest('details')).forEach(other=>other.open=false);
    }
  });
  else render(0);
}
setInterval(()=>{if(document.hidden||root.dataset.motion==='paused')return;
  for(const [demo,state] of states){
    if(!state.manual && demo.classList.contains('in-view') && !demo.matches(':focus-within,:hover') && (!demo.closest('details')||demo.closest('details').open))state.render(state.step+1);
  }
},4200);
const familyButtons=all('[data-filter]'),families=all('.family'),lookup=$('#lookup'),empty=$('#empty');
let selection=familyButtons[1]?.dataset.filter||'';
function filter(openFirst=false){
  const query=lookup.value.trim().toLowerCase();
  for(const b of familyButtons)b.setAttribute('aria-pressed',String(b.dataset.filter===selection));
  let count=0;
  for(const family of families){
    let local=0;
    for(const section of all('.entry',family)){
      const item=projects[section.id.slice(8)];
      section.hidden=Boolean(selection&&selection!==item.family)||Boolean(query&&!([item.name,item.id,item.family,item.description].join(' ').toLowerCase().includes(query)));
      if(!section.hidden){count++;local++}
    }
    family.hidden=local===0;
  }
  empty.hidden=count!==0;
  $('#match-count').textContent=count+(count===1?' project':' projects');
  if(openFirst){const first=$('.family:not([hidden]) .entry:not([hidden]) details');if(first)first.open=true}
}
familyButtons.forEach(b=>b.onclick=()=>{selection=b.dataset.filter;filter(true)});
lookup.oninput=()=>{selection='';filter()};
$('#clear-search').onclick=()=>{lookup.value='';selection='';filter(true);lookup.focus()};
filter(true);
function followHash(){
  const id=location.hash.slice(1);
  const old=['transmissions','systems','research','proof','roadmap'];
  if(old.includes(id)){location.replace('/observatory#'+id);return}
  if(!id.startsWith('project-'))return;
  const section=document.getElementById(id);
  if(!section||!section.classList.contains('entry'))return;
  selection=section.closest('.family').dataset.family;lookup.value='';filter();$('details',section).open=true;
  section.scrollIntoView({block:'start',behavior:'instant'});
}
window.addEventListener('hashchange',followHash);followHash();
const copy=$('#copy-token');copy.onclick=async()=>{
  try{await navigator.clipboard.writeText($('code',copy).textContent);$('span',copy).textContent='Copied'}
  catch{const range=document.createRange();range.selectNodeContents($('code',copy));const s=getSelection();s.removeAllRanges();s.addRange(range);$('span',copy).textContent='Address selected'}
};
