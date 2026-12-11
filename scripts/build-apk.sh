#!/usr/bin/env bash
# Builds a release APK (arm64) and signs it with the local release keystore. Output: dist-apk/anchorlimit.apk
set -euo pipefail
export JAVA_HOME=$HOME/dev-tools/jdk17 ANDROID_HOME=$HOME/dev-tools/android-sdk
export PATH=$JAVA_HOME/bin:$PATH
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT/app"
[ -d android ] || npx expo prebuild -p android --no-install
echo "sdk.dir=$ANDROID_HOME" > android/local.properties
sed -i 's/^org.gradle.jvmargs=.*/org.gradle.jvmargs=-Xmx3g -XX:MaxMetaspaceSize=768m/' android/gradle.properties
cd android
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a --no-daemon --console=plain
SRC=app/build/outputs/apk/release/app-release.apk
BT=$(ls -d $ANDROID_HOME/build-tools/* | sort -V | tail -1)
mkdir -p "$ROOT/dist-apk"
$BT/apksigner sign --ks "$HOME/.anchorlimit-signing/release.jks" --ks-pass file:"$HOME/.anchorlimit-signing/pw.txt" --ks-key-alias anchorlimit --out "$ROOT/dist-apk/anchorlimit.apk" $SRC
$BT/apksigner verify --verbose "$ROOT/dist-apk/anchorlimit.apk" | head -3
ls -la "$ROOT/dist-apk/anchorlimit.apk"
# Regression guard (v1.0.0 crashed at launch because R8 stripped WorkDatabase_Impl.<init>). A failing build is never left under the publishable name.
if ! bash "$ROOT/scripts/check-apk.sh" "$ROOT/dist-apk/anchorlimit.apk"; then
  mv -f "$ROOT/dist-apk/anchorlimit.apk" "$ROOT/dist-apk/anchorlimit.apk.FAILED-CHECK"
  echo "build-apk: guard failed, APK renamed to anchorlimit.apk.FAILED-CHECK" >&2
  exit 1
fi
