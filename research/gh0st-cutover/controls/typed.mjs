import { id } from 'ethers';

export const MINTER_ROLE=id('MINTER_ROLE');
export const MAX_FEE_BPS=100;
export const domain=(chainId,controller)=>({name:'GH0ST Cutover Controls',version:'1',chainId,verifyingContract:controller});
const fields=items=>items.map(item=>{const [type,name]=item.split(' ');return {name,type};});
const tail=['uint256 nonce','uint256 expiry'];
export const types={
  Upgrade:fields(['address target','address implementation','bytes32 codeHash','bytes32 initHash',...tail]),
  MintRole:fields(['address target','bytes32 role','address account','bool enabled',...tail]),
  Fee:fields(['address target','uint16 feeBps','address recipient',...tail]),
  Reopen:fields(['address target','uint256 pauseEpoch',...tail])
};
