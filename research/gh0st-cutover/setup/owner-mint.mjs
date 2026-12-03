import {keccak256} from 'ethers';
import release from './owner-mint-pins.json' with {type:'json'};

// Solidity appends a CBOR metadata map. Only its 32-byte IPFS digest may
// differ. Retain every opcode, the delimiter, compiler version and length.
export function normalizedOwnerMint(runtime) {
  if (typeof runtime !== 'string' || !/^0x(?:[0-9a-f]{2})+$/i.test(runtime)) return null;
  const code = runtime.toLowerCase();
  const tail = /(fea2646970667358221220)[0-9a-f]{64}(64736f6c6343[0-9a-f]{6}0033)$/;
  if (!tail.test(code)) return null;
  return code.replace(tail, (_,prefix,suffix) => prefix+'0'.repeat(64)+suffix);
}

export function reviewedOwnerMint(runtime) {
  const code = normalizedOwnerMint(runtime);
  return code !== null && Object.hasOwn(release.hashes,keccak256(code));
}

export const ownerMintDescription = 'Reviewed OpenZeppelin ERC-20 with one owner-only mint function. Handing over ownership permanently makes the project’s two-key controller the only minter.';
