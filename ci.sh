#!/bin/sh
set -eu

repo=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd -P)
check_only=false
if [ "${1:-}" = --check-only ]; then
    check_only=true
    shift
fi

# Bind the queue to a location shared by the primary checkout and all worktrees.
git_dir=$(git -C "$repo" rev-parse --path-format=absolute --git-common-dir)
git_dir=$(CDPATH='' cd -- "$git_dir" && pwd -P)
config=$(mktemp "${TMPDIR:-/tmp}/principia-ci-config.XXXXXX")
trap 'rm -f "$config"' 0
trap 'exit 130' INT
trap 'exit 1' HUP TERM
jq --arg repo "$repo" --arg state "$git_dir/telete-state" --argjson check_only "$check_only" '
    .repo = $repo | .state = $state |
    if $check_only then del(.deploy, .integration) else . end
' "$repo/ci/workflow.json" > "$config"
telete --config "$config" "$@"
