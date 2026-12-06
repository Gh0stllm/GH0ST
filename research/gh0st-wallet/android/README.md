# GH0ST Post-Quantum Wallet for Android

[Download GH0ST Wallet 0.7.0-dev](../releases/0.7.0/gh0st-wallet-robinhood-0.7.0-dev.apk) · [Verification](../reports/0.7.0/README.md)

The app connects directly to Robinhood mainnet (4663) over HTTPS. Install as an update to keep the signing key from earlier GH0ST development builds.

## Use the wallet

1. For a read-only trial, tap **Watch an address**. The home screen fetches the address’s ETH and selected token balance, block height and current gas price. The time on the card is the last successful refresh. The default token is GH0ST. **Choose token** accepts a Robinhood ERC-20 contract.
2. Tap **Create wallet** and confirm with your fingerprint or screen lock, then tap **Open wallet**. Android keeps the signing key encrypted on this phone. You can write down your GH0ST recovery words during setup or later under **Settings → Wallet backup**. Keep the words somewhere private before funding the wallet. A new wallet has 24 words. An existing wallet upgraded from a previous version has 36. Opening the wallet and approving a payment use device authentication.
3. Tap **Activate on Robinhood** for a new smart account. The fee address uses Robinhood ETH to pay for activation and future transactions. The app displays its estimate and maximum fee before you approve. On another phone, choose **Import wallet**, enter your GH0ST recovery words and confirm with the new phone’s screen lock. The app checks Robinhood for your first deployed account. You can also link a known account address under **Settings → Robinhood account**. Older encrypted backup files can be imported from the restore screen.
4. Once the creation receipt and account code are verified, tap **Receive**. Use the **smart account** address for ETH and payment tokens. The separate fee address uses conventional Ethereum signing and is intended for gas only.
5. Tap **Send**, enter a recipient and an amount in the selected asset’s ordinary units. The phone obtains the wallet nonce, validates the account, payment digest, balance and limits, and displays the maximum network fee before biometric or screen-lock confirmation. The app releases the signed instruction to the Robinhood RPC for simulation only after this authorization. Anyone holding that instruction can submit only its exact payment before expiry. The phone submits the Ethereum transaction itself. A receipt provides the actual gas fee.
6. **Activity** keeps this phone’s submissions and can look up a public Robinhood transaction hash. A verified wallet payment requires the expected account, amount, asset, recipient, nonce and digest in its receipt. The app saves the approved transaction before transmission so a lost network response can be reconciled by hash. An explicit retry uses the same signed bytes. Inclusion is displayed with its block height and confirmation count.
7. On Android 11+ a supported enrolled strong fingerprint or face can unlock the wallet and approve individual transactions. The screen lock remains available. Android 9–10 and keys with a credential-only policy use the system PIN, pattern or password. Leaving the app locks the wallet.

The previous offline signer is available under **Settings → Advanced → Offline signing** for compatible requests from the Chrome extension. Device history and watched addresses are local preferences. To find an older public transaction after recovery, use its hash or open the account in the explorer.

## Portfolio and history

Open **Portfolio and history** on Home or Explore. A restored or watched address can discover tokens and NFTs from Robinscanner’s Robinhood index. Portfolio checks current ownership or balances at a pinned block through Robinhood RPC. The category picker also covers incoming activity, direct Uniswap V3 liquidity positions and Morpho USDG vault shares. The source and coverage appear in the app. An empty page can have more results. Other DeFi protocols and internal ETH transfers are outside the current coverage.

## Offline post-quantum verification

Open **Explore → Post-quantum verification**. Choose **Verify a GH0ST payment** to import or paste the original payment and its exported signature. You can enter a public key obtained separately to check the signer’s identity. **Try a signed example** works without an account. Offline verification confirms the signed terms and key. Look up a Robinhood receipt separately to confirm settlement.

The reference suite tests all 12 SLH-DSA parameter sets with published NIST examples. On the phone, you can run one parameter set or all 72 bundled cases and compare each signature with its expected result. The [full 2,247-case reference suite](../test/quantum/README.md) is available for development. The library contains only public verification material. The wallet signs with SLH-DSA-SHA2-128s.

## Dapp safety

Open **Explore → Site safety** to check a domain without contacting the website. The same offline list checks the browser and WalletConnect before connecting or signing. A curated match blocks wallet access. Community reports and internationalized domain names display a warning. The local snapshot date is shown in the app. A clean lookup cannot establish that a site or spender is trustworthy. The approval review identifies the spender, its code status and when the requested limit covers the entire current token balance.

## Swaps and token approvals

Tap **Swap** to quote a token pair, enter an input amount and compare pools and choose a slippage tolerance. A quote is free and works before account setup. The wallet compares all four supported Uniswap V3 fee tiers and shows estimated pool gas. When available it also shows Uniswap V2 comparison prices. The current smart account can execute direct V3 swaps. The final review includes the full network fee cap. For an ETH pair, use wrapped ETH (WETH) as the token. The network fee is paid in native ETH.

The swap review shows exactly which tokens leave the account, which token returns, the minimum you must receive, the receiving address, the router’s allowance before and after, and the maximum network fee. If the minimum cannot be met the trade reverts. A successful trade ends with zero allowance for that router and input token. **Activity** verifies the received amount from the account’s swap event.

Under **Explore → Token approvals**, enter an account and select **Discover approvals** to find existing spenders. The dashboard shows the checked block ranges. Older searches can be continued, and a known block can be scanned directly. Live allowance and balance determine how much is spendable. You can also enter a specific token and spender to read their current allowance. For your trading account, enter a **new total limit** or revoke an existing one. An approval transfers no tokens by itself. It lets that spender pull up to the approved amount later. For example, approving 10 tokens with a current balance of 4 lets it pull 4 after confirmation and up to another 6 if you later deposit more. The signature expires if unused. The granted allowance lasts until spent, replaced or revoked. The app rejects a request for an unlimited allowance.

If you already have a payment account, choose **Settings → Robinhood account → Trading account options → Review new trading account**. It uses your existing device key and creates a separate account address after you confirm the deployment fee. Select the verified new account, then send only the assets you want to trade to that address. The wallet remembers both accounts. Linked accounts with a second signer or asset-specific spending policies have additional restrictions on trading.

## Explore, scan and connect

Open **Explore → WalletConnect** to paste a fresh invitation, review the dapp and connect your verified Robinhood smart account. You can also scan an invitation or open a `wc:` link on your phone. Return to WalletConnect to review requests and disconnect sessions. GH0ST's public Reown project ID is included in the app.

Open a public HTTPS address in **Explore** to browse a dapp. Sharing an account requires native consent. A new website must request its own connection. Supported dapp payments show the recipient, asset, amount and maximum network fee before device authorization. For a compatible trading account, dapps can also request finite ERC-20 approvals, revocations and single-pool exact-input swaps. Each request passes through the wallet’s native review before device authorization. Permit signatures, unlimited approvals, batch calls and other router methods are unsupported.

**Scan a QR code** reads from the camera or an image you select. Robinhood payment requests use network 4663. The wallet previews the destination and amount before you can prepare a payment. **Receive** displays a QR for the verified smart account. Camera permission is optional.

Tap a token on the home screen or select a chart in **Explore**. Charts use GeckoTerminal prices from Robinhood liquidity pools. Tap the chart to inspect a candle, or choose 24 hours, 7 days or 30 days. The ETH chart uses wrapped ETH on Robinhood. Coverage depends on available trades. Only the token and pool identifiers are needed for a market lookup.

## Key custody

The phone generates 256 random bits and derives a FIPS 205 SLH-DSA-SHA2-128s key using the pinned Bouncy Castle lightweight implementation. Software signs the 32-byte EIP-712 digest as a pure SLH-DSA message with empty context. Your signing key is encrypted at rest with an Android Keystore AES-256-GCM wrapping key gated by device authentication. Hardware enforcement of the wrapping key depends on the device. SLH-DSA signing takes place in the application process.

New wallets encode 256 random bits using the BIP-39 English list and checksum. A versioned GH0ST domain separates the SHAKE256 expansion into the three 16-byte SLH-DSA seeds. An older key’s original 48 bytes of seed material are encoded directly as two ordered groups of 18 checksummed words. Both formats restore the original signing key and derived fee address. These are GH0ST recovery words. The app also reads previous encrypted GH0ST backups and validates the file before asking for its passphrase. A different key cannot replace an existing wallet. The app disables Android device auto-backup and screen captures.

## Build and verify

Use JDK 17, SDK Platform 35, Android Build Tools 35.0.0 and `bcprov-jdk18on-1.87.jar` from Maven Central. The build verifies Bouncy Castle, ZXing and AndroidX WebKit by SHA-256. The bundled WalletConnect JavaScript can be rebuilt with `npm ci && npm run build` in the walletconnect directory. Library and font licenses ship inside the APK. Set the paths for your own installation before running the following commands.

```sh
export JAVA_HOME=/path/to/jdk17
export ANDROID_JAR=/path/to/android-sdk/platforms/android-35/android.jar
export BUILD_TOOLS=/path/to/android-sdk/build-tools/35.0.0
export BC_JAR=/path/to/bcprov-jdk18on-1.87.jar
./test-crypto.sh
./build-debug.sh
```

The source build creates a temporary disposable debug certificate unless you explicitly supply a local `DEBUG_KEYSTORE` path. Rebuilds with a different signing certificate require a fresh install. Save your GH0ST recovery words before removing a prior install. The builder calls `apksigner verify` and prints the resulting certificate digest, SDK requirements and permissions. The development APK is independent of any Google Play release identity.

The JVM tests cover shared ETH and ERC-20 payment digests, exact decimal and maximum uint256 amounts, the distinction between an empty token field and an explicit zero address, expiry boundaries, signature verification, and backup recovery with the correct passphrase, public key and ciphertext.

The previous 0.1.0-dev APK was exercised on an Android 11 emulator with a device PIN. It created a key, wrote an encrypted backup through Android’s file picker, reopened the backup, paired a Robinhood wallet address and signed the displayed payment. After all app data was cleared, a fresh restore displayed exactly the original public key.

A read-only Robinhood simulation accepted the signature exported by that build for a 0.001 ETH payment and rejected a change to the recipient. The simulation used a temporary wallet account and moved no funds. [Public request and approval](../reports/phone-example/) · [Robinhood simulation](../reports/android-app-robinhood-simulation.json)

[Android Keystore](https://developer.android.com/privacy-and-security/keystore) · [NIST FIPS 205](https://csrc.nist.gov/pubs/fips/205/final) · [Bouncy Castle dependency](https://repo.maven.apache.org/maven2/org/bouncycastle/bcprov-jdk18on/1.87/)
