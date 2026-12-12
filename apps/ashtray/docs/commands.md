# Ashtray commands

## Start the CLI

Use `bun apps/ashtray/cli/index.ts` from the repository root. Use an
absolute path to that file from another directory. The root package also
provides `bun run ashtray`.

For the installed app, define this function in your shell. It uses the Bun
runtime in the signed app. Adjust the app path for a custom installation.

```sh
ashtray() {
    local contents="$HOME/Applications/Principia.app/Contents"
    "$contents/MacOS/bun" --no-env-file "$contents/Resources/app/ashtray/cli/index.ts" "$@"
}
```

Put `--store PATH` before the command to select a [store](storage.md).
Supply an absolute directory path. Quote paths that contain spaces.
Omit the option to use `~/.ashtray`.

```sh
ashtray --store "$HOME/Records/billing" draft list
```

Use `ashtray --help` or `ashtray help` for the command list. Append
`--help` to a command for details. Use `ashtray --version` for the
compatibility version. The short options are `-h` and `-V`.

Ashtray follows the Ashtray 0.1.8 command and file formats at commit
`2b7f77a4c7d0de3fc7b6ca98fc2abb0569416d32`. Each command below starts
with `ashtray`. Brackets mark optional arguments. Quote text that contains
spaces. Use `--` before a positional argument that starts with a hyphen.

## Manage a draft or an observation

Replace `TYPE` with `draft` or `observation`.

| Command | Result |
| --- | --- |
| `TYPE create NAME` | Create an empty matrix with an unused name. A draft starts with the layer `main`. |
| `TYPE list` | List the saved names in ascending order. |
| `TYPE set NAME --json JSON` | Validate and save a complete [document](storage.md). Use `-` for standard input. |
| `TYPE rename NAME NEW` | Move the file to an unused name of the same type. |
| `TYPE delete NAME` | Delete the file and all its entries. |
| `draft show NAME [--pair SYSTEM_A SYSTEM_B] [--layer LAYER]` | Show the whole draft, a pair, a layer, or a pair in one layer. |
| `observation show NAME [--pair SYSTEM_A SYSTEM_B]` | Show the whole observation or a pair. |

Use 1 to 64 lowercase ASCII letters, digits, hyphens, or underscores for a
record, system, or layer name. Start with a letter or digit. Drafts and
observations have separate names. Each matrix has its own systems and IDs.

## Manage systems and layers

Replace `AXIS` with `system` for draft systems, `layer` for draft layers,
or `observation system` for observation systems. Supply the record name as
`MATRIX`.

| Command | Result |
| --- | --- |
| `AXIS add MATRIX NAME` | Add an unused system or layer. |
| `AXIS list MATRIX` | List the names in ascending order. |
| `AXIS rename MATRIX OLD NEW` | Update the name and all related entries. |
| `AXIS delete MATRIX NAME` | Remove an empty system or layer. Keep at least one layer in a draft. |

Both axes use the same systems. Each pair accepts multiple entries.
Either endpoint order selects the same pair. Supply the same name twice to
select a diagonal cell. Move or delete entries before you delete a system
or layer that they use.

## Propose changes

```text
change add DRAFT SYSTEM_A SYSTEM_B KIND [--layer LAYER] [--references TEXT] OBJECTIVE
change edit DRAFT ID [--objective TEXT] [--references TEXT] [--kind KIND] [--pair SYSTEM_A SYSTEM_B] [--layer LAYER]
change delete DRAFT ID
```

Use `removal`, `modification`, or `addition` for `KIND`. Select a layer
when the draft has more than one. A new change uses the only layer when
you omit `--layer`.

Write each objective or observation description on one line. Include a
non-whitespace character. Exclude control characters and Unicode line and
paragraph separators. References can also contain LF line breaks.

Supply at least one option for an edit. Omitted fields keep their values.
Use `--text` as an alias for `--objective`. Set `--references ''` to
clear the references. An edit keeps the ID. Each addition prints the new
ID, starting at `c1`. Deletion leaves the other IDs and next ID unchanged.

```sh
ashtray draft create stock-hold
ashtray system add stock-hold checkout
ashtray system add stock-hold inventory
ashtray layer rename stock-hold main technical
ashtray layer add stock-hold product
ashtray change add stock-hold inventory checkout addition \
    --layer technical --references 'inventory/reservations.ts
POST /inventory/reservations' "Reserve the last unit for ten minutes."
ashtray change add stock-hold checkout inventory addition \
    --layer product "Show the hold timer."
ashtray draft show stock-hold --pair checkout inventory
ashtray change edit stock-hold c2 --objective "Show the time left to pay."
ashtray draft show stock-hold --layer product
```

## Record connections

```text
observation connection add OBSERVATION SYSTEM_A SYSTEM_B DESCRIPTION
observation connection edit OBSERVATION ID [--description DESCRIPTION] [--pair SYSTEM_A SYSTEM_B]
observation connection delete OBSERVATION ID
```

Include the direction in the description when it matters. Supply at least
one field to edit. Each connection keeps its ID when it moves.

```sh
ashtray observation create commerce
ashtray observation system add commerce checkout
ashtray observation system add commerce payments
ashtray observation connection add commerce checkout payments \
    "Checkout sends authorization requests to Payments."
ashtray observation connection add commerce payments checkout \
    "Payments sends settlement notices to Checkout."
ashtray observation show commerce --pair payments checkout
```

## Search the store

```sh
ashtray search
ashtray search --title stock --edge reservations.ts
ashtray search --title '^comm' --edge '\bsettlement\b' --regex
```

Each search reads drafts and observations in the selected [store](storage.md).
Use `--title TEXT` to match part of a saved name.
Use `--edge TEXT` to match a full field before text wraps.
Ashtray checks objectives, nonempty references, and connection descriptions.
Combine the options to select entries in matching records.

Both filters ignore case and treat patterns as literal text by default.
Use `--regex` to apply Rust-style regular expressions to both filters.
The matcher supports character classes, set operations, repetitions,
alternation, groups, anchors, word boundaries, and inline flags
`i m s R U u x`. It uses Unicode 16.0.0 properties and simple case folding.
Use `(?-i:TEXT)` for a case-sensitive group. Use groups and alternatives
in place of look-around and backreferences. An invalid pattern identifies
the affected filter.

A name search includes empty records. Results follow ascending name order.
A draft precedes an observation with the same name. An edge search groups
matching entries by record. Draft hits show IDs and include references
when those references match. A complete search with zero results prints
`No matches.` and succeeds. An incomplete search prints available hits,
identifies the unreadable files or stores, and exits with status 1.

[Principia profile search](../../../tools/search/docs/search.md) finds
chats, linked drafts, and activity in a selected profile.

## Read the output

Overview rows follow ascending pair order. Changes within a pair follow
kind order, then numeric ID order. Removals come first, then modifications,
then additions. Connections in an overview follow numeric ID order.
A draft overview wraps each column at up to 40 display columns. Smaller
terminals reduce the limit. Other output uses up to 80 display columns.

Pair details show IDs and full text. Draft details group changes by kind
and show the layer and references. Empty groups and empty reference blocks
show `(none)`. Observation details use the saved connection order.

Read results on standard output and errors on standard error. Status 0
means success. A closed output pipe also counts as success. For status 1,
correct the reported operation error and retry. For status 2, read the
command usage and correct the arguments.
