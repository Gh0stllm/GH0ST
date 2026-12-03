import ganache from 'ganache';
import { BrowserProvider, ContractFactory } from 'ethers';

// In-process only. No listening server, URL, fork, environment secrets or external provider.
export async function localEvm(chainId = 4663001) {
  const rpc = ganache.provider({
    chain: { chainId, hardfork: 'shanghai', allowUnlimitedContractSize: false },
    miner: { blockGasLimit: 32_000_000, timestampIncrement: 0 },
    wallet: { deterministic: true, totalAccounts: 8, defaultBalance: 100 },
    logging: { quiet: true },
  });
  await rpc.request({ method: 'evm_setTime', params: [Date.parse('2026-12-03T12:00:00Z')] });
  const provider = new BrowserProvider(rpc, undefined, { cacheTimeout: -1 });
  provider.pollingInterval = 10;
  const sponsor = await provider.getSigner(0);
  return { rpc, provider, sponsor, chainId, close: async () => { provider.destroy(); await rpc.disconnect(); } };
}

export function artifact(build, name) {
  for (const contracts of Object.values(build.contracts)) if (contracts[name]) return contracts[name];
  throw new Error(`Missing compiled artifact: ${name}`);
}

export async function deploy(build, name, signer, args = []) {
  const a = artifact(build, name);
  const contract = await new ContractFactory(a.abi, a.evm.bytecode.object, signer).deploy(...args, { gasLimit: 10_000_000 });
  const receipt = await contract.deploymentTransaction().wait();
  await contract.waitForDeployment();
  return { contract, receipt, runtimeBytes: a.evm.deployedBytecode.object.length / 2 };
}

export async function now(rpc) {
  return BigInt((await rpc.request({ method: 'eth_getBlockByNumber', params: ['latest', false] })).timestamp);
}
export async function balance(rpc, address) {
  return BigInt(await rpc.request({ method: 'eth_getBalance', params: [address, 'latest'] }));
}
export function revertData(error) {
  const candidates = [error.data, error.info?.error?.data?.result, error.info?.error?.data, error.error?.data];
  return candidates.find(x => typeof x === 'string' && x.startsWith('0x'));
}
