#!/bin/sh
set -eu
cd "$(dirname "$0")"
: "${JAVA_HOME:?Set JAVA_HOME to a JDK 17 directory}"
: "${BC_JAR:?Set BC_JAR to bcprov-jdk18on-1.87.jar}"
stage=$(mktemp -d "${TMPDIR:-/tmp}/gh0st-wallet-android-test.XXXXXX")
trap 'rm -rf "$stage"' EXIT
src=app/src/main/java/fyi/gh0st/wallet
"$JAVA_HOME/bin/javac" -cp "$BC_JAR" -d "$stage" "$src/WalletNetwork.java" "$src/Payment.java" "$src/KeyMaterial.java" "$src/RecoveryWords.java" "$src/RecoveryWordlist.java" app/src/test/java/fyi/gh0st/wallet/AndroidCryptoTest.java app/src/test/java/fyi/gh0st/wallet/RecoveryWordsTest.java
"$JAVA_HOME/bin/java" -cp "$stage:$BC_JAR" fyi.gh0st.wallet.AndroidCryptoTest
"$JAVA_HOME/bin/java" -cp "$stage:$BC_JAR" fyi.gh0st.wallet.RecoveryWordsTest
