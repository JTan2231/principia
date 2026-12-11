# Desktop application

Principia runs on Apple silicon Macs. The desktop application owns the chat
interface and its connection to the bundled Codex App Server.

The renderer sends requests to the main process through native Electrobun
RPC. The main process communicates with Codex App Server over standard input
and output. It uses the bundled Telete executable for managed CI.

| Data | Owner |
| --- | --- |
| Projects, chat history, names, and archive state | Codex stores these records in the Principia profile. |
| Composer defaults, starting model settings, chat speeds and permissions, draft status, and observation records | Principia stores these records in its application data directory. |
| Project instructions and Ashtray guidelines | Principia stores these settings for each project in its private application data. |
| Managed CI approval records and last observed job results | Principia stores these records in its application data directory. |
| Live CI jobs and queue state | Telete stores these records in the repository's configured state directory. |
| ChatGPT session credentials | Codex uses macOS Keychain. |
| Saved proposals and observation matrices | Ashtray stores these files in `~/.ashtray`. |

Open Principia and [sign in](docs/runtime.md#sign-in). Select **New tab**.
Enter a message and select **Send message**. To open Principia from a checkout,
follow [Run from source](../ci/docs/build.md#run-from-source).

## Documentation

- [Runtime and sign-in](docs/runtime.md)
- [Chats, projects, and permissions](docs/conversations.md)
- [Ashtray drafts and observations](docs/ashtray.md)
- [Managed CI](docs/managed-ci/README.md)
- [Active jobs](docs/telete-activity/README.md)
