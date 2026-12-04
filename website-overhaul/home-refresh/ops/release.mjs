import assert from 'node:assert/strict';
import {publishRoute} from '../../../research/site-release/overlay.mjs';

const profile = {
  slug: '/',
  root: new URL('../', import.meta.url),
  siteDirectory: 'dist/',
  label: 'Wallet-first protocol homepage',
  filenames: ['index.html', 'observatory.html', 'protocol-home.css', 'protocol-home.js'],
  validate(get) {
    const home = get('index.html').toString();
    assert.match(home, /href=["']\/wallet\//, 'The homepage must link to the wallet.');
    assert.match(home, /observatory(?:\.html)?[#"']/, 'The original observatory must be accessible.');
    assert.match(home, /protocol-home\.css/);
    assert.match(home, /protocol-home\.js/);
  },
  validateBase(files, additions) {
    const archive = additions.find(file => file.path === '/observatory.html');
    const incumbent = files['/observatory.html'] || files['/index.html'];
    assert.equal(archive.digest, incumbent, 'The archived observatory must match the production original byte for byte.');
  },
};

await publishRoute(profile, ...process.argv.slice(2));
