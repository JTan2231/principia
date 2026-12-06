# Principia instructions

Keep the workflow simple.

## Documentation

Keep documentation with the system or subsystem that owns its rules. Keep the
root README to purpose, CI examples, and documentation links. Give each system
README a purpose, a small example, and links to the detailed rules.

Keep each full explanation in one owning document. State required behavior,
supported limits, procedures, and recovery in positive terms. Start procedure
steps with an action verb.

Use the ASD-STE100 Issue 9 house style. Use short, active sentences and one
subject per paragraph. Preserve meaning, technical terms, interface labels,
commands, and field names. Preserve third-party legal text exactly.

## Implementation

End your turn after you finish the implementation and report the result.

For **Approve with CI**, commit your changes in the worktree that Principia
creates. Leave the worktree in place at the implementation commit. Principia
requires a clean worktree with no staged changes, unstaged changes, or
untracked files. Files that Git ignores can remain.

Principia starts the selected CI workflow automatically after the
implementation turn ends.

## Tests

Keep Principia free of automated tests, including unit tests and browser tests.
Do not add or run smoke tests.
