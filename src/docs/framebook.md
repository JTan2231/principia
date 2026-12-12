# Framebook

Use Framebook to arrange screens, edit layers, and annotate frames. You can
work offline. Each tab has its own workspace, selection, zoom, and edit history.
Select the editor to use its **File**, **Edit**, and **Frame** menus.

## Create or open a workspace

1. Select **New tab**, then **Framebook**.
2. Select **Add frame** to add a PNG or a single `.swiftuicanvas` capture.
   Select **Open** to load a `.framebook` workspace or import a complete
   `.swiftuicanvas` package.
3. Drag a frame header to change the order. Select **Pen** to draw.
   Enter review comments in the inspector.
4. Select **Save** or press **Command-S**. Choose a location for a new
   workspace. Save an imported package under a new name.

A new workspace stays in memory until you save it. A dot beside the tab
name indicates unsaved edits. When you close a tab, close the window, or
quit Principia, select **Save**, **Discard changes**, or **Cancel** for
each edited workspace. A canceled or failed save keeps the editor open.

## Files and exports

The file dialogs control which files Framebook opens and where it writes.
Chat permissions apply to Codex. The project selection does not set an
editor destination. Choose a location outside the checkout to keep project
files unchanged. Files that you save in a managed worktree have the same
lifetime as that worktree.

A `.framebook` workspace is a directory. Keep the complete directory when
you move it or make a backup. Each save replaces the package and refreshes
the numbered PNG files in `exports/`.

- Select **Reveal exports** to open the export folder.
- Select **Copy prompt** after a save to copy image paths and comments in
  frame order. Paste the prompt into a chat to share it.
- Press **Shift-Command-E** to export the selected frame. Choose a PNG
  destination outside a workspace or capture package.

## Recover a save

Framebook shares workspace locks with the standalone editor and the CLI.
It stages the new package beside the destination. Keep space for both copies.

- Retry a busy operation after the other operation finishes.
- Select **File** and **Save workspace as…** to keep your edits under a new
  name if the saved revision changed. Open the original to see the other edits.
- Correct a file access or image error and repeat the save.
- Reopen the workspace after an interrupted save. Framebook checks the
  recovery record and restores the previous package if the destination is
  missing. Keep the backup at the reported path if restoration fails.
