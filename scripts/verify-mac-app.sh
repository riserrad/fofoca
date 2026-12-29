#!/usr/bin/env bash
# Verifies the signed and notarized app inside a release DMG. Runs on macOS only.
# Usage: bash scripts/verify-mac-app.sh <path-to.dmg>
set -euo pipefail

MAX_MACOS=13

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

pass() {
  echo "ok: $*"
}

[ "$#" -eq 1 ] && [ -f "$1" ] || fail "expected exactly one DMG, got: $*"

mount_dir=$(mktemp -d)
cleanup() {
  hdiutil detach "$mount_dir" -quiet 2>/dev/null ||
    hdiutil detach "$mount_dir" -force -quiet 2>/dev/null || true
  rmdir "$mount_dir" 2>/dev/null || true
}
trap cleanup EXIT
hdiutil attach "$1" -nobrowse -readonly -noautoopen -mountpoint "$mount_dir" -quiet

app="$mount_dir/Fofoca.app"
exe="$app/Contents/MacOS/Fofoca"
unpacked="$app/Contents/Resources/app.asar.unpacked"
pty="$unpacked/node_modules/node-pty"
[ -x "$exe" ] || fail "Fofoca.app executable not found in the DMG"

# 1. Drag-to-install shortcut
[ -L "$mount_dir/Applications" ] && [ "$(readlink "$mount_dir/Applications")" = "/Applications" ] ||
  fail "DMG has no /Applications link"
pass "/Applications link"

# 2. Signature
codesign --verify --deep --strict --verbose=2 "$app" || fail "codesign verification"
pass "codesign"

# 3. Stapled notarization ticket
xcrun stapler validate "$app" || fail "no stapled notarization ticket"
pass "stapled ticket"

# 4. Gatekeeper
assessment=$(spctl --assess --type execute -vv "$app" 2>&1) || fail "Gatekeeper rejected the app: $assessment"
echo "$assessment"
[[ "$assessment" == *"source=Notarized Developer ID"* ]] || fail "source is not Notarized Developer ID"
pass "Gatekeeper"

# 5. Architecture of the executable and of every unpacked Mach-O
require_arm64() {
  local archs
  archs=$(lipo -archs "$1")
  [ "$archs" = "arm64" ] || fail "$1 is '$archs', expected arm64 only"
}
require_arm64 "$exe"
while IFS= read -r -d '' file; do
  if [[ "$(file -b "$file")" == *Mach-O* ]]; then
    require_arm64 "$file"
  fi
done < <(find "$unpacked" -type f -print0)
pass "arm64 only"

# 6. node-pty binaries built for Electron
[ -f "$pty/build/Release/pty.node" ] || fail "build/Release/pty.node is missing"
[ -x "$pty/build/Release/spawn-helper" ] || fail "build/Release/spawn-helper is missing or not executable"
pass "node-pty binaries"

# 7. No unused or foreign node-pty binaries
[ ! -e "$pty/prebuilds" ] || fail "node-pty prebuilds are in the bundle"
foreign=$(find "$pty" \( -iname '*.exe' -o -iname '*.dll' \) -print)
[ -z "$foreign" ] || fail "Windows binaries in the bundle: $foreign"
pass "no foreign binaries"

# 8. Minimum macOS of what the runner compiled
for file in "$pty/build/Release/pty.node" "$pty/build/Release/spawn-helper"; do
  minos=$(vtool -show-build "$file" | awk '$1 == "minos" || $1 == "version" { print $2; exit }')
  [ -n "$minos" ] || fail "cannot read the minimum macOS of $file"
  major=${minos%%.*}
  minor=$(echo "$minos" | cut -d. -f2)
  if [ "$major" -gt "$MAX_MACOS" ] || { [ "$major" -eq "$MAX_MACOS" ] && [ "${minor:-0}" -gt 0 ]; }; then
    fail "$file requires macOS $minos, newer than $MAX_MACOS.0"
  fi
done
pass "minimum macOS"

# 9. A real PTY from the packaged app. node-pty is required through app.asar, as the app
# does: it rewrites "app.asar" to "app.asar.unpacked" to find spawn-helper.
smoke='
const pty = require(process.argv[1])
const term = pty.spawn("/bin/sh", ["-c", "printf fofoca-pty-ok"], { cwd: "/", env: process.env })
let output = ""
term.onData((data) => { output += data })
term.onExit(({ exitCode }) => {
  setTimeout(() => {
    if (exitCode === 0 && output.includes("fofoca-pty-ok")) process.exit(0)
    console.error("exit code " + exitCode + ", output: " + JSON.stringify(output))
    process.exit(1)
  }, 200)
})
'
# perl provides the timeout: macOS has no `timeout` command.
ELECTRON_RUN_AS_NODE=1 perl -e 'alarm shift; exec @ARGV' 30 \
  "$exe" -e "$smoke" "$app/Contents/Resources/app.asar/node_modules/node-pty" ||
  fail "PTY smoke test"
pass "PTY smoke test"
