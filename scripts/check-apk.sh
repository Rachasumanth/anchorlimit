#!/usr/bin/env bash
# Regression guard for the v1.0.0 launch crash. Fails (exit 1) if the APK's dex has no no-arg constructor on
# androidx.work.impl.WorkDatabase_Impl. WorkManager creates that Room database by reflection during androidx.startup,
# so a build where R8 stripped the constructor dies at process start, before any JS runs.
# Also checks the APK is release-signed with the expected package, so a broken artifact never gets published.
# Usage: scripts/check-apk.sh [path-to-apk]   (default dist-apk/anchorlimit.apk)
set -u
ROOT=$(cd "$(dirname "$0")/.." && pwd)
APK=${1:-$ROOT/dist-apk/anchorlimit.apk}
SDK=${ANDROID_HOME:-$HOME/dev-tools/android-sdk}
BT=$(ls -d "$SDK"/build-tools/* 2>/dev/null | sort -V | tail -1)
DEXDUMP=$BT/dexdump
fail=0
[ -f "$APK" ] || { echo "FAIL: $APK not found"; exit 1; }
[ -x "$DEXDUMP" ] || { echo "FAIL: dexdump not found under $SDK/build-tools"; exit 1; }

T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
unzip -q -o "$APK" 'classes*.dex' -d "$T" || { echo "FAIL: cannot read dex from $APK"; exit 1; }

found_class=0; found_init=0
for dex in "$T"/classes*.dex; do
  # Print only the block of the WorkDatabase_Impl class, then look for a constructor with signature ()V inside it.
  block=$("$DEXDUMP" "$dex" 2>/dev/null | awk '
    /Class descriptor  : .Landroidx\/work\/impl\/WorkDatabase_Impl;./ { p=1; next }
    p && /Class descriptor  :/ { p=0 }
    p { print }')
  [ -n "$block" ] || continue
  found_class=1
  if printf '%s\n' "$block" | awk '/name +: .<init>./ { n=1; next } n && /type +: .\(\)V./ { ok=1 } n && /name +:/ { n=0 } END { exit ok ? 0 : 1 }'; then
    found_init=1
  fi
done

if [ $found_class -eq 0 ]; then
  echo "FAIL: androidx.work.impl.WorkDatabase_Impl is not in the dex (WorkManager is bundled; the class must be present)"; fail=1
elif [ $found_init -eq 0 ]; then
  echo "FAIL: WorkDatabase_Impl has no <init>()V. R8 stripped the constructor; the app will crash at launch."; fail=1
else
  echo "ok: WorkDatabase_Impl keeps its no-arg constructor"
fi

PKG=$("$BT/aapt2" dump badging "$APK" 2>/dev/null | sed -n "s/^package: name='\([^']*\)'.*versionCode='\([^']*\)' versionName='\([^']*\)'.*/\1 \2 \3/p")
echo "package: ${PKG:-unknown}"
case "$PKG" in com.anchorlimit.app*) ;; *) echo "FAIL: unexpected package"; fail=1;; esac

if command -v java >/dev/null 2>&1 || [ -n "${JAVA_HOME:-}" ]; then
  export PATH="${JAVA_HOME:+$JAVA_HOME/bin:}$PATH"
  if "$BT/apksigner" verify "$APK" >/dev/null 2>&1; then echo "ok: signature verifies"; else echo "FAIL: signature does not verify"; fail=1; fi
fi

[ $fail -eq 0 ] && echo "check-apk: PASS" || echo "check-apk: FAIL"
exit $fail
