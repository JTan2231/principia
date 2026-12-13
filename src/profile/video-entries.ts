// Each row corresponds to a complete video file. Older sheets have no video_files row.
const videoFileEntriesSql = `SELECT id, name, mime, size, path, position
  FROM messages JOIN clips USING (id) JOIN video_files USING (id)
  WHERE threadId = ? AND clientId = ? ORDER BY position`;

// Use the submitted preview during delivery, before Codex confirms the message ID.
const videoPreviewSql = "SELECT preview FROM messages WHERE threadId = ? AND preview <> '' LIMIT 1";

export { videoFileEntriesSql, videoPreviewSql };
