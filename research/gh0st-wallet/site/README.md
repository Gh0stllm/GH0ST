# GH0ST Wallet download page

The public page is [gh0st.fyi/wallet](https://gh0st.fyi/wallet/). Dark is the default, and the theme button remembers an explicit choice. The hero uses 453 SVG circles traced from the wallet artwork. Pointer and touch input move nearby dots. The dark backdrop animates routes through a stylized hash tree. Visitors can pause it. Reduced motion displays the assembled mark and static routes.

## Install guides

- [Android APK](https://gh0st.fyi/wallet/#install-apk) with six Android emulator screenshots.
- [Unpacked Chrome ZIP](https://gh0st.fyi/wallet/#install-zip) with four screenshots.
- [Signed CRX for Linux administrators](https://gh0st.fyi/wallet/#install-crx) with four screenshots. The Chrome screens were captured by loading the shipped CRX in Chrome for Testing on macOS. The Linux preferences file follows Google's documented external installation procedure.

Android is version 0.8.1. Chrome is version 0.8.2. The two current Chrome files are in the release directory. The Android APK is distributed from the GH0ST site. Run `node site/restore-downloads.mjs` from the wallet project to retrieve missing current downloads into the static site, verifying their SHA-256 before writing. Serve the `site` directory as the document root and open `/wallet/`. Scan logs accompany the downloads in `wallet/reports/`.
