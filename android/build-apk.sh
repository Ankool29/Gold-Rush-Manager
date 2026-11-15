#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ANDROID_DIR="$ROOT/android"
APP_DIR="$ANDROID_DIR/app/src/main"
BUILD_DIR="$ANDROID_DIR/build"
ASSETS_DIR="$APP_DIR/assets"
SDK="${ANDROID_HOME:-/opt/android-sdk}"
ANDROID_JAR="$SDK/platforms/android-34/android.jar"
AAPT2="${AAPT2:-/usr/bin/aapt2}"
D8="${D8:-$SDK/build-tools/35.0.0/d8}"
ZIPALIGN="${ZIPALIGN:-$SDK/build-tools/35.0.0/zipalign}"
APKSIGNER="${APKSIGNER:-$SDK/build-tools/35.0.0/apksigner}"
KEYSTORE="$ANDROID_DIR/debug.keystore"
OUTPUT="$BUILD_DIR/gold-rush-manager-v2-debug.apk"

for tool in "$AAPT2" "$D8" "$ZIPALIGN" "$APKSIGNER"; do
  if [ ! -x "$tool" ]; then
    echo "Outil introuvable ou non exécutable: $tool" >&2
    exit 1
  fi
done

rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR/dex" "$BUILD_DIR/classes"
rm -rf "$ASSETS_DIR"
mkdir -p "$ASSETS_DIR"
cp "$ROOT/game.html" "$ROOT/game.css" "$ROOT/index.html" "$ROOT/style.css" "$ASSETS_DIR/"
cp -R "$ROOT/src" "$ASSETS_DIR/src"

"$AAPT2" link \
  -o "$BUILD_DIR/unsigned.apk" \
  -I "$ANDROID_JAR" \
  --manifest "$APP_DIR/AndroidManifest.xml" \
  -A "$ASSETS_DIR" \
  --min-sdk-version 24 \
  --target-sdk-version 35 \
  --version-code 1 \
  --version-name "0.1.0-v2diag"

find "$APP_DIR/java" -name '*.java' -print0 | xargs -0 javac \
  -encoding UTF-8 -source 8 -target 8 -Xlint:-options \
  -classpath "$ANDROID_JAR" \
  -d "$BUILD_DIR/classes"

find "$BUILD_DIR/classes" -name '*.class' -print0 | xargs -0 "$D8" \
  --lib "$ANDROID_JAR" \
  --min-api 24 \
  --output "$BUILD_DIR/dex"

(
  cd "$BUILD_DIR/dex"
  zip -q "$BUILD_DIR/unsigned.apk" classes.dex
)

"$ZIPALIGN" -f 4 "$BUILD_DIR/unsigned.apk" "$BUILD_DIR/aligned.apk"

if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair \
    -keystore "$KEYSTORE" \
    -storepass android \
    -keypass android \
    -alias androiddebugkey \
    -keyalg RSA \
    -keysize 2048 \
    -validity 10000 \
    -storetype PKCS12 \
    -dname "CN=Android Debug,O=Android,C=US"
fi

"$APKSIGNER" sign \
  --ks "$KEYSTORE" \
  --ks-key-alias androiddebugkey \
  --ks-pass pass:android \
  --key-pass pass:android \
  --min-sdk-version 24 \
  --v1-signing-enabled true \
  --v2-signing-enabled true \
  --out "$OUTPUT" \
  "$BUILD_DIR/aligned.apk"

"$APKSIGNER" verify --verbose --print-certs "$OUTPUT"
printf 'APK: %s\n' "$OUTPUT"
printf 'Taille: %s octets\n' "$(stat -c '%s' "$OUTPUT")"
printf 'SHA-256: %s\n' "$(sha256sum "$OUTPUT" | cut -d' ' -f1)"
