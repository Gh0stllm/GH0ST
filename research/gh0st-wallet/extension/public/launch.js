// Keep reviews open in a regular browser tab during file selection and permissions.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.url?.split("#")[0] !== chrome.runtime.getURL("popup.html")) return;
  const view = message?.openWallet;
  if (view !== "prepare" && view !== "import" && view !== "swap") return;
  chrome.tabs.create({
    url: chrome.runtime.getURL(view === "swap" ? "swap.html" : view === "import" ? "wallet.html#import" : "wallet.html"),
    active: true
  }).then(() => reply({opened: true}), () => reply({opened: false}));
  return true;
});
