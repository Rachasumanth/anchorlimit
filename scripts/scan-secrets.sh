#!/usr/bin/env bash
# Fails if API keys or token-shaped secrets appear in the repo or the compiled APK.
set -u
ROOT=$(cd "$(dirname "$0")/.." && pwd)
PAT='CG-[A-Za-z0-9]{20,}|jup_[0-9a-f]{20,}|cfut_[A-Za-z0-9]{20,}|cfk_[A-Za-z0-9]{20,}|x-cg-pro-api-key: *[A-Za-z0-9-]{10,}'
bad=0
# Exact-value check: runs only when ANCHORLIMIT_ENV_FILE points at the proxy env file. The real key values must then
# not appear anywhere (values are never printed).
VALS=()
ENVF="${ANCHORLIMIT_ENV_FILE:-}"
if [ -z "$ENVF" ]; then
  echo "note: ANCHORLIMIT_ENV_FILE is not set; exact-value checks skipped (pattern checks still run)"
elif [ ! -f "$ENVF" ]; then
  echo "note: ANCHORLIMIT_ENV_FILE does not point to a file; exact-value checks skipped"
else
  while IFS='=' read -r k v; do
    v=${v%\"}; v=${v#\"}
    case "$k" in *KEY*|*TOKEN*|*SECRET*) [ ${#v} -ge 12 ] && VALS+=("$v");; esac
  done < "$ENVF"
fi
exact() { # $1 = dir ; prints file names only
  local hit=1
  for v in "${VALS[@]:-}"; do [ -n "$v" ] && grep -rIaF -l --exclude-dir=node_modules --exclude-dir=android --exclude-dir=dist --exclude-dir=.git -- "$v" "$1" 2>/dev/null && hit=0; done
  return $hit
}
echo "== repo"
if grep -rIE "$PAT" "$ROOT" --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=android --exclude-dir=dist --exclude-dir=dist-apk --exclude-dir=.wrangler -l; then bad=1; else echo "clean (patterns)"; fi
if exact "$ROOT"; then bad=1; elif [ ${#VALS[@]} -eq 0 ]; then echo "exact values: skipped (none loaded)"; else echo "clean (exact values: ${#VALS[@]} checked)"; fi
echo "== git history"
HIST=$(git -C "$ROOT" log -p --all 2>/dev/null)
if printf '%s' "$HIST" | grep -aE "$PAT" >/dev/null; then echo "pattern found in git history"; bad=1; else echo "clean (patterns)"; fi
for v in "${VALS[@]:-}"; do [ -n "$v" ] && printf '%s' "$HIST" | grep -aF -- "$v" >/dev/null && { echo "exact secret value found in git history"; bad=1; }; done
APK="$ROOT/dist-apk/anchorlimit.apk"
if [ -f "$APK" ]; then
  echo "== apk"
  T=$(mktemp -d); unzip -qo "$APK" -d "$T"
  if grep -rIaE "$PAT" "$T" -l; then bad=1; else echo "clean (patterns)"; fi
  if exact "$T"; then bad=1; else echo "clean (exact values)"; fi
  if grep -raE "x-cg-pro-api-key|x-api-key" "$T" -l; then echo "header name found in APK"; bad=1; fi
  rm -rf "$T"
fi
exit $bad
