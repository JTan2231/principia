# Framebook

Framebook is the local screen editor in Principia. Use it to arrange
screens, add review comments, and export numbered PNG images.

Select **New tab**, then **Framebook**. Select **Add frame** and choose a
PNG file. Add a comment in the inspector. Select **Save** to create a
`.framebook` workspace.

## Source

- [Core](core/) defines the document model, validation rules, and edit operations.
- [Frontend](frontend/) contains the React editor and its styles.
- [File operations](io/) read captures, save workspaces, and export PNG images.
- [EditorHost](shared/editor-host.ts) defines the operations that the editor
  requests from Principia.

The [desktop bridge](../../src/view/framebook-editor.ts) calls
[`mountEditor`](frontend/mount.tsx) with an element and an `EditorHost`.
The [main process](../../src/main/framebook-files.ts) tracks the file path
and revision for each tab.

## Documentation

- [Edit, export, and recover a workspace](../../src/docs/framebook.md)
- [Build Framebook with Principia](../../ci/docs/build.md#build-framebook)
- [Submit a change to CI](../../ci/docs/operation.md#submit-and-observe)
