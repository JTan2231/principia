#!/bin/bash
set -euo pipefail

if git symbolic-ref -q HEAD >/dev/null; then
    echo 'Compose requires a detached HEAD.' >&2
    exit 1
fi

members=$(jq -er '.inputs.batch.members[].commit' "$TELETE_CONTEXT")
while IFS= read -r member; do
    # After repair, Git skips members already in the current commit's history.
    git -c core.hooksPath=/dev/null -c commit.gpgSign=false \
        -c user.name=Telete -c user.email=telete@localhost \
        merge --ff --no-edit -- "$member"
done <<< "$members"

git diff --quiet HEAD --
output=$(jq -er '.outputs.directory' "$TELETE_CONTEXT")
git rev-parse HEAD > "$output/commit"
