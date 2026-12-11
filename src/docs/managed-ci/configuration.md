# Configure managed CI for a project

Add a Git checkout as a [project folder](../conversations.md#project-folders).
Start the draft in that project. Put `principia-ci.json` at the root of the
Git worktree to offer named workflows during approval.

If `principia-ci.json` is absent, Principia looks for `telete.json` at the
worktree root. It offers **Check and deploy** if the file has a `deploy`
object. Otherwise, it offers **Check**.

## Edit a Telete configuration

1. Select the [project in a new tab](../conversations.md#project-folders).
2. Select **Project configuration**. The **Telete** tab opens.
3. Select a configuration file. Use the workflow labels to identify which
   scopes use that file. For an unconfigured Git project, select `telete.json`
   to create it.
4. Edit the fields. Open the JSON source to edit the file directly or correct
   invalid JSON.
5. Select **Save and commit** to make a local commit for this file without
   starting CI. Read the commit ID in the editor.

Use a regular file in the project worktree for the configuration. Use a
checkout in the same Git repository for `repo`. Telete resolves relative
`repo` and `state` paths from the configuration file's directory.

If the editor reports a Git conflict, copy your edits before you reload the
file. Resolve the conflict in the project checkout. Open the configuration
again and apply your edits.

### Run CI with the editor values

1. Select **Dry run** to check the current editor values before you commit.
2. Review the source commit, stage result, and command output. Repeat the dry
   run after you edit the configuration.

Telete validates the configuration and runs the configured `analyze` and
`check` commands. It uses the configured checkout's HEAD in a temporary
checkout. The draft supplies the configuration values for Telete. Repository
files come from the displayed commit.

The dry run uses a private runtime. It skips scope hooks, fixes, repairs,
release checks, preparation, integration, deployment, and wake hooks.
Telete runs analysis and check commands with your user permissions.

## Define a workflow

For example, use this `principia-ci.json` in a project with a
`ci/check-only.json` Telete configuration.

```json
{
  "scopes": {
    "check": {
      "label": "Check and build",
      "config": "ci/check-only.json",
      "endpoint": "check"
    }
  }
}
```

Declare one to 16 workflows in `scopes`. Use a scope ID of one to 64
characters. Start it with a lowercase ASCII letter or digit. Use lowercase
ASCII letters, digits, underscores, and hyphens for the remaining characters.

- Set `label` to a name for the approval menu. Use at most 120 UTF-16 code
  units and include at least one character other than whitespace.
- Set `config` to a worktree-relative path to a Telete JSON file inside the
  worktree.
- Set `endpoint` to `check`, `installation`, or `deployment`. Omit `deploy`
  for `check`. Include a `deploy` object for `installation` or `deployment`.
  See the [workflow endpoints](README.md#workflow-endpoints).
- Set `worktreeParent` to the directory for new development worktrees. Use
  an absolute path or a path relative to the selected worktree root. Select
  an existing directory. The default is the parent of the selected worktree.
- Set `cleanup` to `true` to enable [worktree cleanup](operation.md#keep-job-data-and-worktrees)
  after a successful job. It defaults to `false`.
- Set `preflight` and `prepare` to executable files inside the worktree.
  Use worktree-relative paths. Both hooks are optional.

Set `repo` and `state` in the Telete configuration. Set `repo` to a checkout
in the same Git repository as the project. Set `state` to the Telete state
directory. Relative paths resolve from the directory of the configuration
file. See `man telete` for Telete configuration and queue rules.

Approving a workflow authorizes its hooks and Telete commands. Principia
checks the scope, configuration file, and hook files at approval and again
before preparation. Review the workflow again if the approval reports a
change. Keep these files at their approved versions through preparation.

## Set preflight prerequisites

Use `preflight` to check prerequisites such as a mounted volume. Principia
runs the hook from the selected worktree root before it creates the
development worktree. It passes these arguments in order.

| Position | Argument |
| --- | --- |
| 1 | Scope ID |
| 2 | Absolute path to the selected configuration |
| 3 | Absolute path to the development worktree parent |

Exit with status zero within 30 seconds to continue. Write diagnostics to
standard error and exit with a nonzero status to stop approval.

## Prepare the committed revision

Use `prepare` to select the effective configuration for the implementation
commit. If you omit the hook, Principia uses the selected configuration.
Principia runs the hook from the selected worktree root after it verifies the
commit. It passes these arguments in order.

| Position | Argument |
| --- | --- |
| 1 | Scope ID |
| 2 | Full implementation commit SHA |
| 3 | Absolute path to the development worktree |
| 4 | Absolute path to the selected configuration |
| 5 | Full base commit SHA |

Write one JSON object to standard output. Exit with status zero within 60
seconds. Write diagnostics to standard error.

- Return `{"skip":"reason"}` to skip CI. Use a nonempty reason. Principia
  records the first 2,048 characters.
- Return `{"config":{...}}` to supply an inline configuration. Relative
  `repo` and `state` paths resolve from the selected configuration's directory.
- Return `{"config":"path"}` to select another configuration file. A relative
  file path resolves from the selected worktree root. Relative `repo` and
  `state` paths resolve from the directory of the returned file.

Use the approved endpoint and the same Git repository in the effective
configuration. Leave the development worktree clean at the implementation
commit.

Add an `env` object to a `config` response to set environment variables for
Principia's Telete commands. Start each variable name with an ASCII letter
or underscore. Use ASCII letters, digits, and underscores for the remaining
characters. Leave names that start with `TELETE_` to Telete. Use string values
without NUL characters. Set values needed by a workflow command in that
command's Telete `env` object so they apply to a worker that is already running.

See the [Principia repository descriptor](../../../principia-ci.json) for
the check and installation workflows in this repository.
