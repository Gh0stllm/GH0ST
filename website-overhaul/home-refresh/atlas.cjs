// Two projections keep the same four destinations readable on narrow and wide screens.
module.exports = function atlas(compact) {
  const width=compact?420:1200, height=compact?290:330;
  const key=compact?'pocket':'landscape';
  const stops=[
    {name:'GH0ST Wallet',href:'/wallet/',u:.18,v:.76},
    {name:'AgentKit',href:'#project-agentkit',u:.43,v:.36},
    {name:'GL3',href:'#project-gl3',u:.65,v:.81},
    {name:'S0UL',href:'#project-s0ul',u:.83,v:.36}
  ];
  function hill(u,v,x,y,w,d,h){return h*Math.exp(-((u-x)**2/w**2+(v-y)**2/d**2))}
  function project(u,v){
    const elevation=hill(u,v,.21,.53,.14,.34,.34)+hill(u,v,.57,.42,.21,.32,.44)+hill(u,v,.8,.61,.095,.3,.30);
    const fold=.022*Math.sin(21*u+7*v)+.013*Math.sin(42*u-4*v);
    return [(u*1.04-.02)*width,(.22+.75*v-elevation-fold)*height];
  }
  const pair=point=>point.map(n=>n.toFixed(1)).join(' ');
  function pathAt(points){return 'M'+points.map(pair).join(' L')}
  const lines=[];
  for(let i=0;i<=49;i++){
    const v=i/49,points=Array.from({length:105},(_,j)=>project(j/104,v));
    const d=pathAt(points);
    lines.push('<path d="'+d+' L'+(width+25)+' '+(height+15)+' H-25Z" fill="var(--terrain)"/><path d="'+d+'" stroke="url(#ink-'+key+')" stroke-opacity="'+(.44+v*.5).toFixed(2)+'"/>');
  }
  const pins=stops.map((s,i)=>{
    const [x,y]=project(s.u,s.v);
    const lx=compact&&i===0?6:0,ly=compact?-22:-30,wide=s.name.length*(compact?7.1:8.6)+18;
    return '<a href="'+s.href+'" aria-label="Explore '+s.name+'" class="map-pin" style="--beat:-'+i*.9+'s" transform="translate('+pair([x,y])+')"><rect x="'+(lx-wide/2)+'" y="'+(ly-20)+'" width="'+wide+'" height="'+(38-ly)+'" fill="transparent"/><path d="M0 0V'+(ly+3)+'" class="pin-stem"/><circle r="10" class="pin-echo"/><circle r="4" class="pin-core"/><rect class="pin-label" x="'+(lx-wide/2)+'" y="'+(ly-18)+'" width="'+wide+'" height="22" rx="3"/><text text-anchor="middle" x="'+lx+'" y="'+(ly-3)+'">'+s.name+'</text></a>';
  });
  return '<svg class="terrain-map '+key+'" viewBox="0 0 '+width+' '+height+'" aria-label="Interactive map of featured projects"><defs><linearGradient id="ink-'+key+'"><stop stop-color="#557d72"/><stop offset=".21" stop-color="#b3a576"/><stop offset=".47" stop-color="#67998e"/><stop offset=".65" stop-color="#d4ac6a"/><stop offset="1" stop-color="#587768"/></linearGradient></defs><g class="contours" stroke-width=".74" fill="none">'+lines.join('')+'</g>'+pins.join('')+'</svg>';
};
