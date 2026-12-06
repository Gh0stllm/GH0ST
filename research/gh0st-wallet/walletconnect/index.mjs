import {createEngine} from './engine.mjs';
let engine,starting,selectedChain;
const notify=event=>window.GhostWalletConnect.event(JSON.stringify(event));
window.WalletConnectCommand=async command=>{
  try{
    if(command.op==='init'){
      const network=command.chain??'eip155:4663';
      if(starting && selectedChain!==network)throw Error('Reload before changing networks.');
      selectedChain=network;
      if(!starting)starting=createEngine(command.projectId,notify,{chain:network}).then(value=>engine=value).catch(e=>{starting=null;throw e;});
      await starting;
      await engine.command({op:'sync',account:command.account||''});return;
    }
    if(!engine)throw Error('Relay is starting. Try again when connected.');
    await engine.command(command);
  }catch(error){
    const messages=['Invalid WalletConnect link.','Use a fresh WalletConnect v2 pairing link.','Pairing link expired.','Proposal expired.','Wallet account changed.','Request expired.','The dapp requires another network.','The dapp requires an unsupported signing method.'];
    notify({kind:'error',message:messages.includes(error.message)?error.message:
      command.op==='init'?'Could not start WalletConnect. Check your project ID and relay access.':
      command.op==='pair'?'Pairing failed. Check the network and request a fresh link.':'Session action failed. Refresh and check the dapp.'});
  }
};
setInterval(()=>{if(engine)engine.snapshot();},8000);
notify({kind:'ready'});
