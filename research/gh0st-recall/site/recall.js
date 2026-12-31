'use strict';

const EXPLORER = 'https://robinhoodchain.blockscout.com';
// Public wallet addresses from this run's mainnet configuration, in receipt order.
const WALLETS = [
  '0x1cEF834Fef2E6e274486E2068f43324Ba1EBa7D3', '0x3e45c0dfeD6261b24eFbc4E0d25A0FDEa86ace04',
  '0xB6b182BC5166702123004C358202D44cAae33f42', '0x5F914479c405D9f416C447AE6EC865151FA5a7E3',
];
const CONTRACT = '0xe5D894CC3aAcB83b29c602065cD1fE13BFE127A0';
const SPONSOR = '0x96ae17d20848370d1Acd24eCF422199A069Db6ff';
const FUNDING_WALLET = '0x8D6B11CFdF079e27C17e05Cb7Ea81235887691c6';
const RATE = 10n ** 12n;
const ADDRESS = /^0x[0-9a-f]{40}$/i;
const HASH = /^0x[0-9a-f]{64}$/i;
const DECIMAL = /^(0|[1-9][0-9]{0,77})$/;
const byId = id => document.getElementById(id);

function validateProof(proof) {
  const check = value => { if (!value) throw new Error('Unexpected proof contents'); };
  const wei = value => {
    check(typeof value === 'string' && DECIMAL.test(value));
    return BigInt(value);
  };
  const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();
  const eventMatches = (event, fields) => Array.isArray(event) && event.length === fields.length
    && fields.every((field, index) => event[index] === field);
  const receipt = (tx, status) => {
    check(tx && tx.status === status && HASH.test(tx.hash) && HASH.test(tx.blockHash)
      && Number.isSafeInteger(tx.blockNumber) && tx.blockNumber > 0 && Number.isSafeInteger(tx.transactionIndex)
      && tx.transactionIndex >= 0 && ADDRESS.test(tx.from) && Array.isArray(tx.events)
      && tx.explorer === EXPLORER + '/tx/' + tx.hash);
  };

  check(proof.chainId === 4663 && proof.evidenceClass === 'mainnet_receipts');
  check(same(proof.contract, CONTRACT)
    && proof.contractExplorer === EXPLORER + '/address/' + proof.contract);
  check(proof.source === 'https://rpc.mainnet.chain.robinhood.com' || proof.source === 'caller-supplied RPC');
  check(proof.sourceSHA256 === 'a5356eaf541a8d41d7e055fa35dbd9b6b9e6303f2103489418391bc5d52f1c9e'
    && proof.runtimeHash === '0xf6d57b27fbec7cb68a873b069ed4be5487e9c796e364e2be57ba4c0b16a410e1');
  check(wei(proof.agreedRateWei) === RATE && wei(proof.fundedWei) === 18n * RATE && wei(proof.reserveWei) === 6n * RATE);
  const { deployment, appeal, duplicate } = proof.transactions;
  receipt(deployment, 1);
  receipt(appeal, 1);
  check(deployment.blockNumber < appeal.blockNumber && !same(deployment.hash, appeal.hash)
    && !same(deployment.blockHash, appeal.blockHash));
  check(deployment.events.length === 4 && appeal.events.length === 5);
  const recipients = proof.recipients;
  check(Array.isArray(recipients) && recipients.length === 4);
  const seen = new Set([proof.contract.toLowerCase(), '0x' + '0'.repeat(40)]);
  const originalUnits = [2n, 2n, 2n, 6n];
  recipients.forEach((row, index) => {
    const wallet = row.wallet;
    check(same(wallet, WALLETS[index]) && !seen.has(wallet.toLowerCase()));
    seen.add(wallet.toLowerCase());
    const units = BigInt(index + 3);
    const original = originalUnits[index] * RATE;
    const change = units * RATE - original;
    check(row.label === 'ABCD'[index] && wei(row.units) === units && wei(row.earnedWei) === units * RATE
      && wei(row.originallyPaidWei) === original && wei(row.appealBalanceDeltaWei) === change);
    check(wei(row.afterOriginalWei) - wei(row.beforeOriginalWei) === original
      && wei(row.beforeAppealWei) === wei(row.afterOriginalWei)
      && wei(row.afterAppealWei) - wei(row.beforeAppealWei) === change);
    check(eventMatches(deployment.events[index], ['OriginalPaid', String(index), wallet, String(original)]));
    if (index < 3) {
      check(eventMatches(appeal.events[index + 1], ['RestitutionPaid', String(index), wallet, String(change)]));
    }
    if (duplicate !== null) {
      check(wei(row.beforeDuplicateWei) === wei(row.afterAppealWei) && row.beforeDuplicateWei === row.afterDuplicateWei);
    }
  });
  check(same(deployment.from, SPONSOR) && same(appeal.from, SPONSOR));
  check(eventMatches(appeal.events[0], ['AppealAccepted', '0', recipients[0].wallet]));
  check(eventMatches(appeal.events[4], ['RecallSettled', String(6n * RATE)]));
  const auth = proof.appealAuthorization;
  check(auth.domain.chainId === 4663 && auth.domain.name === 'GH0ST Recall' && auth.domain.version === '1'
    && same(auth.domain.verifyingContract, proof.contract) && auth.message.receiptIndex === 0
    && same(auth.signer, recipients[0].wallet) && same(auth.relayer, appeal.from)
    && HASH.test(auth.digest) && /^0x[0-9a-f]{130}$/i.test(auth.signature));
  const escrow = proof.escrowBalancesWei;
  check(wei(escrow[deployment.blockNumber - 1]) === 0n && wei(escrow[deployment.blockNumber]) === 6n * RATE
    && wei(escrow[appeal.blockNumber - 1]) === 6n * RATE && wei(escrow[appeal.blockNumber]) === 0n);
  const replay = proof.duplicateCheck;
  check(replay.revert === 'AlreadySettled');
  if (duplicate === null) {
    check(replay.method === 'historical eth_call only' && replay.ethCallBlock === appeal.blockNumber);
  } else {
    receipt(duplicate, 0);
    check(duplicate.blockNumber > appeal.blockNumber && same(duplicate.from, SPONSOR)
      && duplicate.events.length === 0 && !same(duplicate.hash, appeal.hash) && !same(duplicate.hash, deployment.hash)
      && !same(duplicate.blockHash, appeal.blockHash) && !same(duplicate.blockHash, deployment.blockHash)
      && replay.method === 'mined revert and historical eth_call' && replay.ethCallBlock === duplicate.blockNumber - 1
      && wei(escrow[duplicate.blockNumber - 1]) === 0n && wei(escrow[duplicate.blockNumber]) === 0n);
  }
  if (proof.funding !== undefined || proof.costs !== undefined) {
    const funding = proof.funding;
    const costs = proof.costs;
    check(funding && costs && duplicate && HASH.test(funding.hash) && HASH.test(funding.blockHash)
      && same(funding.from, FUNDING_WALLET) && same(funding.to, deployment.from)
      && same(appeal.from, deployment.from) && same(duplicate.from, deployment.from)
      && funding.explorer === EXPLORER + '/tx/' + funding.hash
      && Number.isSafeInteger(funding.blockNumber) && funding.blockNumber > 0 && funding.blockNumber <= deployment.blockNumber);
    const stages = [deployment, appeal, duplicate];
    check(stages.every(tx => !same(tx.hash, funding.hash)));
    const sponsorFees = stages.reduce((sum, tx) => sum + wei(tx.feeWei), 0n);
    check(wei(funding.valueWei) >= wei(proof.fundedWei) + sponsorFees && wei(costs.totalPayWei) === wei(proof.fundedWei)
      && wei(costs.totalGasFeeWei) === wei(funding.feeWei) + sponsorFees
      && wei(costs.totalGasUsed) === stages.reduce((sum, tx) => sum + wei(tx.gasUsed), wei(funding.gasUsed)));
  }
}

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content !== undefined) node.textContent = content;
  if (className) node.className = className;
  return node;
}

function explorerLink(kind, value, label) {
  const link = element('a', label);
  link.href = EXPLORER + '/' + kind + '/' + value;
  link.title = value;
  return link;
}

function shortHash(hash) { return hash.slice(0, 8) + '…' + hash.slice(-6); }

function eth(wei) {
  const value = BigInt(wei);
  const whole = value / 10n ** 18n;
  const fraction = (value % 10n ** 18n).toString().padStart(18, '0').replace(/0+$/, '');
  return String(whole) + (fraction ? '.' + fraction : '') + ' ETH';
}

function showProof(proof) {
  const rows = new DocumentFragment();
  const balances = new DocumentFragment();
  for (const row of proof.recipients) {
    const tr = element('tr');
    const heading = element('th');
    heading.scope = 'row';
    heading.append(explorerLink('address', row.wallet, 'Wallet ' + row.label));
    const delta = BigInt(row.appealBalanceDeltaWei) / RATE;
    tr.append(heading, element('td', BigInt(row.originallyPaidWei) / RATE),
      element('td', delta > 0n ? '+' + delta : '0', delta > 0n ? 'positive' : ''),
      element('td', BigInt(row.earnedWei) / RATE));
    rows.append(tr);
    const record = element('div', undefined, 'balance-row');
    record.append(element('strong', 'Wallet ' + row.label));
    for (const [label, value] of [['Before', row.beforeAppealWei], ['After', row.afterAppealWei]]) {
      const balance = element('span', undefined, 'balance-value');
      balance.append(element('small', label + ' '), document.createTextNode(eth(value)));
      record.append(balance);
    }
    balances.append(record);
  }
  const txList = new DocumentFragment();
  const contract = element('li');
  const address = explorerLink('address', proof.contract, shortHash(proof.contract));
  address.className = 'tx-link';
  contract.append(element('span', 'Recall contract'), address);
  txList.append(contract);
  const { deployment, appeal, duplicate } = proof.transactions;
  const transactions = [['Original payments', deployment], ['Appeal & restitution', appeal], ['Duplicate appeal', duplicate]];
  if (proof.funding) transactions.unshift(['Sponsor funding', proof.funding]);
  for (const [label, receipt] of transactions) {
    const item = element('li');
    item.append(element('span', label));
    if (receipt) {
      const right = element('span', undefined, 'tx-link');
      right.append(element('span', 'Block ' + receipt.blockNumber.toLocaleString('en-US'), 'block'),
        explorerLink('tx', receipt.hash, shortHash(receipt.hash)));
      item.append(right);
    } else {
      item.append(element('span', 'Historical call', 'placeholder'));
    }
    txList.append(item);
  }

  byId('wallet-rows').replaceChildren(rows);
  byId('balance-list').replaceChildren(balances);
  byId('tx-list').replaceChildren(txList);
  byId('replay-note').textContent = duplicate
    ? 'The identical appeal reverted with AlreadySettled. All four wallet balances stayed the same.'
    : 'A read-only replay at block ' + proof.duplicateCheck.ethCallBlock.toLocaleString('en-US') + ' reverted with AlreadySettled.';
  if (proof.costs) byId('replay-note').append(' Total network fees across all four transactions were ' + eth(proof.costs.totalGasFeeWei) + '.');
  byId('replay-note').hidden = false;
  byId('balances').hidden = false;
  byId('raw').hidden = false;
  byId('refresh').hidden = true;
  byId('state-title').textContent = 'Settlement verified';
  byId('state-note').textContent = 'Wallet A signed the appeal. Three wallets received a correction in the same transaction.';
  document.body.classList.add('verified');
}

let fetching = false;
let verified = false;
async function refresh() {
  if (fetching || verified) return;
  fetching = true;
  const button = byId('refresh');
  button.disabled = true;
  button.textContent = 'Checking…';
  try {
    const response = await fetch('./proof.json', { cache: 'no-store', credentials: 'omit' });
    if (!response.ok) throw new Error('Proof unavailable');
    const proof = await response.json();
    if (proof.status === 'pending' && proof.chainId === 4663) {
      byId('state-title').textContent = 'Awaiting receipts';
      byId('state-note').textContent = 'Wallet amounts will appear once the mainnet receipts and balance changes are verified.';
    } else {
      validateProof(proof);
      showProof(proof);
      verified = true;
    }
  } catch {
    byId('state-title').textContent = 'Proof unavailable';
    byId('state-note').textContent = 'A complete Robinhood mainnet verification record could not be loaded.';
  } finally {
    fetching = false;
    button.disabled = false;
    button.textContent = 'Refresh status';
    button.hidden = verified;
  }
}

// The artwork is a stack of four receipts built on the same dot grid as the GH0ST mark.
function drawReceiptArt() {
  const canvas = byId('receipts-art');
  const grid = 4;
  const scale = 2;
  const width = 680;
  const height = 340;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const stencil = document.createElement('canvas');
  stencil.width = width;
  stencil.height = height;
  const ink = stencil.getContext('2d', { willReadFrequently: true });
  const paper = (x, y, angle, shade, front) => {
    ink.save();
    ink.translate(x, y);
    ink.rotate(angle * Math.PI / 180);
    const w = 162, h = 216;
    ink.beginPath();
    ink.moveTo(0, 0); ink.lineTo(w - 25, 0); ink.lineTo(w, 25); ink.lineTo(w, h);
    for (let i = 9; i > 0; i--) {
      ink.lineTo((i - .5) * w / 9, h - 7); ink.lineTo((i - 1) * w / 9, h);
    }
    ink.closePath();
    ink.fillStyle = front ? '#21211b' : '#131410';
    ink.fill();
    ink.strokeStyle = shade;
    ink.lineWidth = front ? 4.5 : 3.5;
    ink.stroke();
    ink.beginPath(); ink.moveTo(w - 25, 1); ink.lineTo(w - 25, 25); ink.lineTo(w - 1, 25); ink.stroke();
    ink.fillStyle = shade;
    ink.fillRect(16, 18, 38, 5); ink.fillRect(16, 29, 23, 3);
    if (front) {
      ink.strokeStyle = shade; ink.lineWidth = 9; ink.lineCap = 'square'; ink.lineJoin = 'miter';
      ink.beginPath(); ink.moveTo(41, 78); ink.lineTo(86, 78); ink.bezierCurveTo(121, 78, 122, 128, 86, 128); ink.lineTo(62, 128); ink.stroke();
      ink.beginPath(); ink.moveTo(57, 62); ink.lineTo(40, 78); ink.lineTo(57, 95); ink.stroke();
    } else {
      for (let i = 0; i < 5; i++) ink.fillRect(18, 56 + i * 15, i % 2 ? 80 : 120, 3);
    }
    ink.fillRect(16, 153, 130, 2);
    let barX = 16;
    for (const bar of [5, 2, 4, 6, 2, 3, 7, 2, 5, 3, 2, 6, 4, 2, 5, 3]) {
      ink.fillRect(barX, 166, bar, 21); barX += bar + 3;
    }
    ink.restore();
  };
  paper(378, 24, 13, '#896e4c', false);
  paper(327, 40, 7, '#ac8b60', false);
  paper(275, 57, 1, '#d1a875', false);
  paper(203, 82, -8, '#f3d29e', true);
  const pixels = ink.getImageData(0, 0, width, height).data;
  canvas.width = width * scale;
  canvas.height = height * scale;
  ctx.scale(scale, scale);
  for (let y = grid / 2; y < height; y += grid) {
    for (let x = grid / 2; x < width; x += grid) {
      const index = (width * y + x) * 4;
      const red = pixels[index];
      const inside = pixels[index + 3] > 180;
      const field = 1 - ((x - width * .53) / (width * .49)) ** 2 - ((y - height * .51) / (height * .57)) ** 2;
      if (!inside && (field < 0 || x % 12 !== 2 || y % 12 !== 2)) continue;
      ctx.fillStyle = inside ? 'rgb(' + red + ',' + pixels[index + 1] + ',' + pixels[index + 2] + ')' : 'rgba(207,185,144,' + (field * .18) + ')';
      ctx.beginPath(); ctx.arc(x, y, inside ? (red > 65 ? 1.65 : .9) : 1, 0, Math.PI * 2); ctx.fill();
    }
  }
}

byId('refresh').addEventListener('click', refresh);
refresh();
drawReceiptArt();
