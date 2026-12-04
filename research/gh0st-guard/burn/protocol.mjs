import {AbiCoder, Interface, id, keccak256} from 'ethers';
export const OWNER='0x8D6B11CFdF079e27C17e05Cb7Ea81235887691c6';
export const TOKEN='0x2eb2849cDE7957b86d0dFD4B59e450a9F9D15559';
export const VERIFIER='0x891B273174f1F29653841Ff209111227cc3b7d72';
export const TOKEN_HASH='0x7c38fa1b069b5e677034bab6219dd2f519f219f7637910131d9a0f58a05ae164';
export const VERIFIER_HASH='0x9ed2ceb8a9955d15daa587e02902db5ad391916861ff3d4da59b72feaa796700';
export const asset=new Interface(['function balanceOf(address) view returns(uint256)','function allowance(address,address) view returns(uint256)','function approve(address,uint256) returns(bool)','event Transfer(address indexed from,address indexed to,uint256 value)']);
export const checker=new Interface(['function verify(bytes32,bytes,bytes32) view returns(bool)']);
export function digest(p,key){
 return keccak256(AbiCoder.defaultAbiCoder().encode(['bytes32','uint256','address','address','address','address','uint256','uint256','bytes32'],[id('GH0ST exact supply burn v1'),4663,p.helper,OWNER,TOKEN,VERIFIER,p.amount,p.expiry,key]));
}
