const form = document.querySelector('#checker-form');
const input = document.querySelector('#checker-address');
const submit = document.querySelector('#checker-submit');
const message = document.querySelector('#checker-message');
const results = document.querySelector('#checker-results');
const addressPattern = /^0x[0-9a-f]{40}$/i;
const explorer = 'https://robin.etherscan.io';
const evidenceOrigins = new Set([
  explorer, 'https://robinhoodchain.blockscout.com', 'https://sourcify.dev',
  'https://repo.sourcify.dev', 'https://eips.ethereum.org'
]);
let active;

function element(tag, text, className) {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  if (className) item.className = className;
  return item;
}

function link(text, url) {
  const item = element('a', text);
  item.href = url;
  item.rel = 'noopener noreferrer';
  return item;
}

function evidenceURL(raw) {
  try {
    const url = new URL(raw);
    if (url.username || url.password) return null;
    if (evidenceOrigins.has(url.origin)) return url.href;
    if (url.origin === 'https://github.com' && /^\/Gh0stllm\/GH0ST\//i.test(url.pathname)) return url.href;
  } catch { /* Unusable evidence links are omitted. */ }
  return null;
}

function permissionCard(detail) {
  const card = element('article', undefined, 'checker-card');
  card.append(element('h3', detail.title), element('p', detail.status, 'checker-status'), element('p', detail.description));
  const addresses = element('dl', undefined, 'checker-addresses');
  for (const item of detail.addresses || []) {
    if (!addressPattern.test(item.address)) continue;
    const entry = element('dd');
    entry.append(link(item.address, explorer + '/address/' + item.address));
    addresses.append(element('dt', item.label), entry);
  }
  if (addresses.childElementCount) card.append(addresses);
  const sources = element('div', undefined, 'checker-sources');
  for (const item of detail.sources || []) {
    const url = evidenceURL(item.url);
    if (url) sources.append(link(item.label, url));
  }
  if (sources.childElementCount) card.append(sources);
  return card;
}

function display(report, requested) {
  if (report?.address?.toLowerCase() !== requested.toLowerCase() || !addressPattern.test(report.address)
      || !Number.isSafeInteger(report.blockNumber) || report.blockNumber < 0
      || !/^0x[0-9a-f]{64}$/i.test(report.blockHash) || !Array.isArray(report.cards) || report.cards.length !== 3) {
    throw new Error('The network returned an incomplete result. Check the address again.');
  }
  const meta = element('div', undefined, 'checker-meta');
  const block = link('Robinhood block ' + report.blockNumber.toLocaleString('en-US'), explorer + '/block/' + report.blockNumber);
  block.title = report.blockHash;
  meta.append(link(report.address, explorer + '/address/' + report.address), block);
  const cards = element('div', undefined, 'checker-cards');
  cards.append(...report.cards.map(permissionCard));
  const fragment = document.createDocumentFragment();
  fragment.append(meta, element('p', report.summary, 'checker-summary'), cards);
  if (report.notes?.length) {
    const notes = element('ul', undefined, 'checker-notes');
    notes.append(...report.notes.map(note => element('li', note)));
    fragment.append(notes);
  }
  results.replaceChildren(fragment);
  results.hidden = false;
}

function reset() {
  active?.abort();
  active = undefined;
  results.hidden = true;
  results.replaceChildren();
  results.setAttribute('aria-busy', 'false');
  submit.disabled = false;
  input.removeAttribute('aria-invalid');
  message.removeAttribute('data-error');
  message.textContent = '';
}

function showError(text) {
  message.dataset.error = 'true';
  message.textContent = text;
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  reset();
  const address = input.value.trim();
  if (!addressPattern.test(address) || /^0x0{40}$/i.test(address)) {
    input.setAttribute('aria-invalid', 'true');
    showError('Enter a Robinhood contract address starting with 0x and containing 40 hexadecimal characters. The zero address cannot be checked.');
    input.focus();
    return;
  }
  const request = new AbortController();
  active = request;
  results.setAttribute('aria-busy', 'true');
  submit.disabled = true;
  message.textContent = 'Reading mint, role and upgrade permissions on Robinhood Chain…';
  try {
    const { assessToken } = await import('./authority.js');
    if (request.signal.aborted) return;
    const report = await assessToken(address, { signal: request.signal });
    if (active !== request) return;
    display(report, address);
    message.textContent = 'Permission check complete. Results are below.';
  } catch (error) {
    if (active !== request) return;
    const detail = String(error?.message || '');
    showError(detail && detail.length < 240 && !/(?:https?:\/\/|fetch|importing|JSON|module)/i.test(detail)
      ? detail : 'Couldn’t finish the Robinhood lookup. Your address is still here. Try again.');
  } finally {
    if (active === request) {
      active = undefined;
      submit.disabled = false;
      results.setAttribute('aria-busy', 'false');
    }
  }
});

input.addEventListener('input', reset);
for (const example of form.querySelectorAll('button[data-address]')) {
  example.addEventListener('click', () => {
    input.value = example.dataset.address;
    reset();
    form.requestSubmit();
  });
}
