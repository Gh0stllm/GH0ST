// Both canvases share a single, visibility-aware animation clock.
const surface = $('#sculpture');
const backdrop = $('#undertow');
const pen = surface.getContext('2d');
const wash = backdrop.getContext('2d');
const tau = Math.PI * 2;
const markDots = all('.brand-mark circle', $('.brand')).map(dot => ({
  x:(+dot.getAttribute('cx')-645)/506, y:(+dot.getAttribute('cy')-620)/506,
  r:+dot.getAttribute('r')/506, color:dot.getAttribute('fill')
}));
const pointer={x:0,y:0}, drift={x:0,y:0};
const sceneButtons=all('[data-scene]'), destination=$('#scene-link');
const names={wallet:'Wallet',s0ul:'S0UL',gl3:'GL3'};
let mode='wallet', clock=0, frame=0, last=0, heroVisible=true, backgroundAt=-1;
let scatter=1, oldMode=mode;
const designPoints={wallet:markDots};
for(const key of ['s0ul','gl3']){
  designPoints[key]=markDots.map((dot,i)=>{
    if(key==='s0ul'){
      const v=1-2*(i+.5)/markDots.length, ring=Math.sqrt(1-v*v), angle=i*2.399963;
      return {x:ring*Math.cos(angle),y:v,z:ring*Math.sin(angle),r:.016,color:i%7===0?'#fff4cb':'#ffb85f'};
    }
    const plane=i%3, cell=Math.floor(i/3), side=Math.ceil(Math.sqrt(markDots.length/3));
    const x=(cell%side)/(side-1)-.5, y=Math.floor(cell/side)/(side-1)-.5;
    return {x:(x-y)*.93,y:(x+y)*.4+(plane-1)*.57,z:x+y,r:.019,color:['#ffc16b','#ff9368','#ead2b2'][plane]};
  });
}
function fit(canvas,ctx){
  const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(devicePixelRatio||1,1.65);
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
  }
  ctx.setTransform(dpr,0,0,dpr,0,0);return [w,h];
}
function ribbons(t){
  if(!wash)return;
  const [w,h]=fit(backdrop,wash),light=root.dataset.theme==='light';
  wash.clearRect(0,0,w,h);
  const swell=wash.createRadialGradient(w*.82,h*.43,0,w*.82,h*.43,w*.73);
  swell.addColorStop(0,light?'#f7c99c88':'#69371f51');swell.addColorStop(.48,light?'#d6a69624':'#492a352d');swell.addColorStop(1,'transparent');
  wash.fillStyle=swell;wash.fillRect(0,0,w,h);
  for(let strand=0;strand<32;strand++){
    const u=strand/31;wash.beginPath();
    for(let i=0;i<=72;i++){
      const x=i/72, bend=Math.sin(5.4*x+u*1.85+t*.16)*.087+Math.sin(x*9-u*2.4+t*.11)*.028;
      const y=h*(.83-.55*x+u*.16+bend)+Math.sin(x*3+t*.19)*14;
      if(i)wash.lineTo(x*w,y);else wash.moveTo(0,y);
    }
    wash.strokeStyle=light?'rgba(124,62,33,.12)':'rgba(228,144,91,.17)';wash.lineWidth=.65;wash.stroke();
  }
  for(let i=0;i<72;i++){
    const x=((i*.618033+t*(.001+i%3*.0004))%1)*w,y=((i*.41421+.08*Math.sin(t*.14+i))%1+1)%1*h;
    wash.fillStyle=light?'#83462e61':'#ffd09c66';wash.fillRect(x,y,i%6===0?2:1,1);
  }
}
function orbital(a,band,t){
  const e=.17+band*.009, twist=-.37+band*.008+.025*Math.sin(t*.28);
  const ripple=.028*Math.sin(4*a+t*.65+band*.14);
  const x=Math.cos(a)*(1.42+band*.019+ripple), y=Math.sin(a)*(e+ripple);
  return [x*Math.cos(twist)-y*Math.sin(twist),x*Math.sin(twist)+y*Math.cos(twist)];
}
function drawSculpture(t){
  if(!pen)return;
  const [w,h]=fit(surface,pen),s=Math.min(w/3.7,h/2.56),light=root.dataset.theme==='light';
  pen.clearRect(0,0,w,h);pen.save();pen.translate(w*.50+drift.x*3,h*.50+drift.y*3);pen.scale(s,s);
  const halo=pen.createRadialGradient(0,0,.1,0,0,1.47);
  halo.addColorStop(0,light?'#d9863937':'#ae542933');halo.addColorStop(.65,light?'#d9863915':'#91412c21');halo.addColorStop(1,'transparent');
  pen.fillStyle=halo;pen.fillRect(-1.5,-1.5,3,3);
  function bands(front){
    const shift=front?0:Math.PI;
    for(let k=0;k<17;k++){
      pen.beginPath();
      for(let j=0;j<=88;j++){const a=shift+Math.PI*j/88,[x,y]=orbital(a,k,t);if(j)pen.lineTo(x,y);else pen.moveTo(x,y)}
      pen.lineWidth=(k%6===0?1.15:.55)/s;pen.strokeStyle=light?(front?'#a4542d85':'#9c572e55'):(front?'#ffad6ca8':'#f49a686d');pen.stroke();
    }
    for(let i=0;i<14;i++){
      const a=(i*.74+t*(.18+(i%3)*.035))%tau;if((a<Math.PI)!==front)continue;
      const [x,y]=orbital(a,i%17,t);pen.beginPath();pen.arc(x,y,i%4===0?.016:.009,0,tau);
      pen.fillStyle=light?'#854121':'#ffe6b3';pen.fill();
    }
  }
  bands(false);
  const rotation=Math.sin(t*.4)*.07+drift.x*.12, bob=Math.sin(t*.72)*.022;
  const smooth=scatter*scatter*(3-2*scatter);
  for(let i=0;i<markDots.length;i++){
    function project(key){
      const d=designPoints[key][i], spin=key==='s0ul'?t*.33:rotation;
      const z=d.z||0,x=d.x*Math.cos(spin)+z*Math.sin(spin);
      return {x,y:d.y+bob+.023*Math.sin(t*1.65+d.x*2+d.y*2)+(drift.y*.025*d.x),depth:z*Math.cos(spin)-d.x*Math.sin(spin),d};
    }
    const a=project(oldMode),b=project(mode),x=a.x+(b.x-a.x)*smooth,y=a.y+(b.y-a.y)*smooth;
    const r=a.d.r+(b.d.r-a.d.r)*smooth;
    pen.fillStyle=smooth<.48?a.d.color:b.d.color;
    if(light&&pen.fillStyle.match(/^#f[fed][feda]/i))pen.fillStyle='#704226';
    pen.globalAlpha=mode==='s0ul'?.58+.42*(b.depth+1)/2:.94;
    pen.beginPath();pen.arc(x*.79,y*.79,r*.76,0,tau);pen.fill();
  }
  pen.globalAlpha=1;bands(true);pen.restore();
}
function drawFrame(now){
  frame=0;if(document.hidden)return;
  const moving=root.dataset.motion==='active',dt=last?Math.min((now-last)/1000,.07):0;
  if(moving&&last&&dt<.030){frame=requestAnimationFrame(drawFrame);return}
  last=now;if(moving)clock+=dt;
  drift.x+=(pointer.x-drift.x)*.11;drift.y+=(pointer.y-drift.y)*.11;
  scatter=moving?Math.min(1,scatter+dt*1.9):1;
  if(backgroundAt<0||clock-backgroundAt>.077||!moving){ribbons(clock);backgroundAt=clock}
  if(heroVisible)drawSculpture(clock);
  if(moving)frame=requestAnimationFrame(drawFrame);
}
function wake(){if(!frame&&!document.hidden){last=0;frame=requestAnimationFrame(drawFrame)}}
sceneButtons.forEach(button=>button.onclick=()=>{
  oldMode=mode;mode=button.dataset.scene;scatter=0;
  sceneButtons.forEach(el=>el.setAttribute('aria-pressed',String(el===button)));
  destination.textContent='Explore '+names[mode];destination.href=mode==='wallet'?'#wallet':'#project-'+mode;wake();
});
surface.addEventListener('pointermove',e=>{const rect=surface.getBoundingClientRect();pointer.x=(e.clientX-rect.left)/rect.width*2-1;pointer.y=(e.clientY-rect.top)/rect.height*2-1});
surface.addEventListener('pointerleave',()=>{pointer.x=pointer.y=0});
new IntersectionObserver(([entry])=>{heroVisible=entry.isIntersecting;wake()}).observe(surface);
new ResizeObserver(()=>{backgroundAt=-1;wake()}).observe(surface);
window.addEventListener('resize',()=>{backgroundAt=-1;wake()});
new MutationObserver(()=>{backgroundAt=-1;wake()}).observe(root,{attributes:true,attributeFilter:['data-motion','data-theme']});
document.addEventListener('visibilitychange',()=>{cancelAnimationFrame(frame);frame=0;wake()});wake();
