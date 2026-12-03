import { slh_dsa_sha2_128s as slh } from '@noble/post-quantum/slh-dsa.js';
import { TypedDataEncoder, getBytes, hexlify } from 'ethers';

export const mintTypes = { Mint: [
  { name: 'token', type: 'address' },
  { name: 'recipient', type: 'address' },
  { name: 'amount', type: 'uint256' },
  { name: 'nonce', type: 'uint256' },
  { name: 'expiry', type: 'uint256' },
] };

export function domain(chainId, controller) {
  return { name: 'GH0ST Cutover', version: '1', chainId, verifyingContract: controller };
}

export async function signMint({ wallet, pqSecretKey, chainId, controller, token, mint, deterministic = false }) {
  const signingDomain = domain(chainId, controller);
  const payload = { ...mint, token };
  const digest = TypedDataEncoder.hash(signingDomain, mintTypes, payload);
  const ecdsaSignature = await wallet.signTypedData(signingDomain, mintTypes, payload);
  const pqSignature = hexlify(slh.sign(getBytes(digest), pqSecretKey, deterministic ? { extraEntropy: false } : {}));
  return {digest, ecdsaSignature, pqSignature};
}
