import { readFile } from 'node:fs/promises';
import { publishRoute } from '../../site-release/overlay.mjs';

const check = (ok, message) => { if (!ok) throw Error(message); };

async function validate(get) {
  const config = JSON.parse(get('deployment.json'));
  check(config.chainId === 4663, 'Unexpected Guard network.');
  const fields = ['factory', 'verifier', 'factoryCodeHash', 'verifierCodeHash'];
  if (fields.some(name => config[name] != null)) {
    for (const name of fields) check((name.endsWith('Hash') ? /^0x[0-9a-fA-F]{64}$/ : /^0x[0-9a-fA-F]{40}$/).test(config[name]), 'Incomplete Guard deployment.');
    const receipt = JSON.parse(await readFile(new URL('../reports/mainnet-deployment.json', import.meta.url), 'utf8'));
    check(receipt.verified === true && receipt.chainId === 4663 && fields.every(f => receipt[f] === config[f]) &&
      Number.isSafeInteger(config.deploymentBlock) && config.deploymentBlock > 0 && config.deploymentBlock === receipt.deploymentBlock,
      'The public configuration must match the checked mainnet receipt.');
  }
}

const [action, id, ...extra] = process.argv.slice(2);
check(!extra.length, 'Unexpected publication arguments.');
publishRoute({
  slug: 'guard',
  label: 'Guard',
  root: new URL('../', import.meta.url),
  filenames: ['index.html', 'deployment.json', 'guard.css', 'guard.js', 'key-worker.js', 'mark.svg', 'library-licenses.txt',
    'fonts/editorial.woff2', 'fonts/grotesk.woff2', 'fonts/mono.woff2', 'fonts/font-licenses.txt'],
  validate
}, action, id).catch(error => { console.error(error.message); process.exitCode = 1; });
