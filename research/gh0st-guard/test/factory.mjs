import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Contract, getCreateAddress, keccak256, ZeroHash } from 'ethers';
import { compile, root } from '../scripts/compile.mjs';
import { artifact, deploy, localEvm } from './local.mjs';

const build = compile();
const env = await localEvm(4663);
try {
  const { contract: factory, receipt: deployment } = await deploy(build, 'GhostGuardFactory', env.sponsor);
  const factoryAddress = await factory.getAddress();
  const verifier = await factory.verifier();
  assert.equal(verifier, getCreateAddress({ from: factoryAddress, nonce: 1 }));
  assert.equal(keccak256(await env.provider.getCode(verifier)),
    keccak256('0x' + artifact(build, 'SlhDsaSha2128s').evm.deployedBytecode.object));
  const creator = await env.provider.getSigner(1);
  const recipient = await (await env.provider.getSigner(2)).getAddress();
  const publicKey = '0x' + '42'.repeat(32);
  const connected = factory.connect(creator);
  const args = [publicKey, [recipient], 100n, 200n];
  const vault = await connected.createVault.staticCall(...args);
  assert.equal(vault, getCreateAddress({ from: factoryAddress, nonce: 2 }));
  assert.equal(await factory.isVault(vault), false);
  const creation = await (await connected.createVault(...args)).wait();
  const event = creation.logs.map(log => factory.interface.parseLog(log)).find(log => log?.name === 'VaultCreated');
  assert.equal(event.args.owner, await creator.getAddress());
  assert.equal(event.args.vault, vault);
  assert.equal(event.args.pqPublicKey, publicKey);
  const guard = new Contract(vault, artifact(build, 'GhostGuard').abi, env.provider);
  assert.equal(await guard.ownerECDSA(), await creator.getAddress());
  assert.equal(await guard.pqPublicKey(), publicKey);
  assert.equal(await guard.verifier(), verifier);
  assert.equal(await guard.verifierCodeHash(), keccak256(await env.provider.getCode(verifier)));
  assert.equal(await guard.perTransactionCap(), 100n);
  assert.equal(await guard.dailyCap(), 200n);
  assert.equal(await guard.allowedRecipient(recipient), true);
  assert.equal(await factory.isVault(vault), true);
  assert.equal(await factory.isVault(recipient), false);
  const second = await factory.createVault.staticCall(...args);
  await (await factory.createVault(...args)).wait();
  assert.notEqual(vault, second);
  const other = new Contract(second, guard.interface, env.provider);
  assert.equal(await other.ownerECDSA(), await env.sponsor.getAddress());
  assert.equal(await other.verifier(), verifier);
  await assert.rejects(connected.createVault.staticCall(ZeroHash, [recipient], 100n, 200n));
  await assert.rejects(connected.createVault.staticCall(publicKey, [recipient, recipient], 100n, 200n));
  fs.mkdirSync(path.join(root, 'reports'), {recursive: true});
  fs.writeFileSync(path.join(root, 'reports/factory-local.json'), JSON.stringify({
    scope: 'Isolated local Shanghai EVM, 2 user-created vaults; no public transactions',
    cases: ['factory deploys exact direct verifier', 'caller is vault owner', 'event matches deployed vault and public key',
      'fixed policy enforced at creation', 'provenance distinguishes other addresses', 'vaults are independent and share verifier',
      'invalid key and duplicate recipients rejected'],
    deploymentGas: deployment.gasUsed.toString(), oneRecipientCreationGas: creation.gasUsed.toString()
  }, null, 2) + '\n');
  console.log('Factory creation, verifier identity, independent ownership, membership and invalid configuration passed.');
} finally {
  await env.close();
}
