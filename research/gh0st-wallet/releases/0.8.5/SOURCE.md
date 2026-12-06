# Building the Android release source

The GitHub release branch includes the Android Java sources, XML resources, contract policies, WalletConnect sources and Ethereum probes. The signed APK supplies the exact bundled fonts, offline databases, web assets and launcher art. The Android build uses JDK 17, Android SDK 35 and Bouncy Castle 1.87.

From the gh0st-wallet directory, download the APK and verify its release fingerprint before extracting the resources.

```sh
curl -fLO https://gh0st.fyi/wallet/downloads/gh0st-wallet-0.8.5-dev.apk
shasum -a 256 -c releases/0.8.5/SHA256SUMS.txt || exit 1
unzip -o gh0st-wallet-0.8.5-dev.apk 'assets/*' -d android/app/src/main
mkdir -p android/app/src/main/res/drawable-nodpi
for name in wallet_launcher_source wallet_logo; do
  unzip -p gh0st-wallet-0.8.5-dev.apk "res/drawable-nodpi-v4/$name.webp" > "android/app/src/main/res/drawable-nodpi/$name.webp"
done
```

Obtain ZXing Core 3.5.3 from Maven Central and classes.jar from the AndroidX WebKit 1.12.1 AAR in Google's Maven repository. Place them in android/libs as zxing-core-3.5.3.jar and webkit-1.12.1.jar. The build script checks both SHA-256 fingerprints. Set the environment variables listed in android/build-debug.sh and run that script with your development signing key.
