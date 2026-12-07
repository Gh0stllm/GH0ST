// Read mined receipts, rebuild the public evidence, and publish that single file.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

try {
  if (process.argv.length !== 2) throw Error('Usage: node ops/finish-mainnet.mjs');
  const verify = fileURLToPath(new URL('../scripts/publish-proof.cjs', import.meta.url));
  execFileSync(process.execPath, [verify], { stdio: 'inherit' });
  const { publishVerifiedProof } = await import('./publish.mjs');
  await publishVerifiedProof();
} catch (error) {
  if (!error.status) console.error(error.message);
  process.exitCode = error.status || 1;
}
