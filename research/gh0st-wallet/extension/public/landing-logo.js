// The bundled mark supplies both the stationary artwork and the eye patches.
export async function animateLandingLogo(image,canvas){
  try{await image.decode();}catch{return;}
  const ctx=canvas.getContext("2d");
  if(!ctx)return;
  const size=image.naturalWidth, ratio=size/512;
  canvas.width=canvas.height=size;
  const lit=document.createElement("canvas");
  const strip=document.createElement("canvas");
  lit.width=lit.height=strip.width=strip.height=size;
  const light=lit.getContext("2d"),mask=strip.getContext("2d");
  if(!light||!mask)return;
  light.drawImage(image,0,0);
  const pixels=light.getImageData(0,0,size,size);
  for(let i=0;i<pixels.data.length;i+=4){
    const red=pixels.data[i];
    pixels.data[i]=red*1.08;
    pixels.data[i+1]+=red*.33;
    pixels.data[i+2]+=red*.5;
  }
  light.putImageData(pixels,0,0);
  // Paint the animated eyes over a clean, transparent face.
  const face=document.createElement("canvas");face.width=face.height=size;
  const base=face.getContext("2d");if(!base)return;
  base.drawImage(image,0,0);
  for(const x of [217,271]){
    const width=x===217?32:28;
    base.clearRect(Math.floor(x*ratio),Math.floor(221*ratio),Math.ceil(width*ratio)+1,Math.ceil(20*ratio)+1);
    light.clearRect(Math.floor(x*ratio),Math.floor(221*ratio),Math.ceil(width*ratio)+1,Math.ceil(20*ratio)+1);
  }
  const reduced=matchMedia("(prefers-reduced-motion: reduce)");
  const hero=image.closest(".desk-card");
  let front=true,running=false,frame=0,timer=0,arrival=0,gazeX=0,gazeY=0,aimX=0,aimY=0;

  function eye(x,y,w,h,open,glance){
    const dx=gazeX+4*glance,dy=gazeY-2*glance;
    ctx.drawImage(image,x*ratio,y*ratio,w*ratio,h*ratio,x+dx,y+dy+h*(1-open)/2,w,h*open);
  }
  function draw(now){
    frame=0;
    if(!running)return;
    const age=now-arrival;
    const phase=age>=9400?(age-9400)%11200:age-1020;
    const open=phase>=0&&phase<300?1-.91*Math.sin(Math.PI*phase/300)**2:1;
    const glance=age>=190&&age<1170?Math.sin(Math.PI*(age-190)/980)**2:0;
    gazeX+=(aimX-gazeX)*.24;gazeY+=(aimY-gazeY)*.24;
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.clearRect(0,0,512,512);
    ctx.drawImage(face,0,0,512,512);
    if(age>=140&&age<1050){
      const x=-135+900*(age-140)/910;
      const band=mask.createLinearGradient(x*ratio,0,(x+100)*ratio,45*ratio);
      band.addColorStop(0,"transparent");band.addColorStop(.5,"white");band.addColorStop(1,"transparent");
      mask.globalCompositeOperation="copy";mask.drawImage(lit,0,0);
      mask.globalCompositeOperation="destination-in";mask.fillStyle=band;mask.fillRect(0,0,size,size);
      ctx.drawImage(strip,0,0,512,512);
    }
    eye(217,221,32,20,1,glance);eye(271,221,28,20,open,glance);
    canvas.hidden=false;
    image.style.visibility="hidden";
    if(age<1360||(age>=9400&&phase<300)||Math.abs(aimX-gazeX)+Math.abs(aimY-gazeY)>.035){
      frame=requestAnimationFrame(draw);
    }else{
      timer=setTimeout(wake,age<9400?9400-age:11200-phase);
    }
  }
  function wake(){
    clearTimeout(timer);
    if(running&&!frame)frame=requestAnimationFrame(draw);
  }
  function sync(){
    const enabled=!document.hidden&&front&&!reduced.matches;
    if(enabled===running)return;
    running=enabled;
    if(running){arrival=performance.now();wake();return;}
    clearTimeout(timer);cancelAnimationFrame(frame);frame=0;
    aimX=aimY=gazeX=gazeY=0;canvas.hidden=true;image.style.visibility="";
  }
  hero.addEventListener("pointermove",event=>{
    if(!running||event.pointerType==="touch")return;
    const r=hero.getBoundingClientRect();
    aimX=6*Math.max(-1,Math.min(1,2*(event.clientX-r.left)/r.width-1));
    aimY=3*Math.max(-1,Math.min(1,2*(event.clientY-r.top)/r.height-1));
    wake();
  });
  hero.addEventListener("pointerleave",()=>{aimX=aimY=0;wake();});
  document.addEventListener("visibilitychange",sync);
  window.addEventListener("focus",()=>{front=true;sync();});
  window.addEventListener("blur",()=>{front=false;sync();});
  reduced.addEventListener("change",sync);sync();
}
