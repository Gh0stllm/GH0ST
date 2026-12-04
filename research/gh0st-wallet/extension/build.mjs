import {cp,mkdir,readFile,readdir,rm,writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import path from "node:path";
import {build} from "esbuild";

const root=fileURLToPath(new URL("./",import.meta.url));
const out=path.join(root,"unpacked");
await mkdir(out,{recursive:true});
// Remove obsolete outputs when rebuilding an older unpacked directory.
const previousBundles=(await readdir(out)).filter(name=>/^shared-[A-Z0-9]{8}\.js$/.test(name));
for(const old of ["wallet-320.png","lens-panel.png","lens-pill.png","shared.js",...previousBundles]) {
  await rm(path.join(out,old),{force:true});
}
for(const name of await readdir(path.join(root,"public"))) {
  await cp(path.join(root,"public",name),path.join(out,name));
}
await build({
  entryPoints:["wallet","swap","home"].map(name=>path.join(root,"src",name+".js")),bundle:true,format:"esm",platform:"browser",
  splitting:true,chunkNames:"shared-[hash]",minify:true,target:"chrome120",outdir:out,legalComments:"eof",
  nodePaths:[path.join(root,"node_modules")]
});
const fonts=path.join(root,"../android/app/src/main/assets/fonts");
await cp(path.join(fonts,"space-grotesk.ttf"),path.join(out,"space-grotesk.ttf"));
const qrSource=await readFile(path.join(root,"node_modules/qrcode-generator/qrcode.js"),"utf8");
const licenses=["Space Grotesk\n"+await readFile(path.join(fonts,"Space-Grotesk-license.txt"),"utf8"),qrSource.split("var qrcode")[0]];
for(const name of ["ethers","@noble/post-quantum","@noble/hashes","@noble/curves","@noble/ciphers","@adraffy/ens-normalize"]) {
  const dir=path.join(root,"node_modules",name);
  const filename=(await readdir(dir)).find(item=>/^license(\.|$)/i.test(item));
  if (!filename) throw Error("Missing license: "+name);
  licenses.push(name+"\n"+await readFile(path.join(dir,filename),"utf8"));
}
await writeFile(path.join(out,"licenses.txt"),licenses.join("\n\n"));
console.log("Built load-unpacked Chrome extension in extension/unpacked.");
