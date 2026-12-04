// Writes are routed exclusively to an ephemeral, locally impersonated Anvil fork.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),net=require('node:net');
const {spawn}=require('node:child_process');
const {chromium}=require('../../../gh0st-wallet/extension/node_modules/playwright-core');
const {Interface,getAddress,parseEther,keccak256,ZeroAddress}=require('ethers');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const wallet='0x8D6B11CFdF079e27C17e05Cb7Ea81235887691c6',token='0x2eb2849cDE7957b86d0dFD4B59e450a9F9D15559';
const abi=new Interface(['function balanceOf(address) view returns(uint256)','function totalSupply() view returns(uint256)','function allowance(address,address) view returns(uint256)','event Transfer(address indexed from,address indexed to,uint256 value)']);
(async()=>{
 const free=net.createServer();await new Promise(r=>free.listen(0,'127.0.0.1',r));const port=free.address().port;await new Promise(r=>free.close(r));
 const proc=spawn(path.join(os.homedir(),'.foundry/bin/anvil'),['--fork-url','https://rpc.mainnet.chain.robinhood.com','--chain-id','4663','--host','127.0.0.1','--port',String(port),'--silent'],{stdio:['ignore','ignore','pipe']});proc.stderr.on('data',d=>process.stderr.write(String(d).slice(0,400)));
 let browser,server;
 const rpc=async(method,params=[])=>{const r=await fetch('http://127.0.0.1:'+port,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});const v=await r.json();if(v.error)throw Error(v.error.message);return v.result};
 const read=async(name,args=[])=>abi.decodeFunctionResult(name,await rpc('eth_call',[{to:token,data:abi.encodeFunctionData(name,args)},'latest']))[0];
 try{
 for(let n=0;;n++){try{await rpc('anvil_nodeInfo');break}catch(e){if(n>=90)throw e;await delay(500)}}
 assert.equal(await rpc('eth_chainId'),'0x1237');await rpc('anvil_impersonateAccount',[wallet]);await rpc('anvil_setBalance',[wallet,'0x56bc75e2d63100000']);
 const block=await rpc('eth_blockNumber'),supply=await read('totalSupply'),balance=await read('balanceOf',[wallet]);
 const site=path.resolve(__dirname,'../site'),assetRoot=path.resolve(__dirname,'../../../gh0st-wallet/site/wallet/assets');
 server=http.createServer((req,res)=>{const url=new URL(req.url,'http://localhost');let file;
 if(url.pathname.startsWith('/burn/'))file=path.join(site,path.basename(url.pathname)==='burn'?'index.html':path.basename(url.pathname));
 else if(url.pathname.startsWith('/wallet/assets/'))file=path.join(assetRoot,path.basename(url.pathname));else{res.writeHead(404).end();return}
 if(!fs.existsSync(file)){res.writeHead(404).end();return}res.setHeader('content-type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.woff2':'font/woff2','.svg':'image/svg+xml'})[path.extname(file)]||'text/plain');fs.createReadStream(file).pipe(res)});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 browser=await chromium.launch({executablePath:path.join(os.homedir(),'Library/Caches/ms-playwright/chromium-1248/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'),headless:true});
 const p=await browser.newPage({viewport:{width:390,height:844}});const txs=[],errors=[];p.on('pageerror',e=>errors.push(e.message));let selected=ZeroAddress;
 await p.exposeFunction('forkRpc',async({method,params})=>{
 if(method==='eth_accounts'||method==='eth_requestAccounts')return [selected];
 if(!['eth_chainId','eth_getCode','eth_getBlockByNumber','eth_getTransactionCount','eth_getTransactionReceipt','eth_getTransactionByHash','eth_call','eth_estimateGas','eth_gasPrice','eth_sendTransaction'].includes(method))throw Error('Unexpected method '+method);
 if(method==='eth_sendTransaction')assert.equal(getAddress(params[0].from),wallet);
 const result=await rpc(method,params);if(method==='eth_sendTransaction')txs.push(result);return result;
 });await p.addInitScript(()=>{window.ethereum={request:q=>window.forkRpc(q),on:()=>{}}});
 await p.goto(process.env.GH0ST_BURN_TEST_PAGE||'http://127.0.0.1:'+server.address().port+'/burn/');
 await p.locator('#connect').click();await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('Select the displayed dev address'));assert(await p.locator('#prepare').isDisabled());
 selected=wallet;await p.locator('#connect').click();await p.waitForFunction(()=>document.querySelector('#balance').textContent.includes('Available:'));
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await p.locator('#amount').fill('0');await p.locator('#prepare').click();await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('within the dev wallet balance'));
 await p.locator('#amount').fill('1');await p.locator('#prepare').click();
 async function step(s){try{await p.waitForFunction(n=>document.querySelector('#step').textContent.startsWith(n+' of 3')&&!document.querySelector('#action').disabled,s,{timeout:100000})}catch(e){console.log(await p.locator('#status').textContent());throw e}}
 await step(1);assert.equal(txs.length,0);await p.locator('#action').click();await step(2);
 await p.reload();await p.locator('#connect').click();await step(2);await p.locator('#action').click();await step(3);
 await p.locator('#cancel-allowance').click();await p.waitForFunction(()=>document.querySelector('#action').textContent.includes('allowance removal')&&!document.querySelector('#action').disabled);await p.locator('#refresh').click();await step(3);
 const plan=await p.evaluate(()=>JSON.parse(localStorage.getItem('gh0st.dev-burn.review.v1')));
 const tool=new Interface(JSON.parse(fs.readFileSync(path.resolve(__dirname,'../artifact.json'))).abi);
 const rejected=async tx=>assert.rejects(()=>rpc('eth_call',[tx,'latest']));
 const burn=signature=>tool.encodeFunctionData('burn',[signature]);
 await rejected({from:ZeroAddress,to:plan.helper,data:burn(plan.signature)});
 const changed=plan.signature.slice(0,-2)+(plan.signature.endsWith('00')?'01':'00');await rejected({from:wallet,to:plan.helper,data:burn(changed)});
 const snap=await rpc('evm_snapshot');await rpc('evm_increaseTime',[8000]);await rpc('evm_mine');await rejected({from:wallet,to:plan.helper,data:burn(plan.signature)});await rpc('evm_revert',[snap]);
 await p.locator('#action').click();await p.waitForFunction(()=>document.querySelector('#step').textContent.includes('Burn executed on chain'),null,{timeout:90000});
 assert.equal(txs.length,3);assert.equal(await read('balanceOf',[wallet]),balance-parseEther('1'));assert.equal(await read('totalSupply'),supply-parseEther('1'));assert.equal(await read('allowance',[wallet,plan.helper]),0n);
 await rejected({from:wallet,to:plan.helper,data:burn(plan.signature)});
 const receipts=await Promise.all(txs.map(h=>rpc('eth_getTransactionReceipt',[h])));assert(receipts.every(r=>r.status==='0x1'));
 assert(receipts[2].logs.some(l=>l.address.toLowerCase()===token.toLowerCase()&&l.topics[0]===abi.getEvent('Transfer').topicHash&&BigInt(l.topics[2])===0n&&BigInt(l.data)===parseEther('1')));
 assert.deepEqual(errors,[]);console.log(JSON.stringify({forkBlock:Number(BigInt(block)),sampleGH0ST:'1',gas:receipts.map(r=>Number(BigInt(r.gasUsed))),balanceAndSupplyDeltas:'1 GH0ST',remainingAllowance:0,rejected:['wrong wallet','zero amount','wrong caller','altered signature','expired','replay'],resume:'passed'}));
 }finally{await browser?.close();server?.close();proc.kill()}
})().catch(e=>{console.error(e);process.exitCode=1});
