(() => {
  const canvas = document.getElementById('diagram');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const tau = Math.PI * 2;
  let width = 0, height = 0, handle = 0, last = 0, visible = true, pointerX = 0, pointerY = 0;
  const colors = ['242,181,147','199,238,181'];
  function draw(now) {
    const scale = Math.min(width/365, height/218), t = reduced.matches ? 0 : now/1000;
    if (!scale) return;
    ctx.clearRect(0,0,width,height);
    ctx.save(); ctx.translate(width/2,height*.47);ctx.scale(scale,scale);
    function xy(x,y,z) {
      return [x*.94+y*(.5+pointerX*.045),-x*.23+y*(.27+pointerY*.045)-z*.84];
    }
    function line(points,stroke,w=.5) {
      ctx.beginPath();points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.strokeStyle=stroke;ctx.lineWidth=w;ctx.stroke();
    }
    function rim(x,r,stroke,w,angle=0,warp=0) {
      const points=[];for(let j=0;j<=100;j++){const a=j*tau/100, radius=r+warp*Math.sin(3*a+angle);points.push(xy(x,radius*Math.cos(a),radius*Math.sin(a)));}line(points,stroke,w);
    }
    function shell(side) {
      const dir=side===0?-1:1,c=colors[side],xc=dir*67;
      for(let layer=0;layer<14;layer++) {
        const s=layer/13,x=xc+(s-.5)*24;
        rim(x,78+3*Math.sin(s*Math.PI),'rgba('+c+','+(.20+.4*s)+')',.5,t*.12+side,2.4);
        rim(x,53-1.4*Math.sin(s*Math.PI),'rgba('+c+',.28)',.43,t*.12+side,1.5);
      }
      for(let j=0;j<106;j++){
        const a=j*tau/106, w=.55+.44*Math.sin(a+1.4);
        const path=[];for(let k=0;k<=12;k++){
          const u=k/12, b=a+u*.17, r=53+26*u+1.6*Math.sin(3*b+t*.12+side);
          path.push(xy(xc+12+2*Math.sin(Math.PI*u),r*Math.cos(b),r*Math.sin(b)));
        }line(path,'rgba('+c+','+(.2+.5*w)+')',j%5===0?.84:.42);
        const b=a+.17, r=79+2*Math.sin(3*b+t*.12+side),[x,y]=xy(xc+12,r*Math.cos(b),r*Math.sin(b));
        if(j%3===0){ctx.fillStyle='rgba('+c+',.9)';ctx.beginPath();ctx.arc(x,y,.76,0,tau);ctx.fill();}
      }
      rim(xc+12,80,'rgba('+c+',.86)',.78,t*.12+side,2.4);
    }
    // Signed requests traverse two collars and meet on the same token axis.
    shell(0);
    for(let j=0;j<24;j++){
      const a=j*tau/24,path=[];
      for(let i=0;i<=50;i++){
        const u=i/50,x=-67+134*u, b=a+u*.85, r=48*(.44+.56*Math.cos(Math.PI*u)**2);
        path.push(xy(x,r*Math.cos(b), r*Math.sin(b)));
      }
      line(path,'rgba(207,226,203,'+(.13+.2*(.5+.5*Math.sin(a)))+')',.5);
      if(j%3===0){const q=((t*.17+j/24)%1),p=path[Math.round(q*50)];ctx.fillStyle='rgba(233,245,220,.9)';ctx.fillRect(p[0]-.8,p[1]-.8,1.6,1.6);}
    }
    shell(1);
    for(const side of [-1,1]) {
      const off=side*79, begin=xy(off,0,0), end=xy(side*154,0,0);
      line([begin,end],side<0?'#957664':'#829a7e',.5);
      for(let j=0;j<10;j++){const p=xy(side*(105+j*4),0,0);line([[p[0],p[1]-1.8],[p[0],p[1]+1.8]],'#728575',.45);}
    }
    ctx.restore();
  }
  function tick(now) {
    handle=0;if(!visible||document.hidden)return;
    if(now-last>47){draw(now);last=now;}
    if(!reduced.matches) handle=requestAnimationFrame(tick);
  }
  function update() {
    cancelAnimationFrame(handle);handle=0;
    draw(performance.now());
    if(visible&&!document.hidden&&!reduced.matches)handle=requestAnimationFrame(tick);
  }
  function size(){
    const r=canvas.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,2);width=r.width;height=r.height;
    canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);update();
  }
  new ResizeObserver(size).observe(canvas);
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;update();}).observe(canvas);
  canvas.addEventListener('pointermove',e=>{if(reduced.matches)return;const r=canvas.getBoundingClientRect();pointerX=(e.clientX-r.left)/r.width-.5;pointerY=(e.clientY-r.top)/r.height-.5;});
  canvas.addEventListener('pointerleave',()=>{pointerX=pointerY=0;});
  document.addEventListener('visibilitychange',update);reduced.addEventListener('change',update);size();
})();
