# Ashtray files and recovery

## Store locations

Principia selects the store from the [profile](../../../src/docs/runtime.md#profile)
and the chat’s project ID. The project hash is the full SHA-256 digest
of that ID in lowercase hexadecimal. The store stays the same when work
moves to a CI worktree.

| Caller | Store directory |
| --- | --- |
| Principia project chat | `<profile>/ashtray/<project hash>/` |
| Principia chat without a project | `<profile>/ashtray/workspace/` |
| Standalone CLI or MCP server | `~/.ashtray/` by default, or the absolute directory supplied with `--store PATH` |

Each store contains drafts at `<name>.json` and observation matrices at
`observations/<name>.json`. Principia keeps the files after chat deletion.
It maintains [chat metadata](../../../src/docs/ashtray.md#stored-drafts)
separately. The standalone tools change only the Ashtray files.

## Find a Principia store

1. [Set up the CLI](commands.md#start-the-cli).
2. Select the profile directory that contains `codex`. Replace `dev` in
   this example if you use a different profile.
3. Find a known draft or matrix in the file list.

   ```sh
   profile="$HOME/Library/Application Support/dev.principia.chat/dev"
   find "$profile/ashtray" -type f -name '*.json'
   ```

4. Copy the directory name directly after `ashtray/` in the file path.
5. Replace `PROJECT_HASH` below with that name. Use `workspace` for a
   chat without a project.
6. Inspect the records in that store.

   ```sh
   store="$profile/ashtray/PROJECT_HASH"
   ashtray --store "$store" draft list
   ashtray --store "$store" observation list
   ashtray --store "$store" search --edge ledger
   ```

## File access

Ashtray creates private directories and files on the first write.
Each directory has a separate `.lock` file. Writers take an exclusive
lock for the complete operation. A list takes a shared lock when the lock
file exists. Reading a restored store works without creating files.
Lists include regular JSON files with valid names.

Ashtray writes and synchronizes a temporary file in the same directory
before it publishes a complete file. Create and rename require an unused
destination. An edit replaces the file after validation. Ashtray writes
sorted systems and layers, two-space indentation, and a final LF on edits.
It omits empty references from edited files.

## Restore a complete file

1. Select the destination store. For Principia, [set `store`](#find-a-principia-store).
2. Back up the current file.
3. Check the [names and text](commands.md) in the replacement.
4. Supply UTF-8 JSON to `draft set` or `observation set`. Use a single
   argument or pass `--json -` to read standard input.
5. Read the saved record with `draft show` or `observation show`.

For example, set `name` to the saved draft name. Set `backup` to the
directory that contains the original JSON file.

```sh
ashtray --store "$store" draft set "$name" --json - < "$backup/$name.json"
ashtray --store "$store" draft show "$name"
```

A valid replacement can restore a damaged file. Ashtray saves the supplied
JSON bytes. An invalid replacement leaves the previous file in place.
Use the same procedure with a backup to recover a deleted record. Use a
new name to keep both versions. To import an earlier standalone draft,
supply its `~/.ashtray/<name>.json` file as standard input.

## Draft format

```sh
ashtray draft set billing --json - <<'JSON'
{
  "systems": ["ledger"],
  "layers": ["technical"],
  "changes": [
    {
      "id": 4,
      "pair": ["ledger", "ledger"],
      "kind": "addition",
      "layer": "technical",
      "text": "Record the currency.",
      "references": "ledger/export.ts"
    }
  ],
  "next_change_id": 8
}
JSON
```

Supply at least one unique layer name. Give each change a declared layer
and a supported kind. Store the objective in `text`. A missing `references`
field means an empty string. To read a legacy draft, Ashtray assigns
`main` when the document omits `layers` and all changes omit `layer`.
The next edit writes the layer fields.

## Observation format

```sh
ashtray observation set commerce --json - <<'JSON'
{
  "systems": ["checkout", "payments"],
  "connections": [
    {
      "id": 2,
      "pair": ["checkout", "payments"],
      "description": "Checkout sends a request to Payments."
    }
  ],
  "next_connection_id": 3
}
JSON
```

## Shared field rules

Use only the fields shown for each format. Supply each field once.
Supply exactly two declared system names in ascending order for each
`pair`. A repeated name selects the diagonal.

Use positive unsigned 64-bit JSON integers for IDs and the next counter.
The maximum is `18446744073709551615`. Each ID must be unique in the file
and less than the counter. Gaps are valid. An addition uses the counter
and increments it. When the counter reaches its maximum, use another
matrix for new entries.

## Resolve a save conflict

1. Read the diagnostic and check the destination name and directory access.
2. Move a conflicting file to an unused name, or restore the expected bytes
   from a backup.
3. Retry the operation. For a Principia chat, use the [desktop save
   controls](../../../src/docs/ashtray.md#recover-a-draft-save).

For an incomplete search, correct each reported read error. Repeat the
search to get the complete results.
