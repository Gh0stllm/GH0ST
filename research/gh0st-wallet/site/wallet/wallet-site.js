const entries = [...document.querySelectorAll('.guide-item')];
const filters = document.querySelector('.filter-list');
const search = document.querySelector('#search');
let category = '';
for (const name of new Set(entries.map(item => item.dataset.category))) {
  const button = document.createElement('button');
  button.type = 'button'; button.dataset.category = name; button.textContent = name;
  filters.append(button);
}
function applyFilter() {
  const query = search.value.trim().toLowerCase();
  let visible = 0;
  for (const item of entries) {
    item.hidden = Boolean(category && category !== item.dataset.category) || !item.textContent.toLowerCase().includes(query);
    if (!item.hidden) visible++;
  }
  for (const btn of filters.querySelectorAll('button')) btn.setAttribute('aria-pressed', String(btn.dataset.category === category));
  document.querySelector('#empty').hidden = visible > 0;
  document.querySelector('#matches').textContent = visible + ' topics shown';
}
filters.addEventListener('click', e => {
  const button = e.target.closest('button');
  if (button) { category = button.dataset.category; applyFilter(); }
});
search.addEventListener('input', applyFilter);
document.querySelectorAll('[data-guide-category]').forEach(link => link.onclick = () => {
  category = link.dataset.guideCategory; search.value = ''; applyFilter();
});
document.querySelectorAll('[data-tour]').forEach(button => button.onclick = () => {
  const mode = button.dataset.tour;
  for (const tab of document.querySelectorAll('[data-tour]')) {
    const active = tab === button;
    tab.setAttribute('aria-pressed', String(active));
    document.querySelector('#tour-' + tab.dataset.tour).hidden = !active;
  }
  const image = document.querySelector('#tour-image');
  image.src = '/wallet/assets/' + mode + '.webp';
  image.alt = mode === 'swap' ? 'Android example swap review showing the minimum received and fee.' : 'Chrome example showing total ETH and the separate account balances.';
  document.querySelector('#tour-caption').textContent = mode === 'swap' ? 'Android · Example swap review' : 'Chrome · Example account balances';
});
applyFilter();
