# File ownership index

The owner defines the location, allowed operations and lifetime of a file
family. Use the owner's interface for a change. Pass a thread ID, project
ID, attempt ID or authorized selection to that interface. The owner calls
the [filesystem operations](README.md).

## Device installation

[Device identity](../../tools/devices/identity.ts) creates
`~/.principia/devices/identity.json` once for the OS user. Keep the
private signing key on this device. Rename the device in **Devices**.
Each local profile keeps its own grants and records.
The Arch client keeps its profile ID in `~/.principia/remote/profile.json`
and its roster in `~/.principia/remote/devices.json`.
See [Devices](../docs/devices.md) for pairing and replacement.

## Desktop profile

Paths in this section start at the application data directory. The
[shared locations](../profile/locations.ts) also supply names to the
read-only tools. A hash in a profile filename is the full SHA-256 digest
of the indicated ID.

| File or directory | Owner and mutation interface | Readers | Coordination and cleanup |
| --- | --- | --- | --- |
| `devices.json` | [Device roster](../../tools/devices/directory.ts) serializes updates to peer identities, grants and trust. | Principia network service | Retain offline peers. Revoke access in **Devices**. |
| `device-origins/` | [Origin records](../../tools/devices/origins.ts) store host, profile and requesting device IDs by hashed chat, message and turn ID. | Chat, delivery recovery and search | Keep identity records and delivery receipts with the profile. These files contain no message text. |
| `owner-id` | [Profile runtime](../main/profile-owner.ts) creates the identifier before child startup. | Each desktop instance | The first hard link wins. Keep the identifier for the life of the profile. |
| `workspace/`, `codex/`, `codex/config.toml` | [prepareProfile](../main/profile.ts) initializes the directories and writes the configuration. | Desktop startup and Codex | Replace the configuration on setup. Keep the directories. |
| `codex/state_5.sqlite`, `codex/thread_history_1.sqlite`, `codex/sessions/`, `codex/archived_sessions/` | Codex App Server manages history through the thread API. | [Search](../../tools/search/codex.ts), Active jobs titles and [draft access recovery](../codex/draft-invocation-access.ts) | Codex controls retention. Search opens databases read-only and reads plain or compressed rollouts. |
| `chat-videos/index.sqlite` | [Video index](../main/video-index.ts) stores source paths, file identities, draft holds and message positions. | Chat and Search | Retain records while a draft or saved message uses the video. Keep user-selected source files in place. |
| `chat-videos/<id>.<extension>` | [Video files](../main/video-files.ts) writes private copies for drops and pastes. Older messages can have a `.video` copy and JPEG previews. | Chat playback and Codex tools | [Chat videos](../main/chat-videos.ts) removes unused private files and retries incomplete cleanup at startup. |
| `codex/generated_images/<thread>/` | Codex creates and retains artifacts. | [Chat Images](../main/chat-images.ts) | Scope each read to the thread directory. Codex controls cleanup. |
| `new-chat-defaults.json` | [newChatDefaults](../main/new-chat-defaults.ts) | Composer | Sequence replacements by file. Keep the latest defaults. |
| `chat-permissions/`, `chat-speeds/`, `chat-starting-settings/` with `<thread hash>.json` | [Chat preferences](../main/chat-preferences.ts) write and remove settings by thread. | Chat and turn services | Sequence each destination. Create starting settings once. Remove these files on chat deletion. |
| `project-instructions/<project hash>/AGENTS.md`, `ashtray-guidelines/<project hash>.json` | [Project instructions](../main/project-instructions.ts) and [Ashtray guidelines](../main/ashtray-guidelines.ts) | Project settings and turn setup | Sequence writes by destination. Keep settings across chats. The project controls its checkout instructions. |
| `ashtray-chats/<thread hash>.json` | [ashtrayChats](../main/ashtray-chats.ts) compares and replaces the saved record. | Ashtray chats, revisions, approvals and Search | Check the expected snapshot under the thread lock. Remove the record on chat deletion. |
| `ashtray/<project hash>/`, `ashtray/workspace/` | The [Ashtray store](../../apps/ashtray/io/store.ts) publishes drafts and observation matrices for the desktop and managed MCP server. | Ashtray reads the selected store. Search reads linked drafts across the profile. | Lock each [record directory](../../apps/ashtray/docs/storage.md#file-access) for writes. Reuse identical files on retry. Keep published files after chat deletion. |
| `draft-discussions.json` | [draftDiscussions](../main/draft-discussions.ts) adds, updates and removes discussion links. | Chat history and Search | Lock the whole file. Read the latest list for each update. Remove the deleted discussion's entry. |
| `active-jobs/<instance>.json` and `/tmp/principia-jobs-*/jobs.sock` | [Active jobs server](../main/active-jobs-server.ts) publishes its address after it starts listening. | [Active jobs client](../../tools/active-jobs/client.ts) | Each instance stops its server and removes its own address and socket directory. Clients skip closed sockets. |

## Managed CI and Telete

The first five rows use paths in the desktop profile.

| Resource | Owner and mutation interface | Readers | Coordination and cleanup |
| --- | --- | --- | --- |
| `managed-ci/<client>.json`, `<client>.config.json`, `<client>.observer.json`, `<client>.report.json` | [ManagedStore](../main/managed-store.ts) owns the four files for an attempt. | Managed CI, job reports and Active jobs. Telete reads the selected configuration. | Lock by attempt. Remove the report and configurations before the attempt record. |
| `managed-ci/ownership/<client>` | [retainOwnership](../main/managed-origins.ts) records the original submission. | Active jobs through `activityOrigins` | Create once under the attempt lock. Retain the receipt after chat deletion. |
| `managed-ci/deleted-threads/<thread hash>` | [markDeleted](../main/chat-lifetime.ts) records the deleted thread. | Chat stores, Managed CI and Active jobs | Keep the marker. The thread lock orders it with preference writes, draft changes and new attempt registration. |
| `telete-runtime/<commit>-<digest>/telete` | [teleteRuntime](../main/telete-runtime.ts) verifies and installs the private executable. | Telete commands and workers | Lock by executable path. Keep versions that workers can still use. |
| `telete-activity/repository/`, `telete-activity/observer.json` | [prepareActivityAnchor](../main/telete-activity-command.ts) initializes a private Git repository and its observer configuration. | Telete activity reports | Lock by observer configuration during setup. Reuse the repository. |
| Project `principia-ci.json`, selected workflow files and hooks | The project supplies the files. [Discovery](../main/telete-discovery.ts) identifies them. | Managed CI, Active jobs and the configuration editor | The project retains these files. Recheck the workflow fingerprint before preparation. |
| Selected `telete.json` or declared configuration | [saveTeleteConfig](../main/telete-configuration.ts) validates and commits the selected file. | The editor and workflow readers | Lock the checkout through validation, replacement, Git commit and conditional rollback. |
| Temporary `principia-telete-*/config.json` | [Dry runs](../main/telete-dry-run.ts) write the candidate. | Telete validation and dry run | Allocate one directory per command. Remove it after the command ends. |
| Queue state, jobs and evidence | Telete owns the configured state directory. | Principia requests status and evidence through Telete. | Telete controls queue locking and retention. |
| Development worktree | [Managed worktrees](../main/managed-worktree.ts) request creation through Telete. Codex implements the change there. | Git, Telete and the approved implementation | Follow [worktree cleanup](../docs/managed-ci/operation.md#keep-job-data-and-worktrees). |

## Other locations

| Resource | Owner and mutation interface | Readers | Coordination and cleanup |
| --- | --- | --- | --- |
| `~/.ashtray/` or the directory selected with `--store PATH` | The standalone [Ashtray CLI and MCP server](../../apps/ashtray/docs/storage.md#store-locations) manage drafts and observation matrices. | Standalone Ashtray tools | Lock each record directory for writes. Keep files until the user deletes them. |
| Selected workspace images and temporary `principia-images-*/<digest>` | [ImageCopies](../main/image-copies.ts) owns session copies. The user or Codex owns each source. | Chat Images | Read within the authorized workspace or artifact directory. Finish copy operations and remove the session directory on quit. |
| Selected `.framebook`, its `workspace.json`, `frames/`, `exports/` and adjacent `.<package>-save-*` | [Framebook IO](../../apps/framebook/io/index.ts) opens and saves the package. | The [desktop bridge](../main/framebook-files.ts) grants access per tab. | Lock the package and check its revision. Follow [workspace recovery](../docs/framebook.md) for interrupted replacement. |
| Selected `.swiftuicanvas`, source PNG and destination PNG | Framebook IO reads imports and publishes the selected export. | Framebook editor | Keep the input unchanged during import. Replace one PNG at the authorized output. |
| `~/Library/Caches/dev.principia.chat/locks/` and `~/Library/Caches/dev.framebook.editor/locks/` | [Principia](lock.ts) and [Framebook](../../apps/framebook/io/lock.ts) select their SQLite lock files. | Participating writers and workspace readers | Use one database per key. Close the connection to release the lock. Keep the file for reuse. |
| `.local/`, CI package caches, `build/`, signed application and installation directory | [Build and delivery](../../ci/docs/build.md) prepare, verify and install the packages. | Desktop startup and package verifiers | CI selects caches by source inputs. The installer verifies and replaces the application directory. |
