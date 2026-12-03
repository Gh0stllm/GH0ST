// Lazy checker bundle. Only verified owner-only mints and the exact sole-minter token reach this reader.
import {keccak256} from 'ethers';
import {controllerFields} from './controller-binding.mjs';
import pin from './mint-controller-pin.json' with {type:'json'};
export {reviewedOwnerMint} from './owner-mint.mjs';
const verifier='0x891b273174f1f29653841ff209111227cc3b7d72';
const expectedHash='0x9ed2ceb8a9955d15daa587e02902db5ad391916861ff3d4da59b72feaa796700';
export function mintVerifier(){return verifier;}
export function verifiedMintEnrollment(token,authorityCode,verifierCode){
  const keys=controllerFields(authorityCode,pin);
  if(!keys||keys.token.toLowerCase()!==token.toLowerCase()||keys.verifier.toLowerCase()!==verifier||
    !/^0x(?:[a-f\d]{2})+$/i.test(verifierCode)||keccak256(verifierCode)!==expectedHash)return null;
  return keys;
}
