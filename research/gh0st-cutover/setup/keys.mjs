// Public enrollment proofs. The typed domain is deliberately distinct from every on-chain action.
import { ZeroAddress, ZeroHash, TypedDataEncoder, getAddress, getBytes, isHexString, hexlify, verifyTypedData } from 'ethers';
import { slh_dsa_sha2_128s as slh } from '@noble/post-quantum/slh-dsa.js';

export const chainId = 4663;
const fields = [{name:'projectToken',type:'address'}, {name:'walletSigner',type:'address'},
  {name:'postQuantumKey',type:'bytes32'}, {name:'challenge',type:'bytes32'}];
const walletTypes = {RegisterProjectKeys:fields};
const pqTypes = {ProveBackupRestored:fields};
const domain = {name:'GH0ST Cutover Key Setup',version:'1',chainId};

export function requireValue(ok,message) { if(!ok) throw Error(message); }
export function nonzeroAddress(value) {
  const address=getAddress(value);
  requireValue(address!==ZeroAddress,'Enter a nonzero token or signer address.');
  return address;
}
export function setupRequest(token,ownerECDSA,challenge=hexlify(crypto.getRandomValues(new Uint8Array(32)))) {
  requireValue(isHexString(challenge,32) && challenge.toLowerCase()!==ZeroHash,'Invalid enrollment challenge.');
  return {format:'cutover/key-request-v1',chainId,token:nonzeroAddress(token),ownerECDSA:nonzeroAddress(ownerECDSA),challenge:challenge.toLowerCase()};
}
export function readRequest(obj) {
  requireValue(obj?.format==='cutover/key-request-v1' && obj.chainId===chainId,'Choose a Cutover key request for Robinhood mainnet.');
  return setupRequest(obj.token,obj.ownerECDSA,obj.challenge);
}
function message(request,pqPublicKey) {
  const r=readRequest(request);
  requireValue(isHexString(pqPublicKey,32) && pqPublicKey.toLowerCase()!==ZeroHash,'Invalid post-quantum public key.');
  return {projectToken:r.token,walletSigner:r.ownerECDSA,postQuantumKey:pqPublicKey.toLowerCase(),challenge:r.challenge};
}
export const possessionDigest=(request,pqPublicKey)=>TypedDataEncoder.hash(domain,pqTypes,message(request,pqPublicKey));
export const enrollmentData=(request,pqPublicKey)=>TypedDataEncoder.getPayload(domain,walletTypes,message(request,pqPublicKey));
export function verifyPublicResponse(request,response) {
  const r=readRequest(request);
  requireValue(response?.format==='cutover/key-response-v1' && response.chainId===chainId &&
    r.token===getAddress(response.token) && r.ownerECDSA===getAddress(response.ownerECDSA) && r.challenge===response.challenge,
    'This public proof belongs to another token, wallet or setup session.');
  const pk=response.pqPublicKey,proof=response.pqProof;
  const digest=possessionDigest(r,pk);
  requireValue(isHexString(proof,7856) && slh.verify(getBytes(proof),getBytes(digest),getBytes(pk)),'The public key proof failed verification.');
  return {pqPublicKey:pk.toLowerCase(),pqProof:proof};
}
export function verifySetupKeys(state,expectedToken) {
  requireValue(state && getAddress(state.token)===getAddress(expectedToken),'The key setup belongs to a different token.');
  const r=setupRequest(state.token,state.ownerECDSA,state.challenge);
  verifyPublicResponse(r,{...state,format:'cutover/key-response-v1',chainId});
  requireValue(isHexString(state.walletSignature,65) &&
    verifyTypedData(domain,walletTypes,message(r,state.pqPublicKey),state.walletSignature)===r.ownerECDSA,
    'Wallet proof does not match the signer, token and post-quantum key.');
  return true;
}
