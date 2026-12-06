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

thread=
codex=
primary=
case "${1:-}:${2:-}" in
    submit:* | --json:submit) thread=${CODEX_THREAD_ID:-} ;;
esac
if [ -n "$thread" ]; then
    codex=${CODEX_APP_RUNTIME_CLI_PATH:-}
    if [ ! -x "$codex" ]; then
        codex=$(command -v codex || :)
    fi
    if [ -n "$codex" ]; then
        case "$codex" in
            /*) ;;
            *) codex=$(pwd -P)/$codex ;;
        esac
        for arg; do
            case "$arg" in
                --follow) thread=; break ;;
                --) break ;;
            esac
        done
        if [ -n "$thread" ] &&
            "$codex" queue --help 2>/dev/null | grep -q '^[[:space:]]*--resume'; then
            primary=$(git -C "$repo" worktree list --porcelain | sed -n '1s/^worktree //p')
        fi
    fi
fi

# Keep both hooks available after the submitting worktree is removed.
jq --arg repo "$repo" --arg state "$git_dir/telete-state" \
    --argjson check_only "$check_only" --arg codex "$codex" \
    --arg thread "$thread" --arg primary "$primary" \
    --rawfile wake "$repo/ci/wake.sh" --rawfile repair "$repo/ci/repair.sh" '
    .repo = $repo | .state = $state
    | if $check_only then del(.deploy, .integration) else . end
    | if $codex == "" then . else .repair = {
        program: "/bin/sh",
        args: ["-c", $repair, "principia-repair", $codex],
        timeout_seconds: 900
    } end
    | if $primary == "" then . else .wake = {
        program: "/bin/sh",
        args: ["-c", $wake, "principia-wake", $codex, $thread, $primary]
    } end
' "$repo/ci/workflow.json" > "$config"
telete --config "$config" "$@"
