/* Illustrations for the GH0ST product directory. All coordinates use the same 480 × 230 plate. */
(() => {
  'use strict';
  const path = (d, c='wire') => '<path class="gd-'+c+'" d="'+d+'"/>';
  const circle = (x,y,r,c='pin') => '<circle class="gd-'+c+'" cx="'+x+'" cy="'+y+'" r="'+r+'"/>';
  const rect = (x,y,w,h,r=3,c='plane') => '<rect class="gd-'+c+'" x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'"/>';
  const repeat = (n,draw) => Array.from({length:n},(_,i)=>draw(i)).join('');
  const at = (x,y,body,scale=1) => '<g transform="translate('+x+' '+y+') scale('+scale+')">'+body+'</g>';
  const phase = (index,body) => '<g class="gd-layer gd-stage-'+index+'">'+body+'</g>';
  const signal = (d) => path(d,'lane')+'<path class="gd-signal" pathLength="100" d="'+d+'"/>';
  const caption = (x,y,str) => '<text class="gd-caption" x="'+x+'" y="'+y+'" text-anchor="middle">'+str+'</text>';
  const tick = (x,y,s=1) => at(x,y,path('M-9 0l6 6 13-14','mark'),s);
  const diamond = (x,y,s) => path('M'+x+' '+(y-s)+'l'+s+' '+s+'-'+s+' '+s+'-'+s+'-'+s+'Z','tile');
  function stamp(x,y,s=1) {
    return at(x,y,circle(0,0,19,'case')+circle(0,0,15,'ring')+tick(0,0,.92),s);
  }
  function sheet(x,y,s=1,kind='rows') {
    const body=kind==='code'?path('M-10-5l-5 5 5 5m20-10 5 5-5 5m-7-11-6 13','mark'):
      kind==='hash'?barcode(-15,-6,30):path('M-15-8h27m-27 8h23m-23 8h15','detail');
    return at(x,y,path('M-22-29H10l12 12v46h-44Z','plane')+path('M10-29v12h12','wire')+body,s);
  }
  function barcode(x,y,w) {
    return at(x,y,repeat(13,i=>path('M'+(i*w/13).toFixed(2)+' 0v'+[12,9,11,6,14,9,10][i%7],'bit')));
  }
  function chip(x,y,s=1) {
    return at(x,y,rect(-25,-25,50,50,6,'plane')+rect(-17,-17,34,34,3,'tile')+
      repeat(5,i=>{const a=-16+i*8;return path('M'+a+' -32v7M'+a+' 25v7M-32 '+a+'h7M25 '+a+'h7','detail')})+
      repeat(9,i=>circle(-8+(i%3)*8,-8+Math.floor(i/3)*8,1.8,'bit-fill')),s);
  }
  function safe(x,y,s=1) {
    return at(x,y,rect(-36,-32,72,64,6,'plane')+rect(-29,-26,58,52,4,'tile')+circle(0,0,13,'ring')+
      path('M0-16v7m12-1-6 6m9 6-7-2M3 14l-2-7m-13 1 6-5','detail')+circle(0,0,4,'core')+
      path('M-31-13h6m-6 27h6','mark'),s);
  }
  function key(x,y,s=1) {
    return at(x,y,circle(-10,0,7,'ring')+path('M-3 0h25v6h-6v-6m-6 0v6','mark'),s);
  }
  function coin(x,y,s=1) {
    return at(x,y,circle(0,0,17,'case')+circle(0,0,12,'ring')+path('M-5-5h10M-5 0h7m-7 5h10','mark'),s);
  }
  function box(x,y,s=1) {
    return at(x,y,path('M0-23l27 14v27L0 32-27 18V-9Z','plane')+
      path('M-27-9 0 5 27-9M0 5v27','detail')+path('m-13-15 26 14','filament'),s);
  }
  function figure(x,y,s=1) {
    return at(x,y,circle(0,-8,7,'ring')+path('M-14 13v-2a14 14 0 0 1 28 0v2','wire'),s);
  }
  function ghost(x,y,s=1) {
    return at(x,y,path('M-21 18V-3q0-20 21-20T21-3v21l-7-4-7 4-7-4-7 4-7-4Z','plane')+
      circle(-6,-4,2.4,'ivory')+circle(6,-4,2.4,'ivory')+path('M-3 4h6','detail'),s);
  }
  function lock(x,y,s=1) {
    return at(x,y,rect(-16,-4,32,25,3,'plane')+path('M-10-4v-6a10 10 0 0 1 20 0v6','wire')+circle(0,6,2.7,'core')+
      path('M0 8v5','mark'),s);
  }
  function search(x,y,s=1) {
    return at(x,y,circle(-4,-4,16,'case')+circle(-4,-4,11,'ring')+path('M8 8l15 15','mark'),s);
  }
  function envelope(x,y,s=1) {
    return at(x,y,rect(-27,-18,54,36,4,'plane')+path('m-25-15 25 19 25-19m-50 30 15-13m35 13-15-13','detail'),s);
  }
  function waveform(x,y,s=1) {
    return at(x,y,repeat(19,i=>{const h=[4,6,10,7,14,22,17,25,32,21,13,20,17,26,12,10,6,9,4][i];return path('M'+(i*4-36)+' '+(-h/2)+'v'+h,'mark')}),s);
  }
  function tokens(x,y,n=3) {
    return at(x,y,repeat(n,i=>rect(i*20,0,15,9,2,i===n-1?'tile':'plane')));
  }
  function wallet() {
    const input=at(94,111,rect(-37,-63,74,126,10,'plane')+rect(-30,-51,60,91,5,'tile')+
      path('M-10-57h20M-8 52H8','detail')+path('M-21-27h39m-39 9h22','detail')+barcode(-18,-4,36)+
      rect(-19,18,38,11,5,'quiet')+tick(0,23,.36));
    let tree='';
    const levels=[[[203,62],[203,92],[203,131],[203,161]],[[244,78],[244,146]],[[294,112]]];
    for(let depth=0;depth<2;depth++)levels[depth].forEach(([x,y],i)=>{
      const [a,b]=levels[depth+1][Math.floor(i/2)],d='M'+x+' '+y+'C'+(x+20)+' '+y+' '+(a-19)+' '+b+' '+a+' '+b;
      tree+=i===1||i===0?signal(d):path(d);
    });
    levels.flat().forEach(([x,y])=>tree+=diamond(x,y,4.2));
    return phase(0,input+signal('M132 110h26q12 0 19-10l15-18'))+
      phase(1,tree+signal('M299 112H354'))+phase(2,stamp(384,112,1.55))+
      caption(94,193,'PAYMENT')+caption(249,193,'HASH PATH')+caption(384,193,'VERIFIER');
  }
  function custody(motif) {
    if(motif==='recall') {
      let branches='';
      [58,95,132,169].forEach((y,i)=>{
        const d='M238 112C283 112 279 '+y+' 342 '+y;
        branches+=(i<3?signal(d):path(d,'quiet-line'))+figure(362,y,.71)+(i<3?tick(392,y,.43):path('M385 '+y+'h12','detail'));
      });
      return phase(0,sheet(101,111,1.3)+signal('M132 112h62'))+phase(1,chip(225,111,.86))+phase(2,branches);
    }
    const target=motif==='cutover'?box(356,114,1.2):safe(354,112,1.02);
    return phase(0,key(82,78,1.15)+key(82,145,1.15)+caption(84,185,'TWO KEYS'))+
      phase(1,signal('M116 78h31q17 0 31 16l15 18h20')+signal('M116 145h31q17 0 31-15l15-18h20')+lock(233,108,1.12))+
      phase(2,signal('M254 112h55')+target+caption(354,185,motif==='cutover'?'CONTROL':'VAULT'));
  }
  function layers(motif) {
    if(motif==='bridge')return phase(0,at(97,109,path('M-47-18 0-42l47 24L0 6Z','plane')+path('M-47-18v13L0 20l47-25v-13','detail'))+coin(97,89,.82))+
      phase(1,signal('M143 108q58-79 111-22t78 14')+signal('M149 121q52-70 100-19t76 15')+diamond(229,88,5))+
      phase(2,at(374,113,path('M-48 0 0-24 48 0 0 24Z','plane')+path('M-48 0v13L0 37l48-24V0','detail'))+coin(375,103,.83))+
      caption(97,181,'SOURCE')+caption(374,181,'DESTINATION');
    const decks=[[129,67],[239,113],[349,158]];
    return decks.map(([x,y],i)=>phase(i,at(x,y,path('M-56 0 0-26 56 0 0 26Z','plane')+path('M-56 0v7L0 34l56-27V0M0 26v8','wire')+
      repeat(5,k=>path('M'+(-31+k*10)+' '+(-6-k*2)+'l20 9','detail'))+diamond(0,0,5))+
      (i<2?signal('M'+(x+41)+' '+(y+13)+'q29 1 35 19l4 6'):''))).join('');
  }
  function split(motif) {
    const choice=motif==='forkroom',jury=motif==='jury';
    const yy=jury?[53,110,167]:[72,148];let sides='';
    yy.forEach((y,i)=>{
      sides+=signal('M138 111C186 111 178 '+y+' 218 '+y)+(jury?figure(242,y,.72):ghost(241,y,.77))+
        signal('M267 '+y+'C309 '+y+' 297 111 337 111');
    });
    return phase(0,(choice?ghost(102,111,1.28):jury?sheet(102,111,1.18):chip(102,111,.91)))+phase(1,sides)+
      phase(2,jury?sheet(367,110,1):choice?at(367,112,rect(-21,-25,42,50,5,'plane')+path('M-9-7q0-9 10-9 10 0 10 8 0 6-7 9-4 2-4 7','mark')+circle(0,15,2,'core')):ghost(367,111,1.25));
  }
  function vault(motif) {
    const memory=motif==='memory';
    return phase(0,(memory?at(103,113,sheet(-12,-8,.91)+sheet(0,0,.91)):envelope(101,114,1.24))+signal('M139 112h54'))+
      phase(1,safe(239,111,1.12)+lock(270,133,.54))+
      phase(2,signal('M283 112h50')+(memory?figure(363,110,1.2):envelope(366,111,1.1))+key(362,149,.52));
  }
  function settlement(motif) {
    return phase(0,coin(88,106,1.12)+path('M66 136q22 8 44 0','detail')+signal('M113 111h64'))+
      phase(1,safe(210,111,.92)+signal('M246 111h35')+sheet(298,110,.7))+
      phase(2,signal('M318 111h34')+figure(375,107,1.02)+coin(390,134,.62));
  }
  function examine(motif) {
    const audit=motif==='pentest';
    let scan='';
    for(let i=0;i<5;i++){
      const y=76+i*17;
      scan+=path('M194 '+y+'h'+[44,61,35,53,42][i],'detail')+circle(184,y,2,'bit-fill');
    }
    return phase(0,sheet(94,110,1.28,audit?'code':'hash')+signal('M126 112h35'))+
      phase(1,rect(165,63,112,97,6,'plane')+scan+search(258,140,1.23))+
      phase(2,signal('M284 112h42')+sheet(364,112,1.1)+
        (audit?lock(383,139,.62):stamp(384,138,.62)));
  }
  function network(motif) {
    const graph=motif==='synapse'||motif==='inference',image=motif==='image';
    let data='';
    if(motif==='forge')data=at(91,110,rect(-34,-27,68,54,3,'plane')+repeat(4,i=>path('M-27 '+(-16+i*11)+'h54','detail'))+
      path('M-7-21v42m18-42v42','detail'));
    else if(image)data=at(91,110,rect(-35,-20,70,40,5,'plane')+path('m-22-6 8 6-8 6m16 0h17','mark'));
    else data=graph?tokens(59,107):waveform(91,109);
    let net='';
    [[63,111,159],[82,141],[111]].forEach((heights,level,rows)=>{
      heights.forEach((y,i)=>{
        const x=172+level*49;
        if(level<2)rows[level+1].forEach((b,j)=>{
          const d='M'+x+' '+y+'L'+(x+49)+' '+b;
          net+=j===i%rows[level+1].length?signal(d):path(d,'quiet-line');
        });
        net+=diamond(x,y,4.8);
      });
    });
    const sprite=[[0,0,1,0,1,0,0],[0,1,1,1,1,1,0],[0,1,0,1,0,1,0],[0,1,1,1,1,1,0],[1,0,1,1,1,0,1],[0,0,1,0,1,0,0]];
    const output=image?at(340,84,rect(-9,-8,74,65,4,'plane')+sprite.map((r,j)=>r.map((v,i)=>v?rect(i*8,j*8,6,6,.7,'bit-fill'):'').join('')).join('')):
      motif==='forge'?box(369,110,1.12):at(365,113,rect(-31,-27,62,54,4,'plane')+repeat(4,i=>rect(-21+i*12,17-[12,19,27,34][i],6,[12,19,27,34][i],1,'bit-fill')));
    return phase(0,data+signal('M130 111h33'))+phase(1,net)+phase(2,signal('M277 111h47')+output);
  }
  function atlas(motif) {
    if(motif==='chess') {
      const board=at(165,42,repeat(64,i=>rect((i%8)*17,Math.floor(i/8)*17,17,17,0,(i+Math.floor(i/8))%2?'tile':'quiet')));
      return phase(0,board)+phase(1,signal('M208 154v-34h17v-34h34')+at(211,141,path('m-9 9h21l-3-5q4-9 0-15l-7-5-2 5-7 7 2 4 6-2-5 6Z','plane')))+
        phase(2,at(258,83,circle(0,0,7,'case')+circle(0,0,3,'core')));
    }
    if(motif==='mint')return phase(0,coin(93,111,1.35)+signal('M121 111h77'))+phase(1,chip(235,111,.88))+
      phase(2,signal('M269 111h42')+at(357,110,rect(-32,-36,64,72,4,'plane')+rect(-25,-28,50,46,2,'quiet')+
        ghost(0,-6,.63)+path('M-22 27h24','detail')));
    if(motif==='whispers')return phase(0,sheet(88,112,1.04)+signal('M117 112h42'))+phase(1,waveform(226,112,1.45))+
      phase(2,signal('M288 112h42')+sheet(358,110,1,'rows')+circle(381,136,4,'core'));
    if(motif==='roadmap')return phase(0,box(90,140,.71)+signal('M112 140h27q13 0 20-15l6-10q7-14 22-14h20'))+
      phase(1,box(235,101,.8)+signal('M259 101h29q15 0 21-15l6-12q7-13 25-13h9'))+phase(2,box(378,61,.83));
    return phase(0,rect(60,82,56,60,6,'plane')+barcode(74,101,28)+signal('M119 112h73'))+
      phase(1,chip(232,111,1.08))+phase(2,signal('M272 112h61')+sheet(362,112,1,'hash'));
  }
  function portal(motif) {
    if(motif==='explorer') return phase(0,search(80,111,1.13)+signal('M110 111h62'))+
      phase(1,at(226,110,box(-24,-9,.72)+box(2,9,.72)+box(27,-9,.72))+signal('M273 111h54'))+
      phase(2,sheet(359,110,1,'hash')+stamp(382,135,.58));
    if(motif==='passport') return phase(0,figure(84,111,1.27)+signal('M108 111h75'))+
      phase(1,at(236,111,rect(-40,-28,80,56,5,'plane')+figure(-18,-2,.63)+path('M2-10h25M2-2h20M2 6h13','detail')))+
      phase(2,signal('M281 111h48')+at(365,111,sheet(-8,-8,.9)+sheet(4,2,.9,'hash')));
    if(motif==='intent-escrow') return phase(0,sheet(91,112,1.05)+signal('M119 112h77'))+
      phase(1,safe(238,112,1))+phase(2,signal('M280 112h48')+sheet(354,111,.91,'hash')+stamp(381,132,.67));
    if(motif==='worlds') return phase(0,at(91,110,ghost(-14,0,.73)+ghost(18,8,.54))+signal('M128 112h61'))+
      phase(1,at(230,111,sheet(-9,-9,.85)+sheet(4,1,.85)))+phase(2,signal('M264 112h59')+ghost(368,111,1.12));
    if(motif==='agentkit') return phase(0,at(97,110,rect(-30,-21,60,42,3,'plane')+path('M-13 28h26M0 21v7m-17-32 8 6-8 6m14-1h14','detail'))+signal('M131 111h61'))+
      phase(1,chip(236,111,1.02))+phase(2,signal('M278 111h48')+at(367,110,rect(-30,-21,60,39,6,'plane')+path('M-18 18v9l10-9m-9-21h33m-33 9h19','detail')));
    if(motif==='gpt-oss')return phase(0,at(94,108,box(-5,-10,.73)+box(3,6,.73))+signal('M121 112h66'))+
      phase(1,at(235,111,rect(-32,-28,64,56,4,'plane')+repeat(5,i=>rect(-24+i*10,18-(8+i*7),5,8+i*7,1,'bit-fill'))))+
      phase(2,signal('M274 111h58')+sheet(363,111,1.09));
    if(motif==='arc-monad')return phase(0,chip(91,110,.85)+signal('M125 111h60'))+
      phase(1,at(228,111,circle(0,0,26,'case')+path('M-17 7a19 19 0 1 1 34 0M0 1l11-12','mark')+circle(0,0,3,'core'))) +
      phase(2,signal('M260 111h66')+sheet(360,109,.93)+tick(378,136,.7));
    if(motif==='four-chain') {
      const stations=[[80,136],[185,81],[285,142],[392,79]];
      return stations.map(([x,y],i)=>phase(Math.min(i,2),box(x,y,.72)+(i<3?signal('M'+(x+21)+' '+y+'C'+(x+60)+' '+y+' '+(stations[i+1][0]-57)+' '+stations[i+1][1]+' '+(stations[i+1][0]-22)+' '+stations[i+1][1]):''))).join('');
    }
    if(motif==='opbnb')return phase(0,box(83,111,.94)+signal('M110 111C149 111 156 82 199 82'))+
      phase(1,chip(234,82,.83))+phase(2,signal('M266 82C301 82 315 122 341 122')+box(370,123,.81)+signal('M350 147C263 187 172 176 104 145'));
    if(motif==='h00k')return phase(0,at(91,111,path('M-25-7h46m-7-7 7 7-7 7M25 8h-46l7 7m-7-7 7-7','mark'))+signal('M119 111h72'))+
      phase(1,chip(233,111,1.06))+phase(2,signal('M273 111h54')+sheet(362,111,1,'hash'));
    if(motif==='n0va')return phase(0,waveform(86,110,.95)+signal('M125 111h59'))+
      phase(1,chip(232,111,.91)+signal('M230 75q-36-37-50-9t17 41'))+
      phase(2,signal('M265 111h55')+at(359,111,rect(-32,-26,64,52,4,'plane')+path('M-23 10l10-14 13 9 11-17 13 5','mark')+path('M-23 15l10-8 13 3 11-10 13 2','detail')));
    if(motif==='experiments')return phase(0,sheet(92,111,1,'code')+signal('M120 111h74'))+
      phase(1,at(235,110,path('M-11-25h22m-16 0v17l-17 29q-2 6 4 6h36q6 0 4-6L5-8v-17','plane')+path('M-14 12q8-6 17-1t13 1','detail')+circle(-7,18,2,'core')))+
      phase(2,signal('M266 111h68')+sheet(361,112,1,'hash'));
    return phase(0,at(91,109,sheet(-10,-8,.78)+sheet(4,1,.78))+signal('M125 111h63'))+
      phase(1,chip(233,111,.97))+phase(2,signal('M270 111h52')+at(365,109,tokens(-25,-5,3)+path('M-23 19h49','detail')));
  }
  const renderers = {
    wallet,guard:custody,cutover:custody,recall:custody,gl3:layers,bridge:layers,forkroom:split,jury:split,
    agentkit:portal,spawn:split,memory:vault,'dead-drop':vault,bounties:settlement,watcher:examine,pentest:examine,soul:examine,
    synapse:network,forge:network,image:network,inference:network,chess:atlas,mint:atlas,whispers:atlas,roadmap:atlas,
    explorer:portal,passport:portal,'intent-escrow':portal,worlds:portal,'gpt-oss':portal,'arc-monad':portal,'four-chain':portal,
    opbnb:portal,h00k:portal,n0va:portal,experiments:portal,live:portal
  };
  const aliases = [
    [/wallet/,'wallet'],[/cutover/,'cutover'],[/guard/,'guard'],[/recall/,'recall'],[/bridge/,'bridge'],[/\bgl3\b|layer.3|\bl3\b/,'gl3'],
    [/forkroom|blind.test/,'forkroom'],[/spawn/,'spawn'],[/agent.?kit/,'agentkit'],[/jur(y|or)/,'jury'],[/dead.drop/,'dead-drop'],
    [/memor/,'memory'],[/bount|escrow/,'bounties'],[/watcher/,'watcher'],[/pentest|pen.test/,'pentest'],[/s[0o]ul/,'soul'],
    [/synapse/,'synapse'],[/forge/,'forge'],[/image|sprite|pixel/,'image'],[/whisper/,'whispers'],[/mint|genesis/,'mint'],[/chess/,'chess'],
    [/roadmap/,'roadmap'],[/qwen|inferenc|observatory|intelligence/,'inference']
  ];
  function motifOf(product) {
    const id=[product.id,product.name].join(' ').toLowerCase().replaceAll('_','-');
    if(Object.hasOwn(renderers,product.id))return product.id;
    const match=aliases.find(([pattern])=>pattern.test(id));
    return match?.[1] || (Object.hasOwn(renderers,product.motif)?product.motif:'protocol');
  }
  const cache=new WeakMap();
  function mount(svg,product,step=0) {
    if(!svg || !product)return;
    const motif=motifOf(product);
    if(cache.get(svg)!==motif) {
      const scene=(renderers[motif] || atlas)(motif);
      svg.classList.add('gd-diagram');
      svg.setAttribute('viewBox','0 0 480 230');
      svg.setAttribute('preserveAspectRatio','xMidYMid meet');
      // The accompanying step controls and descriptions supply the accessible equivalent.
      svg.setAttribute('aria-hidden','true');
      svg.setAttribute('focusable','false');
      svg.innerHTML='<g class="gd-drafting">'+path('M43 54v-9h9m376 0h9v9M43 177v9h9m376 0h9v-9','registration')+
        repeat(45,i=>circle(45+i*8.85,203,i%5===0?1.15:.65,'scale-dot'))+'</g>'+scene;
      cache.set(svg,motif);
    }
    const stage=Number.parseInt(step,10);
    svg.dataset.gdStage=String(Number.isFinite(stage)?Math.min(2,Math.max(0,stage)):0);
  }
  window.GhostDiagram=Object.freeze({mount});
})();
