(() => {
  let theme;
  try {theme=localStorage.getItem('gh0st-wallet-theme')} catch {}
  document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark';
})();
