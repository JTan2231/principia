#!/bin/bash
set -euo pipefail

repo=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd -P)
cd "$repo"

if [[ -n ${TELETE_CONTEXT:-} ]]; then
    commit=$(git rev-parse HEAD)
    built_commit=build/.principia-ci-commit
    # Telete can reuse the submitted commit or compose a new release candidate.
    if [[ ${1:-} == --prepare-installation && -f $built_commit &&
        $(cat "$built_commit") == "$commit" && -d build/dev-macos-arm64/Principia-dev.app ]]; then
        exit 0
    fi
    rm -f -- "$built_commit"
fi

shellcheck ci.sh ci/*.sh scripts/*.sh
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
if [[ -n ${TELETE_CONTEXT:-} && ${1:-} != --prepare-installation ]]; then
    base=$(git merge-base "$commit" refs/heads/master)
    if [[ $base == "$commit" ]]; then
        base=$(git rev-parse --verify --quiet "$commit^" || git hash-object -t tree /dev/null)
    fi
    if git diff --quiet --no-ext-diff --no-renames "$base" "$commit" -- tools/search/ tools/active-jobs/ \
        src/filesystem/read.ts src/profile/ src/shared/active-jobs.ts src/shared/telete-dashboard.ts; then
        printf '%s\n' 'Skip the tool checks. No changes to the tool sources or shared interfaces.'
    elif [[ $? == 1 ]]; then
        bun run check:search
    else
        exit 1
    fi
fi

bun run desktop:prepare
bun run lint
bun run typecheck

if [[ -n ${TELETE_CONTEXT:-} ]]; then
    ci_cache=${PRINCIPIA_CI_CACHE:-$HOME/Library/Caches/Principia/ci}
    if [[ $ci_cache != /* ]]; then
        printf '%s\n' 'Set PRINCIPIA_CI_CACHE to an absolute path.' >&2
        exit 1
    fi
    (umask 077; mkdir -p "$ci_cache")
    ci_cache=$(cd -- "$ci_cache" && pwd -P)
    # Keep native packages across jobs and invalidate them when their inputs change.
    package_key=$(git rev-parse HEAD:scripts/prepare-codex.ts HEAD:src/main/pin.ts HEAD:src/main/private-json.ts \
        HEAD:src/filesystem/directories.ts HEAD:src/filesystem/read.ts HEAD:src/filesystem/write.ts HEAD:tsconfig.json \
        HEAD:legal/codex HEAD:legal/ripgrep | git hash-object --stdin)
    package_root=$ci_cache/codex/$package_key
    PRINCIPIA_CODEX_BUILD_DIR="$package_root" bun run codex:prepare

    telete_key=$(git rev-parse HEAD:scripts/telete-commit HEAD:scripts/prepare-tools.sh \
        HEAD:scripts/telete-notices.sh HEAD:scripts/verify-telete.sh \
        HEAD:scripts/telete-source/base HEAD:scripts/telete-source/managed-ci.bundle | git hash-object --stdin)
    telete_root=$ci_cache/telete/$telete_key
    ./scripts/prepare-tools.sh --telete "$telete_root"

    # Give the packager its usual workspace paths. On APFS this clones the files.
    mkdir -p .local
    rm -rf .local/codex .local/telete
    cp -cR "$package_root/codex" .local/codex
    cp -cR "$telete_root/telete" .local/telete
else
    bun run codex:prepare
    bun run telete:prepare
fi

bun run build
if [[ -n ${TELETE_CONTEXT:-} ]]; then
    printf '%s\n' "$commit" > "$built_commit"
fi
