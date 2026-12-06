#!/bin/sh
set -eu

metadata=$1
notices=$2
jq '[.packages[] | {name, version, license, license_file, repository}]' "$metadata" > "$notices/crates.json"
tab=$(printf '\t')
jq -r '.packages[] | [.name, .version, .manifest_path] | @tsv' "$metadata" |
while IFS="$tab" read -r name version manifest; do
    source=$(dirname -- "$manifest")
    target=$notices/$name-$version
    mkdir -p "$target"
    for file in "$source"/LICENSE* "$source"/LICENCE* "$source"/NOTICE* \
        "$source"/COPYING* "$source"/UNLICENSE* "$source"/COPYRIGHT*; do
        if [ -f "$file" ]; then
            cp -- "$file" "$target/"
        fi
    done
    case "$name" in
        telete)
            # Preserve the pinned source's SPDX declaration.
            cp -- "$manifest" "$target/Cargo.toml"
            ;;
        libgit2-sys)
            mkdir "$target/libgit2" "$target/llhttp"
            cp -- "$source/libgit2/COPYING" "$source/libgit2/AUTHORS" "$target/libgit2/"
            cp -- "$source/libgit2/deps/llhttp/LICENSE-MIT" "$target/llhttp/"
            ;;
        libsqlite3-sys)
            # The public-domain dedication is at the start of the amalgamation.
            sed -n '/Begin file sqliteInt\.h/,/^[[:space:]]*\*\//p' "$source/sqlite3/sqlite3.c" > "$target/SQLite-NOTICE.txt"
            ;;
        libz-sys)
            mkdir "$target/zlib"
            cp -- "$source/src/zlib/LICENSE" "$target/zlib/"
            ;;
    esac
    rmdir "$target" 2>/dev/null || :
done
