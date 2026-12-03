export function instrument(canvas) {
  const ctx=canvas.getContext('2d');
  if(!ctx) return ()=>{};
  const quiet=matchMedia('(prefers-reduced-motion: reduce)');
  let frame=0,last=0,visible=true,first=false,second=false;
  function draw(time) {
    const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(devicePixelRatio||1,2);
    if(w<2||h<2)return;
    if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)) {
      canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    }
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
    const t=quiet.matches?0:time/1000,cx=w*.5,cy=h*.50,unit=Math.min(w*.205,h*.36);
    ctx.lineWidth=.6;ctx.strokeStyle='#364138';ctx.setLineDash([2,6]);
    ctx.beginPath();ctx.moveTo(20,cy);ctx.lineTo(w-20,cy);ctx.moveTo(cx,39);ctx.lineTo(cx,h-39);ctx.stroke();ctx.setLineDash([]);
    // Two nested wave bands. Bright travelling points correspond to a locally verified signature.
    for(let side=0;side<2;side++) {
      const sign=side?-1:1,age=(first&&side===0)||(second&&side===1);
      const tint=side?'242,184,152':'203,235,168';
      for(let j=0;j<28;j++) {
        ctx.strokeStyle='rgba('+tint+','+(age?.66:.36)+')';ctx.lineWidth=j%6===0?1.2:.62;ctx.beginPath();
        for(let k=0;k<=156;k++){
          const a=k/156*Math.PI*2,layer=(j-13.5)/27;
          const modulation=1+.088*Math.cos(3*a+layer*2+t*.15*sign);
          const rx=unit*modulation*(.8+layer*.33),ry=unit*(.86+layer*.28);
          const x=(rx*Math.cos(a)),y=(ry*Math.sin(a));
          const twist=sign*(.61+.2*Math.sin(a+layer*2+t*.09));
          const px=cx+sign*unit*.43+x*Math.cos(twist)-y*Math.sin(twist);
          const py=cy+y*Math.cos(twist)+x*Math.sin(twist)*.47+layer*unit*.22;
          if(k===0)ctx.moveTo(px,py);else ctx.lineTo(px,py);
          if(age&&Math.abs(k-(time/24+j*4)%156)<.6&&j%5===0){ctx.fillStyle='rgb('+tint+')';ctx.fillRect(px,py,2,2);}
        }ctx.closePath();ctx.stroke();
      }
    }
  }
  function tick(now){if(now-last>65){draw(now);last=now;}if(visible&&!quiet.matches&&!document.hidden)frame=requestAnimationFrame(tick);}
  function restart(){cancelAnimationFrame(frame);draw(performance.now());if(visible&&!quiet.matches&&!document.hidden)frame=requestAnimationFrame(tick);}
  new ResizeObserver(restart).observe(canvas);new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;restart();}).observe(canvas);
  quiet.addEventListener('change',restart);document.addEventListener('visibilitychange',restart);restart();
  return (ec,pq)=>{first=ec;second=pq;restart();};
}
