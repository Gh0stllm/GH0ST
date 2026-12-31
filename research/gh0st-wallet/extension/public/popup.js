import {animateLandingLogo} from "./landing-logo.js";

if (chrome.extension.getViews({type:"popup"}).includes(window)) {
  document.documentElement.classList.add("toolbar-popup");
}

animateLandingLogo(document.getElementById("landing-mark"),document.getElementById("living-mark"));

async function openWallet(view) {
  const status = document.getElementById("open-status");
  for (const button of document.querySelectorAll(".desk-actions button")) button.disabled = true;
  try {
    const result = await chrome.runtime.sendMessage({openWallet: view});
    if (!result?.opened) throw Error();
    window.close();
  } catch {
    status.textContent = "Chrome could not open the wallet window. Try again.";
    status.dataset.tone = "error";
    for (const button of document.querySelectorAll(".desk-actions button")) button.disabled = false;
  }
}
document.getElementById("prepare").addEventListener("click", () => openWallet("prepare"));
document.getElementById("import").addEventListener("click", () => openWallet("import"));
document.getElementById("swap").addEventListener("click", () => openWallet("swap"));
