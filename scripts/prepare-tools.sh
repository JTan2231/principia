#!/bin/sh
set -eu

usage() {
    printf '%s\n' 'Usage: prepare-tools.sh [OUTPUT_ROOT]' \
        'Build and ad hoc sign Ashtray and Telete for Apple silicon.' \
        'Write both executables to a new directory under OUTPUT_ROOT (default: .local/tools).' \
        'Set ASHTRAY_REF or TELETE_REF to select a Git ref or commit. Each defaults to upstream HEAD.'
}

case "${1:-}" in
    -h|--help) usage; exit 0 ;;
esac
if [ "$#" -gt 1 ]; then
    usage >&2
    exit 2
fi
if [ "$(uname -s)" != Darwin ] || [ "$(uname -m)" != arm64 ]; then
    printf '%s\n' 'Run this script on an Apple silicon Mac.' >&2
    exit 1
fi

cargo=$(command -v cargo || :)
if [ -z "$cargo" ]; then
    cargo=$HOME/.cargo/bin/cargo
fi
if [ ! -x "$cargo" ]; then
    printf '%s\n' 'Install Rust with Rustup and put cargo on PATH.' >&2
    exit 1
fi

repo=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd -P)
output_root=${1:-$repo/.local/tools}
mkdir -p -- "$output_root"
output_root=$(CDPATH='' cd -- "$output_root" && pwd -P)
workspace=$(mktemp -d "$output_root/.prepare.XXXXXXXX")
output=
cleanup() {
    rm -rf -- "$workspace"
    if [ -n "$output" ]; then
        rmdir -- "$output" 2>/dev/null || :
    fi
}
trap cleanup 0
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

target=aarch64-apple-darwin
mkdir "$workspace/bin"

build_tool() (
    tool=$1
    ref=$2
    git clone "https://github.com/jtan2231/$tool.git" "$workspace/$tool"
    cd "$workspace/$tool"
    commit=$(git rev-parse --verify --end-of-options "$ref^{commit}")
    git checkout --detach "$commit"
    printf 'Building %s from %s.\n' "$tool" "$commit"

    "$cargo" build --release --locked --bin "$tool" --target "$target" --target-dir "$workspace/$tool/target"
    binary=$workspace/bin/$tool
    install -m 755 "$workspace/$tool/target/$target/release/$tool" "$binary"
    lipo -verify_arch arm64 "$binary"
    codesign --force --sign - "$binary"
    codesign --verify --strict "$binary"
)

build_tool ashtray "${ASHTRAY_REF:-HEAD}"
build_tool telete "${TELETE_REF:-HEAD}"

output=$(mktemp -d "$output_root/bundle.XXXXXXXX")
mv "$workspace/bin" "$output/bin"
printf 'Signed binaries are in %s/bin\n' "$output"
