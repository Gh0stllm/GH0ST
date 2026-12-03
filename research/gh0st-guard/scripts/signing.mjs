import { slh_dsa_sha2_128s } from '@noble/post-quantum/slh-dsa.js';
import { TypedDataEncoder, getBytes, hexlify } from 'ethers';

export const paymentTypes = {
  Payment: [
    { name: 'recipient', type: 'address' },
    { name: 'amount', type: 'uint256' },
    { name: 'nonce', type: 'uint256' },
    { name: 'expiry', type: 'uint256' },
  ],
};
export function domain(chainId, verifyingContract) {
  return { name: 'GH0ST Guard', version: '1', chainId, verifyingContract };
}

// Offline helper only: it has no RPC, wallet discovery, transaction submission or key storage.
// Production key custody is outside this research prototype.
export async function signPayment({ wallet, pqSecretKey, chainId, vault, payment, deterministic = false }) {
  const typedDomain = domain(chainId, vault);
  const digest = TypedDataEncoder.hash(typedDomain, paymentTypes, payment);
  const ecdsaSignature = await wallet.signTypedData(typedDomain, paymentTypes, payment);
  const pqSignature = hexlify(slh_dsa_sha2_128s.sign(getBytes(digest), pqSecretKey,
    deterministic ? { extraEntropy: false } : {}));
  return { digest, ecdsaSignature, pqSignature };
}

export function verifyPQ({ digest, pqSignature, pqPublicKey }) {
  return slh_dsa_sha2_128s.verify(getBytes(pqSignature), getBytes(digest), getBytes(pqPublicKey));
}
