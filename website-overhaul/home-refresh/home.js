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
root.dataset.theme=read('gh0st-protocol-theme')==='light'?'light':'dark';
paintTheme();theme.onclick=()=>{root.dataset.theme=root.dataset.theme==='dark'?'light':'dark';save('gh0st-protocol-theme',root.dataset.theme);paintTheme()};
let userPaused=read('gh0st-protocol-pause-motion')==='yes';
function paintMotion(){
  root.dataset.motion=userPaused||reduced.matches?'paused':'active';
  motion.textContent=userPaused?'Play motion':'Pause motion';
}
paintMotion();motion.onclick=()=>{userPaused=!userPaused;save('gh0st-protocol-pause-motion',userPaused?'yes':'no');paintMotion()};
reduced.addEventListener('change',paintMotion);
const menu=$('#menu'), links=$('#mobile-links');
function closeMenu(){links.hidden=true;menu.setAttribute('aria-expanded','false')}
menu.onclick=()=>{links.hidden=!links.hidden;menu.setAttribute('aria-expanded',String(!links.hidden))};
links.addEventListener('click',closeMenu);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!links.hidden){closeMenu();menu.focus()}});
matchMedia('(min-width:741px)').addEventListener('change',closeMenu);

const onScreen=new IntersectionObserver(entries=>{for(const {target,isIntersecting} of entries){
  target.classList.toggle('in-view',isIntersecting&&!document.hidden);
}});
const observable=all('.atlas-head,.featured-product,.library,.evidence,.demo');
observable.forEach(el=>onScreen.observe(el));
document.addEventListener('visibilitychange',()=>{for(const el of observable){onScreen.unobserve(el);el.classList.remove('in-view');if(!document.hidden)onScreen.observe(el)}});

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
