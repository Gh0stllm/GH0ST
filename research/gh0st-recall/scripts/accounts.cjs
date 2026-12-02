// Creates fresh disposable testnet keys in a local-only directory. The command prints only addresses.
const fs = require('node:fs');
const path = require('node:path');
const { Wallet } = require('ethers');

const privateDir = path.resolve(__dirname, '../private');
function accounts() {
  fs.mkdirSync(privateDir, { recursive: true, mode: 0o700 });
  const filename = path.join(privateDir, 'testnet-wallets.json');
  if (!fs.existsSync(filename)) {
    const generated = Array.from({ length: 5 }, () => Wallet.createRandom().privateKey);
    const temp = path.join(privateDir, 'new-wallets-' + process.pid);
    fs.writeFileSync(temp, JSON.stringify(generated), { mode: 0o600, flag: 'wx' });
    try { fs.linkSync(temp, filename); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    finally { fs.unlinkSync(temp); }
  }
  if ((fs.statSync(filename).mode & 0o077) !== 0) throw Error('Restrict the test wallet file to its owner.');
  const keys = JSON.parse(fs.readFileSync(filename, 'utf8'));
  if (keys.length !== 5 || new Set(keys).size !== 5) throw Error('Invalid test wallet set.');
  const [sponsor, ...workers] = keys.map(key => new Wallet(key));
  return { sponsor, workers };
}

module.exports = { accounts, privateDir };
if (require.main === module) {
  const { sponsor, workers } = accounts();
  console.log(JSON.stringify({ chainId: 46630, sponsor: sponsor.address, workers: workers.map(w => w.address) }, null, 2));
}
