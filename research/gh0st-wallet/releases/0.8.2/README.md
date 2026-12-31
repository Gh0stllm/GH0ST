# Chrome companion 0.8.2

The GH0ST Wallet toolbar popup sizes to its contents at 432 pixels wide. Swap, transfer and import reviews open in regular tabs so the review stays accessible during file selection. An unconnected wallet measured 432 × 432 pixels in Chrome for Testing on macOS. Connected accounts and the linking form can use more vertical space.

Download the [signed CRX](https://gh0st.fyi/wallet/downloads/gh0st-wallet-chrome-robinhood-0.8.2.crx) or the [Chrome ZIP](https://gh0st.fyi/wallet/downloads/gh0st-wallet-chrome-robinhood-0.8.2.zip). The CRX extension ID is `dfpnicihnaphmlnkpimnommebanggchk`. The site includes [installation screenshots](https://gh0st.fyi/wallet/#downloads) and [the malware scan reports](https://gh0st.fyi/wallet/#reports). Android uses release 0.8.1.

To build the companion, install the locked dependencies with `npm ci` in the wallet project and in its `extension` directory. Run `npm run build` in `extension` and load its `unpacked` directory in Chrome. To reproduce the package checks, use the hashes in SHA256SUMS.txt. The signing key is held separately.
