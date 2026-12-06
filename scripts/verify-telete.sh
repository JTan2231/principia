#!/bin/sh
set -eu

repo=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd -P)
package=${1:-"$repo/.local/telete"}
commit=$(cat "$repo/scripts/telete-commit")
binary=$package/bin/telete
if [ ! -f "$binary" ] || [ -L "$binary" ] || [ ! -x "$binary" ] ||
    [ ! -f "$package/man/man1/telete.1" ] || [ ! -s "$package/licenses/crates.json" ]; then
    printf 'Incomplete Telete package at %s. Run bun run telete:prepare.\n' "$package" >&2
    exit 1
fi
digest=$(/usr/bin/shasum -a 256 "$binary" | cut -d ' ' -f 1)
if ! jq -e --arg commit "$commit" --arg sha256 "$digest" '
    .commit == $commit and .target == "aarch64-apple-darwin" and .sha256 == $sha256
' "$package/manifest.json" > /dev/null; then
    printf 'Telete package at %s failed manifest verification for commit %s. Run bun run telete:prepare.\n' \
        "$package" "$commit" >&2
    exit 1
fi
/usr/bin/lipo -verify_arch arm64 "$binary"
/usr/bin/codesign --verify --strict "$binary"
