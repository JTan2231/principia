#!/bin/sh
set -eu

scope=$1
config=$4
case "$scope" in
    install|check) ;;
    *) printf '%s\n' 'Select install or check.' >&2; exit 1 ;;
esac
repo=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd -P)
git_dir=$(git -C "$repo" rev-parse --path-format=absolute --git-common-dir)
git_dir=$(CDPATH='' cd -- "$git_dir" && pwd -P)
jq --arg repo "$repo" --arg state "$git_dir/telete-state" \
    '{config: (.repo = $repo | .state = $state)}' "$config"
