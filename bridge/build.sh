#!/usr/bin/env bash
# Tests the bridge, then builds bridge/out/second-screen.apk. No Gradle: it's a handful of Java files.
#   JAVA_HOME      a JDK 17      ANDROID_JAR    platforms/android-34/android.jar
#   BUILD_TOOLS    build-tools/34.0.0
#   KEYSTORE       signing key (made on first use). Keep the same one, or an update won't install over the old app.
set -euo pipefail
cd "$(dirname "$0")"
: "${JAVA_HOME:?}" "${ANDROID_JAR:?}" "${BUILD_TOOLS:?}"
KEYSTORE="${KEYSTORE:-$HOME/.android/debug.keystore}"
export PATH="$JAVA_HOME/bin:$PATH"
rm -rf out && mkdir -p out/test out/classes out/dex
javac -Xlint:-options -d out/test src/dev/holocron/secondscreen/{Bridge,Site,Tracker}.java test/BridgeTest.java
java -cp out/test dev.holocron.secondscreen.BridgeTest
[ "${1:-}" = test ] && exit 0
"$BUILD_TOOLS/aapt2" compile -o out/res.zip --dir res
"$BUILD_TOOLS/aapt2" link -o out/base.apk -I "$ANDROID_JAR" --manifest AndroidManifest.xml --java out/gen out/res.zip
javac -Xlint:-options -source 8 -target 8 -bootclasspath "$ANDROID_JAR:$BUILD_TOOLS/core-lambda-stubs.jar" -d out/classes $(find src out/gen -name '*.java')
"$BUILD_TOOLS/d8" --release --min-api 29 --lib "$ANDROID_JAR" --output out/dex $(find out/classes -name '*.class')
(cd out/dex && "$JAVA_HOME/bin/jar" uf ../base.apk classes.dex)
"$BUILD_TOOLS/zipalign" -f 4 out/base.apk out/aligned.apk
if [ ! -f "$KEYSTORE" ]; then
  mkdir -p "$(dirname "$KEYSTORE")"   # Android's standard debug key and its public password
  keytool -genkeypair -keystore "$KEYSTORE" -storepass android -keypass android -alias androiddebugkey -dname "CN=Android Debug,O=Android,C=US" -keyalg RSA -keysize 2048 -validity 10000
  chmod 600 "$KEYSTORE"
fi
"$BUILD_TOOLS/apksigner" sign --ks "$KEYSTORE" --ks-pass pass:android --out out/second-screen.apk out/aligned.apk
"$BUILD_TOOLS/apksigner" verify --verbose out/second-screen.apk | head -4
ls -l out/second-screen.apk
