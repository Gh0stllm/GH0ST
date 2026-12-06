#!/bin/sh
# Development APK. Requires an existing JDK 17 and the official SDK 35 tools.
set -eu
cd "$(dirname "$0")"
root=$(pwd)
: "${JAVA_HOME:?Set JAVA_HOME to a JDK 17 directory}"
: "${ANDROID_JAR:?Set ANDROID_JAR to the SDK 35 android.jar}"
: "${BUILD_TOOLS:?Set BUILD_TOOLS to Android SDK Build Tools 35.0.0}"
: "${BC_JAR:?Set BC_JAR to bcprov-jdk18on-1.87.jar}"
export PATH="$JAVA_HOME/bin:$PATH"
out=${APK_OUT:-$root/build/gh0st-wallet-android-dev.apk}
mkdir -p "$(dirname "$out")"
stage=$(mktemp -d "${TMPDIR:-/tmp}/gh0st-wallet-apk.XXXXXX")
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/classes" "$stage/dex" "$stage/generated"
"$BUILD_TOOLS/aapt2" compile --dir app/src/main/res -o "$stage/resources.zip"
"$BUILD_TOOLS/aapt2" link -0 pqdb --java "$stage/generated" -I "$ANDROID_JAR" -A app/src/main/assets --manifest app/src/main/AndroidManifest.xml --min-sdk-version 28 --target-sdk-version 35 -o "$stage/unsigned.apk" "$stage/resources.zip"
python3 - "$BC_JAR" "$stage/bc-base.jar" <<'PY'
import sys,zipfile,hashlib,pathlib
src,dst=sys.argv[1:]
assert hashlib.sha256(pathlib.Path(src).read_bytes()).hexdigest()=="12d2d3dd82a9ec15e92ec7c7943ee64f6097c6dc12c07e984f1693b77565b9aa","Wrong Bouncy Castle artifact"
with zipfile.ZipFile(src) as a, zipfile.ZipFile(dst,'w',zipfile.ZIP_DEFLATED) as b:
    for n in a.namelist():
        if n.startswith("org/bouncycastle/") and n.endswith(".class"): b.writestr(n,a.read(n))
PY
python3 - <<'PYLIB'
from pathlib import Path
from hashlib import sha256
for name,expected in [('zxing-core-3.5.3.jar','8d8064c1636fdaef7189dd9055c7d59950a8940a12f2293956446ec3c109fd82'),('webkit-1.12.1.jar','b03291b19348fdb4e7c5a97b316a19d71a583f45e68fd2b9ea2ea0a867e25cad')]:
    assert sha256((Path('libs')/name).read_bytes()).hexdigest()==expected, name
PYLIB
"$JAVA_HOME/bin/javac" -source 8 -target 8 -Xlint:-options -bootclasspath "$ANDROID_JAR:$BUILD_TOOLS/core-lambda-stubs.jar" -cp "$stage/bc-base.jar:libs/zxing-core-3.5.3.jar:libs/webkit-1.12.1.jar" -d "$stage/classes" app/src/main/java/fyi/gh0st/wallet/*.java "$stage/generated/fyi/gh0st/wallet/R.java"
"$JAVA_HOME/bin/jar" cf "$stage/app.jar" -C "$stage/classes" .
cat > "$stage/shrink.pro" <<'RULES'
-keep class fyi.gh0st.wallet.WalletActivity { *; }
-keep class fyi.gh0st.wallet.NetworkApplication { *; }
-keep class fyi.gh0st.wallet.EthereumWalletActivity { *; }
-keep class fyi.gh0st.wallet.ScanActivity { *; }
# Android EnumMap resolves ZXing metadata enums through their generated methods.
-keepclassmembers enum com.google.zxing.** { public static **[] values(); public static ** valueOf(java.lang.String); }
-keepclassmembers class * { @android.webkit.JavascriptInterface <methods>; }
-keepattributes InnerClasses,EnclosingMethod,*Annotation*
-dontwarn androidx.annotation.**
-dontwarn org.jetbrains.annotations.**
-dontobfuscate
-dontwarn org.bouncycastle.**
-dontwarn javax.naming.**
-dontwarn java.lang.management.**
-dontwarn javax.management.**
-dontwarn java.security.cert.**
-dontwarn java.awt.**
-dontwarn javax.annotation.**
-dontwarn java.nio.file.**
-dontwarn javax.security.auth.**
-dontwarn java.sql.**
-dontwarn java.time.**
RULES
cat libs/webkit-consumer.pro >> "$stage/shrink.pro"
"$JAVA_HOME/bin/java" -Xmx1g -cp "$BUILD_TOOLS/lib/d8.jar" com.android.tools.r8.R8 --release --min-api 28 --lib "$ANDROID_JAR" --pg-conf "$stage/shrink.pro" --output "$stage/dex" "$stage/app.jar" "$stage/bc-base.jar" libs/zxing-core-3.5.3.jar libs/webkit-1.12.1.jar
(cd "$stage/dex" && zip -q -0 "$stage/unsigned.apk" ./*.dex)
"$BUILD_TOOLS/zipalign" -f 4 "$stage/unsigned.apk" "$stage/aligned.apk"
# The developer's own debug key is kept out of the source tree. Set DEBUG_KEYSTORE
# to persist a development identity across builds. The public debug password does
# not secure release signing keys. Never pass a production keystore here.
keystore=${DEBUG_KEYSTORE:-$stage/debug.p12}
if [ ! -f "$keystore" ]; then
    umask 077
    "$JAVA_HOME/bin/keytool" -genkeypair -keystore "$keystore" -storetype PKCS12 -storepass android -keypass android -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 3650 -dname "CN=GH0ST Wallet Development"
fi
"$BUILD_TOOLS/apksigner" sign --ks "$keystore" --ks-key-alias androiddebugkey --ks-pass pass:android --key-pass pass:android --out "$out" "$stage/aligned.apk"
"$BUILD_TOOLS/apksigner" verify --verbose --print-certs "$out"
"$BUILD_TOOLS/aapt2" dump badging "$out" | head -12
