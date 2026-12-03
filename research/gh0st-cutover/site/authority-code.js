// Match the bytecode actually returned by a pinned eth_getCode. A proxy's
// implementation must be reported separately from the proxy's own authority.
export const CUTOVER_CONTROLLER_TOKEN = '0xbE1952466e8778A84804531D0D3e944F3A69CC71';
const cutoverController = '0x15261FCEB1ac565d0b4782f010eafa22e1507a59';
const cutoverSource = 'https://github.com/Gh0stllm/GH0ST/blob/1f4010f49b4d260a20d6b28048b91f9261acd054/research/gh0st-cutover/';
const cutoverEvidence = cutoverSource + 'reports/mainnet-bytecode-verification.json';
const ponsReference = '0x7163aE1B5AeA2f09EBc609C52b4dcAc0a7a4bC2d';
const ponsEvidence = 'https://sourcify.dev/server/v2/contract/4663/' + ponsReference + '?fields=all';

const exact = new Map([
  ['78a90bfc2da8505f7d3205dc32cd3dc9c2a8ae0a4f977da9ffcd8b75e304d812', {
    kind: 'cutover-token', name: 'CutoverDemoToken', referenceAddress: CUTOVER_CONTROLLER_TOKEN,
    sourceUrl: cutoverSource + 'contracts/CutoverDemoToken.sol', evidenceUrl: cutoverEvidence,
    description: 'The complete runtime matches the reviewed Cutover token. Its current minter alone may mint or hand over the role.'
  }],
  ['a8340f13e328f8e6eea23a7eb7fd82f8e97cceb6f011e3a4e8c5f1699df27beb', {
    kind: 'cutover-controller', name: 'CutoverMintController', referenceAddress: cutoverController,
    sourceUrl: cutoverSource + 'contracts/CutoverMintController.sol', evidenceUrl: cutoverEvidence,
    description: 'The complete runtime, including the token, signer and verifier constants, matches the deployed two-key controller.'
  }]
]);

const pons = {
  kind: 'fixed-supply-token', name: 'PonsV2LauncherToken', referenceAddress: ponsReference,
  sourceUrl: ponsEvidence, evidenceUrl: ponsEvidence,
  description: 'The runtime matches the verified launcher implementation after accounting for its three immutable addresses. Its constructor issues the supply. Holders may burn tokens.'
};
const unclassified = { name: null, referenceAddress: null, sourceUrl: null, evidenceUrl: null, description: null, match: null };
const ponsTemplateSha256 = '4863376dd612d9d23f5e8c25eb84aecfe5a317764ba543497f6d14c9a70e64ea';
const hex = bytes => Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
const sha256 = async bytes => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));

function normalizedLauncher(bytes) {
  if (bytes.length !== 3248) return null;
  // These exact four PUSH32 operands are the entire immutableReferences table
  // for the verified build. The deployer address appears in two getter paths.
  const normalized = bytes.slice();
  for (const offset of [379, 529, 1094, 1357]) {
    const word = bytes.subarray(offset, offset + 32);
    if (bytes[offset - 1] !== 0x7f || word.subarray(0, 12).some(x => x !== 0)) return null;
    if (!word.subarray(12).some(x => x !== 0)) return null;
    normalized.fill(0, offset, offset + 32);
  }
  if (!bytes.subarray(379, 411).every((value, i) => bytes[529 + i] === value)) return null;
  return normalized;
}

export async function classifyRuntime(code) {
  if (typeof code !== 'string' || !/^0x(?:[a-f0-9]{2})*$/i.test(code)) {
    throw new TypeError('Expected a complete hex-encoded contract runtime.');
  }
  const bytes = new Uint8Array((code.length - 2) / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(code.slice(2 + 2 * i, 4 + 2 * i), 16);
  const digest = await sha256(bytes);
  const runtimeSha256 = '0x' + digest;
  if (bytes.length === 0) return { ...unclassified, kind: 'empty', runtimeSha256 };
  const known = exact.get(digest);
  if (known) return { ...known, match: 'exact-runtime', runtimeSha256 };
  const template = normalizedLauncher(bytes);
  if (template && await sha256(template) === ponsTemplateSha256) {
    return { ...pons, match: 'verified-template', runtimeSha256 };
  }
  return { ...unclassified, kind: 'unknown', runtimeSha256 };
}
