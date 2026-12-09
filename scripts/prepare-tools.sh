#!/bin/sh
set -eu

usage() {
    printf '%s\n' 'Usage: prepare-tools.sh [OUTPUT_ROOT]' \
        '       prepare-tools.sh --telete [BUILD_DIR]' \
        'Build and ad hoc sign Ashtray and Telete for Apple silicon.' \
        'Write both executables to a new directory under OUTPUT_ROOT (default: .local/tools).' \
        'Set ASHTRAY_REF or TELETE_REF to select a Git ref for the two-tool build.' \
        'Use --telete to prepare the pinned Telete package under BUILD_DIR (default: .local).'
}

telete_only=false
case "${1:-}" in
    -h|--help) usage; exit 0 ;;
    --telete) telete_only=true; shift ;;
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
if [ "$telete_only" = true ]; then
    output_root=${1:-$repo/.local}
else
    output_root=${1:-$repo/.local/tools}
fi
mkdir -p -- "$output_root"
output_root=$(CDPATH='' cd -- "$output_root" && pwd -P)
if [ "$telete_only" = true ] && "$repo/scripts/verify-telete.sh" "$output_root/telete" 2>/dev/null; then
    printf 'Verified pinned Telete at %s/telete\n' "$output_root"
    exit 0
fi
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
    if [ "$telete_only" = true ]; then
        source=${PRINCIPIA_TELETE_SOURCE:-https://github.com/JTan2231/telete.git}
        if [ -z "${PRINCIPIA_TELETE_SOURCE:-}" ] &&
            git -C "$HOME/rust/telete" cat-file -e "$ref^{commit}" 2>/dev/null; then
            source=$HOME/rust/telete
        fi
        git init -q "$workspace/$tool"
        if [ -n "${PRINCIPIA_TELETE_SOURCE:-}" ] || [ "$source" = "$HOME/rust/telete" ]; then
            git -C "$workspace/$tool" fetch --quiet --no-tags -- "$source" "$ref"
        else
            base=$(cat "$repo/scripts/telete-source/base")
            if git -C "$HOME/rust/telete" cat-file -e "$base^{commit}" 2>/dev/null; then
                source=$HOME/rust/telete
            fi
            git -C "$workspace/$tool" fetch --quiet --no-tags -- "$source" "$base"
            git -C "$workspace/$tool" fetch --quiet --no-tags -- \
                "$repo/scripts/telete-source/managed-ci.bundle" refs/heads/telete-managed-principia
        fi
    else
        git clone "https://github.com/jtan2231/$tool.git" "$workspace/$tool"
    fi
    cd "$workspace/$tool"
    commit=$(git rev-parse --verify --end-of-options "$ref^{commit}")
    git -c advice.detachedHead=false checkout --quiet --detach "$commit"
    printf 'Building %s from %s.\n' "$tool" "$commit"

    "$cargo" build --release --locked --bin "$tool" --target "$target" --target-dir "$workspace/$tool/target"
    binary=$workspace/bin/$tool
    install -m 755 "$workspace/$tool/target/$target/release/$tool" "$binary"
    lipo -verify_arch arm64 "$binary"
    codesign --force --sign - "$binary"
    codesign --verify --strict "$binary"
)

if [ "$telete_only" = true ]; then
    commit=$(cat "$repo/scripts/telete-commit")
    case "$commit" in
        *[!0-9a-f]*|'') printf '%s\n' 'Invalid Telete source pin.' >&2; exit 1 ;;
    esac
    if [ "${#commit}" -ne 40 ]; then
        printf '%s\n' 'Expected a full Telete commit ID.' >&2
        exit 1
    fi
    build_tool telete "$commit"
    package=$workspace/package
    mkdir -p "$package/licenses" "$package/man/man1"
    mv "$workspace/bin" "$package/bin"
    install -m 644 "$workspace/telete/docs/telete.1" "$package/man/man1/telete.1"
    (
        cd "$workspace/telete"
        "$cargo" metadata --format-version 1 --locked --filter-platform "$target" > "$workspace/metadata.json"
    )
    "$repo/scripts/telete-notices.sh" "$workspace/metadata.json" "$package/licenses"
    digest=$(/usr/bin/shasum -a 256 "$package/bin/telete" | cut -d ' ' -f 1)
    jq -n --arg commit "$commit" --arg target "$target" --arg sha256 "$digest" \
        '{$commit, $target, $sha256}' > "$package/manifest.json"
    "$repo/scripts/verify-telete.sh" "$package"
    destination=$output_root/telete
    if [ -e "$destination" ]; then
        mv -- "$destination" "$workspace/previous"
    fi
    if ! mv -- "$package" "$destination"; then
        if [ -d "$workspace/previous" ]; then
            mv -- "$workspace/previous" "$destination"
        fi
        exit 1
    fi
    printf 'Prepared pinned Telete at %s\n' "$destination"
    exit 0
fi

build_tool ashtray "${ASHTRAY_REF:-HEAD}"
build_tool telete "${TELETE_REF:-HEAD}"

output=$(mktemp -d "$output_root/bundle.XXXXXXXX")
mv "$workspace/bin" "$output/bin"
printf 'Signed binaries are in %s/bin\n' "$output"
