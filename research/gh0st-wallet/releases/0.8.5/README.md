# GH0ST Wallet for Android 0.8.5-dev

December 6, 2026 · Android 9 and later · 24.85 MB

The Android wallet now has a separate Ethereum profile. Open Settings → Ethereum mainnet to create or restore an account. Payments, ERC-20 approvals and revocations, and WETH-to-USDC swaps passed on a private Ethereum fork. WalletConnect pairing and session recovery passed through the public relay. The shared post-quantum verifier is live on Ethereum mainnet. A GH0ST smart account has completed a post-quantum-authorized ETH payment on mainnet. Mainnet approval and swap tests are pending.

[Download APK](https://gh0st.fyi/wallet/downloads/gh0st-wallet-0.8.5-dev.apk) · [SHA-256](SHA256SUMS.txt) · [Android fork receipts](../../reports/ethereum-android-fork.log) · [Swap verification](../../reports/ethereum-fork.log) · [WalletConnect check](../../reports/ethereum-walletconnect.log)

## Verified ETH payment to vitalik.eth

On December 6, 2026, a GH0ST demonstration smart account verified an SLH-DSA signature and transferred **1 wei** to **vitalik.eth** (`0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045`). Block **26,571,372** includes the account creation, payment, and encrypted note in a single transaction. Its total network fee was **0.006247842667378047 ETH**. The receipt contains the smart account’s Paid event and the matching encrypted-note commitment.

[Payment receipt on Etherscan](https://etherscan.io/tx/0x28988212df23ea66217958b0a10473fcbdbfdc9385c008d0bef85c634346f864) · [Payment record](../../reports/ethereum-mainnet-vitalik-payment.json)

## Ethereum mainnet verifier

The deployment succeeded on December 6, 2026, in block **26,571,296**. The deployed runtime matched the Android wallet’s expected code hash. The deployer paid **0.001441024659962793 ETH** for 452,369 gas.

[Verifier contract `0xC4cb2307C77CB3962CD68D0d8CD5045313dfF7fb`](https://etherscan.io/address/0xC4cb2307C77CB3962CD68D0d8CD5045313dfF7fb) · [Ethereum transaction receipt](https://etherscan.io/tx/0x2941b1ce5aaa4c046255374dbe3ce5ed2500c5bec29e5924cd13c55b1959e2b9) · [Deployment record](../../reports/ethereum-mainnet-verifier.json)
