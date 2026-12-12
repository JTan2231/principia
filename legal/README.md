# Third-party software

| Component | Source and notices |
| --- | --- |
| Codex and generated App Server types | Apache-2.0. [Pinned source](https://github.com/openai/codex/tree/2d42293d1d32079068f1e4ed8aa70fdbf146ec01), [license](codex/LICENSE), [notice](codex/NOTICE). The notice includes the Ratatui attribution. |
| Telete and its native workflow dependencies | The pinned [Telete source](https://github.com/JTan2231/telete) declares MIT in `Cargo.toml`. The bundle preserves that declaration and the applicable crate and native dependency license records under `telete/licenses`. |
| Rusty V8 152.2.0 and V8 15.2.124.1 | [Rusty V8 license](codex/RUSTY-V8.LICENSE), [V8 license](codex/V8.LICENSE), [Codex release assets](https://github.com/openai/codex/releases/tag/rusty-v8-v152.2.0). |
| ripgrep 16.0.0 | MIT or Unlicense. [Release](https://github.com/BurntSushi/ripgrep/releases/tag/16.0.0), [copying terms](ripgrep/COPYING), [MIT license](ripgrep/LICENSE-MIT), [Unlicense](ripgrep/UNLICENSE). |
| Electrobun 2.0.8 | MIT. [Release](https://github.com/blackboardsh/electrobun/releases/tag/v2.0.8), [license](runtime/electrobun.LICENSE). |
| @napi-rs/canvas and @napi-rs/canvas-darwin-arm64 1.2.1 | MIT. [Source](https://github.com/Brooooooklyn/canvas), [license and Chromium notice](runtime/canvas.LICENSE). The native package includes its component inventory in `sbom.cdx.json`. |
| React and React DOM 19.3.1, Scheduler 0.28.0 | MIT. [React license](runtime/react.LICENSE), [React DOM license](runtime/react-dom.LICENSE), [Scheduler license](runtime/scheduler.LICENSE). |
| Bun 1.4.4 | Bun is MIT. The linked JavaScriptCore and WebKit code has LGPL terms. [Bun license and relinking information](runtime/bun.LICENSE.md), [release](https://github.com/oven-sh/bun/releases/tag/bun-v1.4.4). |
| TypeScript and Hutch | Build tools. TypeScript 7.0.2 is Apache-2.0. Hutch is MIT. [TypeScript license](https://github.com/microsoft/TypeScript/blob/main/LICENSE.txt), [Hutch source](https://github.com/blackboardsh/hutch). |

## Distribution

- Preserve the upstream license and applicable notice text in source distributions and application bundles. Mark any modified upstream files. Use Principia's own branding. [Codex license](codex/LICENSE), [OpenAI brand guidelines](https://openai.com/brand/)
- Preserve the Telete Cargo license inventory and license files in the signed app. Preserve the libgit2 GPLv2 license and linking exception with the applicable source availability for distribution. Include the SQLite public-domain notice and zlib license. [libgit2 license](https://github.com/libgit2/libgit2/blob/main/COPYING), [SQLite copyright](https://sqlite.org/copyright.html), [zlib license](https://zlib.net/zlib_license.html)
- Record the exact binaries and other files in the release. Check the linked libraries, helper executables, and transitive dependencies in Codex and the Electrobun runtime. Include their license texts, notices, and corresponding source or relinking materials where their terms require them. For Bun, use the source and relinking terms for the shipped runtime. [Bun license](https://bun.sh/docs/project/license), [Codex V8 build inputs](https://github.com/openai/codex/blob/2d42293d1d32079068f1e4ed8aa70fdbf146ec01/third_party/v8/README.md)
- If you add Codex voice to a package, check its GStreamer, GLib, and other native library terms. Windows packages can have separate Microsoft runtime redistribution terms. [Codex voice notice](https://github.com/openai/codex/blob/2d42293d1d32079068f1e4ed8aa70fdbf146ec01/third_party/voice/NOTICE.md)
- Build and test the package for the target architecture. Sign the nested executable code before the enclosing app. Finalize the Codex package digests after changes to its executable files and before signing the app. Verify the signed result and notarization before public macOS distribution. [Apple distribution documentation](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)
- Principia uses Codex App Server authentication for local desktop use. Review OpenAI's Sign in with ChatGPT requirements before offering a commercial or hosted version. [App Server authentication](https://learn.chatgpt.com/docs/app-server#auth-endpoints), [Sign in with ChatGPT Terms](https://openai.com/policies/sign-in-with-chatgpt-terms/)
