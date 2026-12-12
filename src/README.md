# Desktop application

Principia runs on Apple silicon Macs. The desktop application owns the chat
interface, the connection to Codex App Server, and the local Ashtray and Framebook apps.

The renderer sends requests to the main process through native Electrobun
RPC. The main process communicates with Codex App Server over standard input
and output. It uses the bundled Telete executable for managed CI.

| Data | Owner |
| --- | --- |
| Projects, chat history, names, and archive state | Codex stores these records in the Principia profile. |
| Chat videos, poster frames, contact sheets, and links to saved messages | Principia stores private copies in the application data directory. Codex keeps the sampled frames with chat history. |
| Composer defaults, starting model settings, chat speeds and permissions, draft status, and observation records | Principia stores these records in its application data directory. |
| Project instructions and Ashtray guidelines | Principia stores these settings for each project in its private application data. |
| Managed CI approval records and last observed job results | Principia stores these records in its application data directory. |
| Live CI jobs and queue state | Telete stores these records in the repository's configured state directory. |
| ChatGPT session credentials | Codex uses macOS Keychain. |
| Framebook workspaces and PNG exports | Framebook saves files at the locations you select. |
| Saved proposals and observation matrices | Ashtray keeps a [store for each project](../apps/ashtray/docs/storage.md#store-locations) in the Principia profile. |

Select **Framebook** to edit local screens. To start a chat,
[sign in](docs/runtime.md#sign-in) and select **Chat**. Enter a message
and select **Send message**. To open Principia from a checkout,
follow [Run from source](../ci/docs/build.md#run-from-source).

## Documentation

- [Connect devices and choose an execution host](docs/devices.md)
- [File ownership index](filesystem/ownership.md)
- [Filesystem operations](filesystem/README.md)
- [Runtime and sign-in](docs/runtime.md)
- [Framebook workspaces and exports](docs/framebook.md)
- [Tabs, chats, projects, and permissions](docs/conversations.md)
- [Ashtray drafts and observations](docs/ashtray.md)
- [Ashtray CLI and MCP tools](../apps/ashtray/README.md)
- [Managed CI](docs/managed-ci/README.md)
- [Active jobs](docs/telete-activity/README.md)
