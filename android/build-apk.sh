#!/usr/bin/env bash
# Builds the signed release APK with SDK tools directly (no Gradle daemon).
# Requires JDK 17 + Android SDK platform 35 / build-tools 35.
# Env: JAVA_HOME, ANDROID_HOME. Signing: ~/workspace/alanzalon-android-signing/
# Deliverable naming: v<versionName>-Alanzalon-POS.apk (versioned filename
# only, so the latest build is obvious). Bump BOTH values below on every
# release and keep them in sync with versionCode/versionName in
# app/build.gradle.
VERSION_CODE=9
VERSION_NAME=1.2.3
set -euo pipefail
BT="$ANDROID_HOME/build-tools/35.0.0"
AJ="$ANDROID_HOME/platforms/android-35/android.jar"
APP="$(cd "$(dirname "$0")" && pwd)/app"
WORK="$(mktemp -d)"; mkdir -p "$WORK/gen" "$WORK/classes" "$WORK/dex"
export PATH="$JAVA_HOME/bin:$PATH"
# Offline POS bundle must exist (run ./build-offline-web.sh first).
test -f "$APP/src/main/assets/www/client/_shell.html" || {
  echo "Missing offline bundle: run android/build-offline-web.sh first" >&2; exit 1; }
"$BT/aapt2" compile --dir "$APP/src/main/res" -o "$WORK/compiled.zip"
"$BT/aapt2" link -o "$WORK/unsigned.apk" -I "$AJ" \
  --manifest "$APP/src/main/AndroidManifest.xml" "$WORK/compiled.zip" \
  -A "$APP/src/main/assets" \
  --java "$WORK/gen" --min-sdk-version 26 --target-sdk-version 34 \
  --version-code "$VERSION_CODE" --version-name "$VERSION_NAME"
javac -encoding UTF-8 -source 8 -target 8 -classpath "$AJ" -d "$WORK/classes" \
  "$APP"/src/main/java/com/alanzalon/enterprise/pos/*.java
"$BT/d8" --lib "$AJ" --min-api 26 --output "$WORK/dex" \
  "$WORK"/classes/com/alanzalon/enterprise/pos/*.class
(cd "$WORK/dex" && zip -q "$WORK/unsigned.apk" classes.dex)
"$BT/zipalign" -f 4 "$WORK/unsigned.apk" "$WORK/aligned.apk"
SIGN_DIR="${ALANZALON_SIGNING_DIR:-$HOME/workspace/alanzalon-android-signing}"
PW="$(grep storePassword "$SIGN_DIR/signing.properties" | cut -d= -f2)"
OUT="${1:-$HOME/workspace/your_files/v${VERSION_NAME}-Alanzalon-POS.apk}"
mkdir -p "$(dirname "$OUT")"
"$BT/apksigner" sign --ks "$SIGN_DIR/alanzalon-pos-release.keystore" \
  --ks-pass "pass:$PW" --key-pass "pass:$PW" --ks-key-alias alanzalon-pos \
  --out "$OUT" "$WORK/aligned.apk"
"$BT/apksigner" verify "$OUT"
echo "APK: $OUT (v$VERSION_NAME, code $VERSION_CODE)"
