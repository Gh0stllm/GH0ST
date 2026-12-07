// Refract only pixels behind the controls. Labels and signing details stay sharp.
const ns="http://www.w3.org/2000/svg";
function svg(tag,attrs){
  const node=document.createElementNS(ns,tag);
  for(const [name,value] of Object.entries(attrs))node.setAttribute(name,value);
  return node;
}
const surface=svg("svg",{width:"0",height:"0","aria-hidden":"true",class:"optical-definitions"});
const definitions=svg("defs",{});
for(const [name,scale] of [["pill",13],["panel",16]]){
  const filter=svg("filter",{id:"lens-"+name,x:"0%",y:"0%",width:"100%",height:"100%","color-interpolation-filters":"sRGB"});
  filter.append(svg("feImage",{href:chrome.runtime.getURL("lens-"+name+".webp"),x:"0%",y:"0%",width:"100%",height:"100%",preserveAspectRatio:"none",result:"normal"}));
  filter.append(svg("feDisplacementMap",{in:"SourceGraphic",in2:"normal",scale,xChannelSelector:"R",yChannelSelector:"G"}));
  definitions.append(filter);
}
surface.append(definitions);document.body.append(surface);
const reduced=matchMedia("(prefers-reduced-motion: reduce)");
let last;
function clear(){
  if(last){last.style.removeProperty("--light-x");last.style.removeProperty("--light-y");last=null;}
}
function point(e){
  if(reduced.matches)return;
  const target=e.target.closest?.("button, .file-button, .desk-card");
  if(!target||target.disabled){clear();return;}
  if(last!==target){clear();last=target;}
  const box=target.getBoundingClientRect();
  target.style.setProperty("--light-x",Math.round(100*(e.clientX-box.left)/Math.max(1,box.width))+"%");
  target.style.setProperty("--light-y",Math.round(100*(e.clientY-box.top)/Math.max(1,box.height))+"%");
}
document.addEventListener("pointermove",point,{passive:true});
document.addEventListener("pointerdown",point,{passive:true});
document.addEventListener("pointerout",e=>{if(!e.relatedTarget)clear();});
document.addEventListener("pointercancel",clear);
window.addEventListener("blur",clear);reduced.addEventListener("change",clear);
