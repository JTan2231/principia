#!/bin/bash
set -euo pipefail

repo=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd -P)
cd "$repo"

shellcheck ci.sh ci/*.sh
bun_version=$(jq -er '.packageManager | capture("^bun@(?<version>[0-9]+\\.[0-9]+\\.[0-9]+)$").version' package.json)
if [[ $(bun --version 2>/dev/null || true) != "$bun_version" ]]; then
    hutch_bun_dir=$HOME/.hutch/toolchains/bun/$bun_version/macos-arm64
    export PATH="$hutch_bun_dir:$PATH"
    if [[ $(bun --version 2>/dev/null || true) != "$bun_version" ]]; then
        printf 'Install Bun %s and put it on PATH.\n' "$bun_version" >&2
        exit 1
    fi
fi

bun install --frozen-lockfile
bun run desktop:prepare
bun run typecheck
bun run test

if [[ -n ${TELETE_CONTEXT:-} ]]; then
    ci_cache=${PRINCIPIA_CI_CACHE:-$HOME/Library/Caches/Principia/ci}
    if [[ $ci_cache != /* ]]; then
        printf '%s\n' 'Set PRINCIPIA_CI_CACHE to an absolute path.' >&2
        exit 1
    fi
    (umask 077; mkdir -p "$ci_cache")
    ci_cache=$(cd -- "$ci_cache" && pwd -P)
    # Keep native packages across jobs and invalidate them when their inputs change.
    package_key=$(git rev-parse HEAD:scripts/prepare-codex.ts HEAD:src/main/pin.ts \
        HEAD:legal/codex HEAD:legal/ripgrep | git hash-object --stdin)
    package_root=$ci_cache/codex/$package_key
    PRINCIPIA_CODEX_BUILD_DIR="$package_root" CARGO_TARGET_DIR="$ci_cache/cargo-target" \
        bun run codex:prepare

    # Give the packager its usual workspace paths. On APFS this clones the files.
    mkdir -p .local
    rm -rf .local/codex
    cp -cR "$package_root/codex" .local/codex
else
    bun run codex:prepare
fi

bun run build
